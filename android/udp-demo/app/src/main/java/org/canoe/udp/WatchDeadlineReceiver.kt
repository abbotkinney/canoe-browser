package org.canoe.udp

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Real local-device reminder; this receiver does not message any trusted contact. */
class WatchDeadlineReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action != ACTION_DEADLINE) return
        val state = PrivateSOSVault.read(context)
        if (state.optString("watchStatus") != "WAITING") return
        val deadline = state.optLong("watchDeadline", 0L)
        if (deadline == 0L || System.currentTimeMillis() < deadline) return
        val manager = context.getSystemService(NotificationManager::class.java)
        val channel = "private_sos_reminders"
        manager.createNotificationChannel(NotificationChannel(channel, "Private SOS reminders", NotificationManager.IMPORTANCE_HIGH))
        manager.notify(4104, Notification.Builder(context, channel)
            .setSmallIcon(android.R.drawable.ic_dialog_alert)
            .setContentTitle("Private SOS safety reminder")
            .setContentText("Your safety deadline has arrived. Confirm that you're safe.")
            .setCategory(Notification.CATEGORY_REMINDER).setAutoCancel(true).build())
        state.put("watchStatus", "REMINDER_SHOWN")
        PrivateSOSVault.write(context, state)
    }
    companion object { const val ACTION_DEADLINE = "org.canoe.udp.PRIVATE_SOS_DEADLINE" }
}
