package io.github.amn_96.wutdo

import android.content.Context
import android.os.Build
import android.os.SystemClock
import android.system.Os
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.EmbeddingEngine
import com.google.ai.edge.litertlm.EmbeddingEngineConfig
import com.google.ai.edge.litertlm.EmbeddingOptions
import com.google.ai.edge.litertlm.InputData
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.io.SequenceInputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.zip.Inflater
import java.util.zip.InflaterInputStream

private const val PART = ".part"
private const val UNPACKED = ".unpacked"
private const val NPU_CRASHED = "npuCrashed"
private const val MAX_INPUT_TOKENS = 512
private const val PROGRESS_INTERVAL_MS = 250

/**
 * On-device embedding models (LiteRT-LM): downloads them and the native libraries they run on, and runs them.
 * The APK has LiteRT-LM's classes and the Hexagon skels; every other library is downloaded.
 * Kotlin because LiteRT-LM ships Java 25 class files, which the JDK 21 javac cannot read.
 */
@CapacitorPlugin(name = "LocalAi")
class LocalAiPlugin : Plugin() {

    private val downloads = Executors.newSingleThreadExecutor()
    @Volatile private var cancelled = AtomicBoolean()

    /** Owns the engine and what it was loaded with. */
    private val inference = Executors.newSingleThreadExecutor()
    private var engine: EmbeddingEngine? = null
    private var loadedWith: Pair<String, String>? = null

    private val modelsDir get() = File(context.filesDir, "models").apply { mkdirs() }
    private val enginesDir get() = File(context.filesDir, "engine")
    private fun engineDir(version: String) = File(enginesDir, version).apply { mkdirs() }
    private val preferences get() = context.getSharedPreferences("local_ai", Context.MODE_PRIVATE)

