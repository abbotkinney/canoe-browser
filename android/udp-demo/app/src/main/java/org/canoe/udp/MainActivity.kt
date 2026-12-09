package org.canoe.udp

import android.Manifest
import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.text.InputType
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class MainActivity : Activity() {
    private lateinit var transport: UdpTransport
    private lateinit var logView: TextView
    private lateinit var hostInput: EditText
    private lateinit var portInput: EditText
    private lateinit var peerList: LinearLayout
    private lateinit var telemetryView: TextView

    private val peersReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            renderPeers(PeerDirectory.load(this@MainActivity))
            renderTelemetry()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 39013)
        }
        transport = UdpTransport(filesDir, { line -> runOnUiThread { log(line) } }) { event, bytes, rtt ->
            NetworkTelemetry.record(this, event, bytes, rtt)
            runOnUiThread { renderTelemetry() }
        }
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(24, 28, 24, 16)
        }
        root.addView(TextView(this).apply { text = "CANOE / UDP"; textSize = 25f })
        root.addView(TextView(this).apply {
            text = "VCF plaintext LAN test • no encryption • no cloud required on local Wi-Fi"
            textSize = 13f
        })
        addButton(root, "OPEN CANOE WEB BROWSER") {
            startActivity(Intent(this, BrowserActivity::class.java))
        }
        hostInput = EditText(this).apply {
            hint = "Peer LAN IP (example: 192.168.1.42)"
            setSingleLine(true)
            setText("192.168.1.42")
        }
        root.addView(hostInput, matchWidth())
        portInput = EditText(this).apply {
            hint = "UDP port"; inputType = InputType.TYPE_CLASS_NUMBER
            setText(UdpTransport.DEFAULT_PORT.toString())
        }
        root.addView(portInput, matchWidth())
        addButton(root, "START BACKGROUND NODE (listener + discovery)") { startNode() }
        addButton(root, "FIND NEARBY CANOE NODES") { startNode() }
        addButton(root, "STOP PEER DISCOVERY") {
            startService(Intent(this, CanoeTransportService::class.java).setAction(CanoeTransportService.ACTION_STOP_DISCOVERY))
            log("Peer discovery stop requested; UDP listener remains active.")
        }
        peerList = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        root.addView(TextView(this).apply { text = "SAVED / NEARBY PEERS"; textSize = 14f })
        root.addView(peerList, matchWidth())
        telemetryView = TextView(this).apply { textSize = 13f; setTextIsSelectable(true) }
        root.addView(TextView(this).apply { text = "LIVE NETWORK TELEMETRY"; textSize = 14f })
        root.addView(telemetryView, matchWidth())
        addButton(root, "START LISTENER (background)") { startNode() }
        addButton(root, "SEND 100 TEST PACKETS") {
            transport.sendBurst(hostInput.text.toString().trim(),
                portInput.text.toString().toIntOrNull() ?: UdpTransport.DEFAULT_PORT, 100, 100)
        }
        addButton(root, "RUN 5-MINUTE TEST (300 packets)") {
            transport.sendBurst(hostInput.text.toString().trim(),
                portInput.text.toString().toIntOrNull() ?: UdpTransport.DEFAULT_PORT, 300, 1000)
        }
        addButton(root, "STOP BACKGROUND NODE") {
            startService(Intent(this, CanoeTransportService::class.java).setAction(CanoeTransportService.ACTION_STOP))
            log("Background node stop requested.")
        }
        addButton(root, "SHARE CSV RESULTS") { shareCsvResults() }
        val scroll = ScrollView(this)
        logView = TextView(this).apply { textSize = 12f; setTextIsSelectable(true) }
        scroll.addView(logView)
        root.addView(scroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        setContentView(root)
        renderPeers(PeerDirectory.load(this))
        renderTelemetry()
        log("Ready. Start the background node; Android will show an ongoing notification.")
        log("CSV: ${filesDir.absolutePath}/canoe-udp-events.csv")
    }

    private fun startNode() {
        val port = portInput.text.toString().toIntOrNull() ?: UdpTransport.DEFAULT_PORT
        if (port !in 1..65535) { log("Invalid UDP port."); return }
        val intent = Intent(this, CanoeTransportService::class.java)
            .setAction(CanoeTransportService.ACTION_START)
            .putExtra(CanoeTransportService.EXTRA_PORT, port)
        startForegroundService(intent)
        log("Background node start requested on UDP $port.")
    }

    private fun renderPeers(peers: List<PeerDirectory.Entry>) {
        peerList.removeAllViews()
        if (peers.isEmpty()) {
            peerList.addView(TextView(this).apply {
                text = "No saved peers yet. Both devices must share a broadcast-capable LAN."
            })
            return
        }
        peers.forEach { peer ->
            val seen = SimpleDateFormat("MM-dd HH:mm", Locale.US).format(Date(peer.lastSeenMs))
            val button = Button(this).apply {
                val online = System.currentTimeMillis() - peer.lastSeenMs <= 15000L
                text = "${if (online) "ONLINE" else "LAST SEEN"}  •  ${peer.name}  •  ${peer.address}:${peer.dataPort}  •  $seen"
                setOnClickListener {
                    hostInput.setText(peer.address)
                    portInput.setText(peer.dataPort.toString())
                    log("Selected ${peer.name} at ${peer.address}:${peer.dataPort}")
                }
            }
            peerList.addView(button, matchWidth())
        }
    }

    override fun onStart() {
        super.onStart()
        val filter = IntentFilter().apply {
            addAction(CanoeTransportService.ACTION_PEERS_UPDATED)
            addAction(CanoeTransportService.ACTION_TELEMETRY_UPDATED)
        }
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(peersReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("DEPRECATION")
            registerReceiver(peersReceiver, filter)
        }
        renderPeers(PeerDirectory.load(this))
        renderTelemetry()
    }

    private fun renderTelemetry() {
        val s = NetworkTelemetry.snapshot(this)
        val delivery = if (s.txPackets == 0L) "—" else "%.1f%%".format(Locale.US, s.deliveryPercent)
        val rtt = if (s.ackPackets == 0L) "—" else "%.1f ms".format(Locale.US, s.avgRttMs)
        val peers = PeerDirectory.load(this)
        val online = peers.count { System.currentTimeMillis() - it.lastSeenMs <= 15000L }
        telemetryView.text = "Peers: $online online / ${peers.size} remembered\\n" +
            "TX: ${s.txPackets} packets • ${s.txBytes} bytes\\n" +
            "RX: ${s.rxPackets} packets • ${s.rxBytes} bytes\\n" +
            "ACK: ${s.ackPackets} • missing ACKs: ${s.missingAcks} • delivery: $delivery\\n" +
            "Average ACK RTT: $rtt\\n" +
            "Reachability: UDP beacon seen within 15 seconds (not an end-to-end packet test)"
    }

    override fun onStop() {
        try { unregisterReceiver(peersReceiver) } catch (_: IllegalArgumentException) { }
        super.onStop()
    }

    private fun shareCsvResults() {
        val csv = java.io.File(filesDir, "canoe-udp-events.csv")
        if (!csv.exists() || csv.length() == 0L) {
            log("No CSV results to share yet.")
            return
        }
        val share = Intent(Intent.ACTION_SEND).apply {
            type = "text/csv"
            putExtra(Intent.EXTRA_SUBJECT, "Canoe UDP test results")
            putExtra(Intent.EXTRA_TEXT, csv.readText())
        }
        startActivity(Intent.createChooser(share, "Share Canoe test CSV"))
        log("CSV share sheet opened.")
    }

    private fun addButton(parent: LinearLayout, label: String, action: () -> Unit) {
        parent.addView(Button(this).apply { text = label; setOnClickListener { action() } }, matchWidth())
    }

    private fun matchWidth() = LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
    )

    private fun log(message: String) {
        val time = SimpleDateFormat("HH:mm:ss", Locale.US).format(Date())
        logView.append("$time  $message\n")
    }

    override fun onDestroy() { transport.close(); super.onDestroy() }
}
