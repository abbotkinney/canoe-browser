package org.canoe.udp

import android.app.Activity
import android.content.Intent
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
    private lateinit var discovery: LanDiscovery

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        transport = UdpTransport(filesDir) { line -> runOnUiThread { log(line) } }
        discovery = LanDiscovery(onPeersChanged = { peers -> runOnUiThread { renderPeers(peers) } }) { line -> runOnUiThread { log(line) } }
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(24, 28, 24, 16)
        }
        root.addView(TextView(this).apply { text = "CANOE / UDP"; textSize = 25f })
        root.addView(TextView(this).apply {
            text = "VCF plaintext LAN test • no encryption • no cloud required on local Wi-Fi"
            textSize = 13f
        })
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
        addButton(root, "FIND NEARBY CANOE NODES") { discovery.start() }
        addButton(root, "STOP PEER DISCOVERY") { discovery.stop() }
        peerList = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        root.addView(TextView(this).apply { text = "NEARBY PEERS"; textSize = 14f })
        root.addView(peerList, matchWidth())
        addButton(root, "START LISTENER (this phone)") {
            transport.startListener(portInput.text.toString().toIntOrNull() ?: UdpTransport.DEFAULT_PORT)
        }
        addButton(root, "SEND 100 TEST PACKETS") {
            transport.sendBurst(hostInput.text.toString().trim(),
                portInput.text.toString().toIntOrNull() ?: UdpTransport.DEFAULT_PORT, 100, 100)
        }
        addButton(root, "RUN 5-MINUTE TEST (300 packets)") {
            transport.sendBurst(hostInput.text.toString().trim(),
                portInput.text.toString().toIntOrNull() ?: UdpTransport.DEFAULT_PORT, 300, 1000)
        }
        addButton(root, "STOP LISTENER") { transport.stop() }
        addButton(root, "SHARE CSV RESULTS") { shareCsvResults() }
        val scroll = ScrollView(this)
        logView = TextView(this).apply { textSize = 12f; setTextIsSelectable(true) }
        scroll.addView(logView)
        root.addView(scroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        setContentView(root)
        log("Ready. Keep this screen open during the first test.")
        log("CSV: ${filesDir.absolutePath}/canoe-udp-events.csv")
    }

    private fun renderPeers(peers: List<LanDiscovery.Peer>) {
        peerList.removeAllViews()
        if (peers.isEmpty()) {
            peerList.addView(TextView(this).apply { text = "No peers found yet. Both devices must be on the same LAN." })
            return
        }
        peers.forEach { peer ->
            val button = Button(this).apply {
                text = "${peer.name}  •  ${peer.address}:${peer.dataPort}"
                setOnClickListener {
                    hostInput.setText(peer.address)
                    portInput.setText(peer.dataPort.toString())
                    log("Selected ${peer.name} at ${peer.address}:${peer.dataPort}")
                }
            }
            peerList.addView(button, matchWidth())
        }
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

    override fun onDestroy() { discovery.stop(); transport.close(); super.onDestroy() }
}
