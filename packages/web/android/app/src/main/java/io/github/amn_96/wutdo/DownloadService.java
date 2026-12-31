package io.github.amn_96.wutdo;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

/**
 * Keeps the process and its network alive while downloads run, and shows their progress. The downloads themselves are the
 * WebView's, so they end with the task.
 */
public class DownloadService extends Service {

    private static final String CHANNEL_ID = "downloads";
    private static final int PROGRESS_ID = 9003;
    private static final int FINISHED_ID = 9004;

    /** All of this is the main thread's. `running` is what was asked for, `created` the service once Android has made it. */
    private static Notification latest;
    private static boolean running;
    private static DownloadService created;

    static void show(Context context, String title, String text, int percent) {
        NotificationManager manager = manager(context);
        manager.cancel(FINISHED_ID);
        latest = builder(context, title, text)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setProgress(100, percent, percent < 0)
            .setOnlyAlertOnce(true)
            .setOngoing(true)
            .build();
        if (running) {
            manager.notify(PROGRESS_ID, latest);
            return;
        }
        try {
            context.startForegroundService(new Intent(context, DownloadService.class));
            running = true;
        } catch (RuntimeException refused) {
            android.util.Log.w("DownloadService", "Foreground start refused; downloading without it", refused);
        }
    }

    /** `title` null: nothing is left behind. */
    static void finish(Context context, String title, String text) {
        running = false;
        // Stopping a service Android has not made yet crashes the app; `onStartCommand` stops that one instead.
        if (created != null) created.stopSelf();
        created = null;
        if (title == null) return;
        manager(context).notify(FINISHED_ID, builder(context, title, text)
            .setSmallIcon(android.R.drawable.stat_sys_download_done)
            .setAutoCancel(true)
            .build());
    }

    private static NotificationManager manager(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(CHANNEL_ID, "Downloads", NotificationManager.IMPORTANCE_LOW));
        return manager;
    }

    private static Notification.Builder builder(Context context, String title, String text) {
        Intent open = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        return new Notification.Builder(context, CHANNEL_ID)
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE));
    }

    @Override
    public void onCreate() {
        super.onCreate();
        created = this;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(PROGRESS_ID, latest, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        } else {
            startForeground(PROGRESS_ID, latest);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (!running) stopSelf();
        return START_NOT_STICKY;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        finish(this, null, null);
    }

    /** Android 15 limits how long a dataSync service may run, and crashes one that stays. */
    @Override
    public void onTimeout(int startId, int type) {
        finish(this, null, null);
    }

    @Override
    public void onDestroy() {
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }
}
