package com.bauet.bauet_ict_club

import android.app.NotificationChannel
import android.app.NotificationManager
import android.os.Build
import android.os.Bundle
import io.flutter.embedding.android.FlutterActivity

class MainActivity : FlutterActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Android 8+ shows a notification as a pop-up only when its channel exists with high importance.
        // The server sends club news to "club_news" (server/utils/push.js).
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel("club_news", "Club news", NotificationManager.IMPORTANCE_HIGH)
            channel.description = "Events, notices and messages from BAUET ICT Club"
            getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        }
    }
}
