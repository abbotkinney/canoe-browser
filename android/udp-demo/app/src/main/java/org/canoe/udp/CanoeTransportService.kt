package org.canoe.udp

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder

/** User-visible foreground owner for the LAN UDP listener and discovery beacon. */
class CanoeTransportService : Service() {
    companion object {
        const val ACTION_START = "org.canoe.udp.START_NODE"
        const val ACTION_STOP = "org.canoe.udp.STOP_NODE"
        const val ACTION_STOP_DISCOVERY = "org.canoe.udp.STOP_DISCOVERY"
        const val ACTION_PEERS_UPDATED = "org.canoe.udp.PEERS_UPDATED"
        const val ACTION_TELEMETRY_UPDATED = "org.canoe.udp.TELEMETRY_UPDATED"
        const val EXTRA_PORT = "data_port"
        private const val CHANNEL_ID = "canoe_lan_node"
        private const val NOTIFICATION_ID = 39013
    }

    private var transport: UdpTransport? = null
    private var discovery: LanDiscovery? = null
    private var activePort: Int? = null

    override fun onCreate() {
        super.onCreate()
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(
            CHANNEL_ID, "Canoe LAN node", NotificationManager.IMPORTANCE_LOW
        ).apply { description = "Shows when Canoe's local UDP listener is running." })
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopNode()
                return START_NOT_STICKY
            }
            ACTION_STOP_DISCOVERY -> {
                discovery?.stop()
                discovery = null
                return START_NOT_STICKY
            }
        }
        val port = intent?.getIntExtra(EXTRA_PORT, UdpTransport.DEFAULT_PORT)
            ?: UdpTransport.DEFAULT_PORT
        startInForeground()
        if (activePort != null && activePort != port) {
            discovery?.stop()
            transport?.close()
            discovery = null
            transport = null
        }
        if (transport == null) {
            transport = UdpTransport(filesDir, { line -> android.util.Log.i("CanoeUDP", line) }) { event, bytes, rtt ->
                NetworkTelemetry.record(this, event, bytes, rtt)
                sendBroadcast(Intent(ACTION_TELEMETRY_UPDATED).setPackage(packageName))
            }
            transport?.startListener(port)
            activePort = port
        }
        if (discovery == null) {
            val stableId = PeerDirectory.stableNodeId(this)
            discovery = LanDiscovery(
                dataPort = port,
                nodeId = stableId,
                onPeersChanged = { peers ->
                    peers.forEach { PeerDirectory.upsert(this, it) }
                    sendBroadcast(Intent(ACTION_PEERS_UPDATED).setPackage(packageName))
                },
                report = { line -> android.util.Log.i("CanoeDiscovery", line) }
            ).also { it.start() }
        }
        return START_STICKY
    }

    private fun startInForeground() {
        val openApp = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val notification = Notification.Builder(this, CHANNEL_ID)
            .setContentTitle("Canoe LAN node is running")
            .setContentText("UDP listener and nearby-node discovery are active")
            .setSmallIcon(android.R.drawable.stat_notify_sync)
            .setContentIntent(openApp)
            .setOngoing(true)
            .build()
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(
                NOTIFICATION_ID, notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun stopNode() {
        discovery?.stop()
        discovery = null
        transport?.close()
        transport = null
        activePort = null
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        discovery?.stop()
        transport?.close()
        discovery = null
        transport = null
        activePort = null
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