    @PluginMethod
    fun deviceInfo(call: PluginCall) {
        val device = JSObject()
        device.put("soc", if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) Build.SOC_MODEL else "")
        device.put(NPU_CRASHED, preferences.getBoolean(NPU_CRASHED, false))
        device.put("files", installed(modelsDir))
        device.put("engine", installed(engineDir(call.getString("engine")!!)))
        call.resolve(device)
    }

    private fun installed(dir: File): JSArray {
        val files = JSArray()
        for (file in dir.listFiles()!!) {
            if (!file.name.endsWith(PART) && !file.name.endsWith(UNPACKED)) files.put(JSObject().put("name", file.name).put("size", file.length()))
        }
        return files
    }

    /** `engine` marks a native library of that version, which is an entry at `offset` of an archive. */

    @PluginMethod
    fun download(call: PluginCall) {
        val cancel = AtomicBoolean()
        cancelled = cancel
        downloads.execute {
            try {
                val engine = call.getString("engine")
                // An app update can move to another engine version; the old one is dead weight.
                if (engine != null) enginesDir.listFiles()?.filter { it.name != engine }?.forEach { it.deleteRecursively() }
                val target = File(engine?.let(::engineDir) ?: modelsDir, call.getString("name")!!)
                val offset = engine?.let { call.data.getLong("offset") }
                fetch(call.getString("url")!!, target, offset, call.data.getLong("size"), call.getString("sha256")!!, cancel)
                call.resolve()
            } catch (e: Exception) {
                if (cancel.get()) call.reject("cancelled", "cancelled") else call.reject(e.message, e)
            }
        }
    }

    @PluginMethod
    fun cancelDownload(call: PluginCall) {
        cancelled.set(true)
        call.resolve()
    }

    @PluginMethod
    fun remove(call: PluginCall) {
        val name = call.getString("name")!!
        val version = call.getString("engine")
        inference.execute {
            if (name == loadedWith?.first) closeEngine()
            val dir = version?.let(::engineDir) ?: modelsDir
            File(dir, name).delete()
            File(dir, name + PART).delete()
            call.resolve()
        }
    }

    @PluginMethod
    fun embed(call: PluginCall) {
        val file = call.getString("file")!!
        val backend = call.getString("backend")!!
        val inputs = call.getArray("inputs")
        val libDir = engineDir(call.getString("engine")!!)
        val libs = call.getArray("libs").toList<String>()
        inference.execute {
            val loading = loadedWith != file to backend
            // A native crash in the NPU libraries kills the process, so the flag has to be on disk before they are entered.
            val guarded = loading && backend == "npu"
            try {
                if (guarded) preferences.edit().putBoolean(NPU_CRASHED, true).commit()
                val start = SystemClock.elapsedRealtime()
                if (loading) load(file, backend, libDir, libs)
                val loaded = SystemClock.elapsedRealtime()
                val vectors = JSArray()
                val options = EmbeddingOptions(normalize = true)
                // One at a time: NPU builds have static shapes.
                for (i in 0 until inputs.length()) {
                    val vector = JSArray()
                    for (component in engine!!.computeEmbedding(listOf(InputData.Text(inputs.getString(i))), options).embedding) {
                        vector.put(component.toDouble())
                    }
                    vectors.put(vector)
                }
                val embedded = JSObject()
                embedded.put("vectors", vectors)
                embedded.put("loadMs", if (loading) loaded - start else 0L)
                embedded.put("ms", SystemClock.elapsedRealtime() - loaded)
                call.resolve(embedded)
            } catch (e: Throwable) {
                // Throwable: a missing native library surfaces as an Error.
                call.reject(e.message)
            } finally {
                if (guarded) preferences.edit().putBoolean(NPU_CRASHED, false).commit()
            }
        }
    }

    override fun handleOnDestroy() {
        cancelled.set(true)
        downloads.shutdown()
        inference.execute(::closeEngine)
        inference.shutdown()
    }

    private fun load(file: String, backend: String, libDir: File, libs: List<String>) {
        closeEngine()
        // Before LiteRT-LM's first use: it takes libraries already in the process, and finds none in the APK.
        libs.forEach { System.load(File(libDir, it).path) }
        val target = when (backend) {
            "npu" -> {
                // The DSP opens its Skel from the APK's libraries; LiteRT puts libDir in front of this and keeps it.
                Os.setenv("ADSP_LIBRARY_PATH", context.applicationInfo.nativeLibraryDir, true)
                Backend.NPU(libDir.path)
            }
            "gpu" -> Backend.GPU()
            else -> Backend.CPU()
        }
        val config = EmbeddingEngineConfig(
            modelPath = File(modelsDir, file).path,
            backend = target,
            cacheDir = context.cacheDir.path,
            maxInputLength = MAX_INPUT_TOKENS,
        )
        engine = EmbeddingEngine(config).apply { initialize() }
        loadedWith = file to backend
    }

    private fun closeEngine() {
        engine?.close()
        engine = null
        loadedWith = null
    }

    /** Fetches `size` bytes of `url` into `target`; from `offset` they are a zip entry, stored inflated. */
    private fun fetch(url: String, target: File, offset: Long?, size: Long, sha256: String, cancel: AtomicBoolean) {
        val part = File(target.path + PART)
        // A full-length part only needs verifying; asking the server for the rest of it would be a 416.
        if (part.length() < size) {
            val connection = URL(url).openConnection() as HttpURLConnection
            connection.connectTimeout = 30_000
            connection.readTimeout = 30_000
            if (offset != null) connection.setRequestProperty("Range", "bytes=${offset + part.length()}-${offset + size - 1}")
            else if (part.length() > 0) connection.setRequestProperty("Range", "bytes=${part.length()}-")
            try {
                val status = connection.responseCode
                // A whole archive where one entry was asked for is no use.
                if (status != HttpURLConnection.HTTP_PARTIAL && (status != HttpURLConnection.HTTP_OK || offset != null)) {
                    throw IOException("Download failed: HTTP $status")
                }
                val resumed = status == HttpURLConnection.HTTP_PARTIAL
                var received = if (resumed) part.length() else 0L
                var reported = 0L
                connection.inputStream.use { body ->
                    FileOutputStream(part, resumed).use { sink ->
                        val buffer = ByteArray(1 shl 16)
                        while (true) {
                            val read = body.read(buffer)
                            if (read == -1) break
                            if (cancel.get()) throw IOException("cancelled")
                            sink.write(buffer, 0, read)
                            received += read
                            val now = SystemClock.elapsedRealtime()
                            if (now - reported >= PROGRESS_INTERVAL_MS || received == size) {
                                reported = now
                                notifyListeners("progress", JSObject().put("received", received))
                            }
                        }
                    }
                }
            } finally {
                connection.disconnect()
            }
            // Keep the part so the next attempt resumes it.
            if (part.length() < size) throw IOException("Download ended early")
        }
        val verified = if (offset == null) part else File(target.path + UNPACKED)
        val digest = if (offset == null) {
            part.inputStream().use { copyDigesting(it, null) }
        } else {
            // A bare deflate stream; Inflater asks for one byte past its end.
            val entry = SequenceInputStream(part.inputStream(), ByteArrayInputStream(ByteArray(1)))
            verified.delete()
            InflaterInputStream(entry, Inflater(true)).use { inflated -> verified.outputStream().use { copyDigesting(inflated, it) } }
        }
        if (!digest.equals(sha256, ignoreCase = true)) {
            part.delete()
            verified.delete()
            throw IOException("Checksum mismatch")
        }
        if (offset != null) {
            part.delete()
            // Android 17 refuses to load a library the app could still write to.
            verified.setReadOnly()
        }
        if (!verified.renameTo(target)) throw IOException("Could not store ${target.name}")
    }

    private fun copyDigesting(source: InputStream, sink: OutputStream?): String {
        val digest = MessageDigest.getInstance("SHA-256")
        val buffer = ByteArray(1 shl 16)
        while (true) {
            val read = source.read(buffer)
            if (read == -1) break
            digest.update(buffer, 0, read)
            sink?.write(buffer, 0, read)
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }
}
