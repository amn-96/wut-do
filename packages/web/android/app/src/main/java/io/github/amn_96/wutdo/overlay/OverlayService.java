// Copyright (c) 2026 Mert Aslantürk (Game Twin, GPL-3.0-or-later)
// Modified for WutDo, 2026-12-20: Java port; plain notification text, no runCatching wrappers.
package io.github.amn_96.wutdo.overlay;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

/**
 * Keeps the process and its network alive while the overlay panel's window exists. Folding backgrounds the activity, which leaves only
 * overlay windows: Doze and standby buckets would cut the network of a process in that state, a foreground service is exempt.
 */
public class OverlayService extends Service {

    private static final String CHANNEL_ID = "overlay";
    private static final int NOTIFICATION_ID = 9002;

    @Override
    public void onCreate() {
        super.onCreate();
        // In onCreate, not onStartCommand: a stop that races the start command would otherwise leave a promised startForeground unmade.
        getSystemService(NotificationManager.class).createNotificationChannel(new NotificationChannel(CHANNEL_ID, "Overlay", NotificationManager.IMPORTANCE_MIN));
        Notification notification = new Notification.Builder(this, CHANNEL_ID)
            .setContentTitle("Overlay is open")
            .setSmallIcon(android.R.drawable.ic_menu_view)
            .setOngoing(true)
            .build();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        return START_NOT_STICKY;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onDestroy() {
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }

    /** Called once the panel window is up: a visible overlay window is what lets the app start a foreground service from behind a game. */
    static void start(Context context) {
        try {
            context.startForegroundService(new Intent(context, OverlayService.class));
        } catch (RuntimeException refused) {
            android.util.Log.w("OverlayService", "Foreground start refused; the panel works without it", refused);
        }
    }

    static void stop(Context context) {
        context.stopService(new Intent(context, OverlayService.class));
    }
}
