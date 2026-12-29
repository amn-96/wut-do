package io.github.amn_96.wutdo

import android.content.Context
import android.os.Build
import android.os.SystemClock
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
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

private const val PART = ".part"
private const val NPU_CRASHED = "npuCrashed"
private const val MAX_INPUT_TOKENS = 512
private const val PROGRESS_INTERVAL_MS = 250

/**
 * On-device embedding models (LiteRT-LM): downloads them and runs them.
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
    private val preferences get() = context.getSharedPreferences("local_ai", Context.MODE_PRIVATE)

    @PluginMethod
    fun deviceInfo(call: PluginCall) {
        val files = JSArray()
        for (model in modelsDir.listFiles()!!) {
            if (!model.name.endsWith(PART)) files.put(JSObject().put("name", model.name).put("size", model.length()))
        }
        val device = JSObject()
        device.put("soc", if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) Build.SOC_MODEL else "")
        device.put("npuLibs", File(context.applicationInfo.nativeLibraryDir, "libLiteRtDispatch_Qualcomm.so").exists())
        device.put(NPU_CRASHED, preferences.getBoolean(NPU_CRASHED, false))
        device.put("files", files)
        call.resolve(device)
    }

    @PluginMethod
    fun download(call: PluginCall) {
        val cancel = AtomicBoolean()
        cancelled = cancel
        downloads.execute {
            try {
                fetch(call.getString("url")!!, call.getString("name")!!, call.data.getLong("size"), call.getString("sha256")!!, cancel)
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
        inference.execute {
            if (name == loadedWith?.first) closeEngine()
            File(modelsDir, name).delete()
            File(modelsDir, name + PART).delete()
            call.resolve()
        }
    }

    @PluginMethod
    fun embed(call: PluginCall) {
        val file = call.getString("file")!!
        val backend = call.getString("backend")!!
        val inputs = call.getArray("inputs")
        inference.execute {
            val loading = loadedWith != file to backend
            // A native crash in the NPU libraries kills the process, so the flag has to be on disk before they are entered.
            val guarded = loading && backend == "npu"
            try {
                if (guarded) preferences.edit().putBoolean(NPU_CRASHED, true).commit()
                val start = SystemClock.elapsedRealtime()
                if (loading) load(file, backend)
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

    private fun load(file: String, backend: String) {
        closeEngine()
        val target = when (backend) {
            "npu" -> Backend.NPU(context.applicationInfo.nativeLibraryDir)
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

    private fun fetch(url: String, name: String, size: Long, sha256: String, cancel: AtomicBoolean) {
        val part = File(modelsDir, name + PART)
        // A full-length part only needs verifying; asking the server for the rest of it would be a 416.
        if (part.length() < size) {
            val connection = URL(url).openConnection() as HttpURLConnection
            connection.connectTimeout = 30_000
            connection.readTimeout = 30_000
            if (part.length() > 0) connection.setRequestProperty("Range", "bytes=${part.length()}-")
            try {
                val status = connection.responseCode
                if (status != HttpURLConnection.HTTP_OK && status != HttpURLConnection.HTTP_PARTIAL) {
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
                                notifyListeners("progress", JSObject().put("name", name).put("received", received).put("total", size))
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
        val digest = MessageDigest.getInstance("SHA-256")
        part.inputStream().use { stored ->
            val buffer = ByteArray(1 shl 16)
            while (true) {
                val read = stored.read(buffer)
                if (read == -1) break
                digest.update(buffer, 0, read)
            }
        }
        if (!digest.digest().joinToString("") { "%02x".format(it) }.equals(sha256, ignoreCase = true)) {
            part.delete()
            throw IOException("Checksum mismatch")
        }
        if (!part.renameTo(File(modelsDir, name))) throw IOException("Could not store $name")
    }
}
