package org.canoe.udp

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.IntentFilter
import android.os.Build
import android.net.Uri
import android.os.Bundle
import android.util.Base64
import android.view.KeyEvent
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import java.io.File
import java.net.URLEncoder
import java.util.UUID

/** Canoe browser with app-private MHTML snapshots for offline reading. */
class BrowserActivity : Activity() {
    private lateinit var address: EditText
    private lateinit var web: WebView
    private lateinit var status: TextView
    private lateinit var peersView: TextView
    private lateinit var localServicesView: TextView
    private var localDiscovery: LocalServiceDiscovery? = null
    private var localDiscoveryButton: Button? = null
    private var localDiscoveryActive = false
    private var peersReceiverRegistered = false
    private var readinessReceiverRegistered = false
    private val readinessUpdatedReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) { renderNearbyPeers() }
    }
    private val peersUpdatedReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) { renderNearbyPeers() }
    }
    private lateinit var offlineDir: File
    private var offlineMode = false

    private data class SavedPage(val id: String, val title: String, val url: String, val file: File)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        offlineDir = File(filesDir, "offline-pages").apply { mkdirs() }
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(12, 16, 12, 8) }
        root.addView(TextView(this).apply { text = "CANOE BROWSER"; textSize = 22f })
        val bar = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        address = EditText(this).apply {
            hint = "Enter a website or search"; setSingleLine(true)
            inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_URI
            imeOptions = EditorInfo.IME_ACTION_GO
        }
        bar.addView(address, LinearParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        bar.addView(Button(this).apply { text = "GO"; setOnClickListener { navigate(address.text.toString()) } })
        root.addView(bar)
        val nav = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        nav.addView(Button(this).apply { text = "BACK"; setOnClickListener { if (web.canGoBack()) web.goBack() } })
        nav.addView(Button(this).apply { text = "FORWARD"; setOnClickListener { if (web.canGoForward()) web.goForward() } })
        nav.addView(Button(this).apply { text = "RELOAD"; setOnClickListener { web.reload() } })
        nav.addView(Button(this).apply { text = "HOME"; setOnClickListener { navigate("https://example.com") } })
        root.addView(nav)
        val offline = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        offline.addView(Button(this).apply { text = "SAVE OFFLINE"; setOnClickListener { saveOffline() } },
            LinearParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        offline.addView(Button(this).apply { text = "SAVED PAGES"; setOnClickListener { showSavedPages() } },
            LinearParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        root.addView(offline)
        val transfer = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        transfer.addView(Button(this).apply { text = "SEND PAGE"; setOnClickListener { showSendPage() } },
            LinearParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        transfer.addView(Button(this).apply { text = "RECEIVE PAGE"; setOnClickListener { receivePage() } },
            LinearParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        root.addView(transfer)
        root.addView(Button(this).apply {
            text = "FIND NEARBY CANOE PEERS"
            setOnClickListener { startPeerDiscovery() }
        })
        peersView = TextView(this).apply {
            textSize = 11f
            text = "Nearby peers: discovery not started"
            setPadding(4, 2, 4, 6)
        }
        root.addView(peersView)
        val discoveryButton = Button(this).apply {
            text = "FIND LOCAL WEB SERVICES"
            setOnClickListener { toggleLocalServiceDiscovery(this) }
        }
        localDiscoveryButton = discoveryButton
        root.addView(discoveryButton)
        localServicesView = TextView(this).apply {
            textSize = 11f
            text = "Local services: discovery not started"
            setPadding(4, 2, 4, 6)
        }
        root.addView(localServicesView)
        root.addView(Button(this).apply { text = "SHARE SAVED PAGE POINTER"; setOnClickListener { sharePointer() } })
        status = TextView(this).apply { textSize = 11f; text = "Ready • Android System WebView" }
        root.addView(status)
        web = WebView(this)
        web.settings.apply {
            javaScriptEnabled = true; domStorageEnabled = true
            allowFileAccess = false; allowContentAccess = false
            javaScriptCanOpenWindowsAutomatically = false; setSupportMultipleWindows(false)
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            allowFileAccessFromFileURLs = false; allowUniversalAccessFromFileURLs = false
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val s = request.url.scheme?.lowercase()
                return s != "http" && s != "https" && s != "file"
            }
            @Suppress("DEPRECATION")
            override fun shouldOverrideUrlLoading(view: WebView, url: String): Boolean {
                val s = Uri.parse(url).scheme?.lowercase()
                return s != "http" && s != "https" && s != "file"
            }
            override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
                if (url.startsWith("http://") || url.startsWith("https://")) address.setText(url)
                status.text = if (offlineMode) "Opening saved offline page…" else "Loading…"
            }
            override fun onPageFinished(view: WebView, url: String) {
                if (url.startsWith("http://") || url.startsWith("https://")) address.setText(url)
                status.text = if (offlineMode) "OFFLINE COPY • ${view.title ?: "Saved page"}" else (view.title ?: url)
            }
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: android.webkit.WebResourceError) {
                if (request.isForMainFrame) status.text = "Could not load page: ${error.description}"
            }
        }
        root.addView(web, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        setContentView(root)
        address.setOnEditorActionListener { _, actionId, event ->
            if (actionId == EditorInfo.IME_ACTION_GO ||
                (event?.keyCode == KeyEvent.KEYCODE_ENTER && event.action == KeyEvent.ACTION_DOWN)) {
                navigate(address.text.toString()); true
            } else false
        }
        val pointerId = intent.data?.takeIf { it.scheme == "canoe" && it.host == "offline" }?.lastPathSegment
        val pointedPage = pointerId?.let { findSavedPage(it) }
        if (pointedPage != null) openOffline(pointedPage)
        else navigate(intent.getStringExtra("url") ?: "https://example.com")
    }

    private fun navigate(raw: String) {
        val target = raw.trim()
        if (target.isEmpty()) return
        offlineMode = false
        web.settings.allowFileAccess = false
        web.settings.javaScriptEnabled = true
        val candidate = if (target.contains(" ") || (!target.contains(".") && !target.startsWith("http"))) {
            "https://www.google.com/search?q=" + URLEncoder.encode(target, "UTF-8")
        } else if (target.startsWith("http://", true) || target.startsWith("https://", true)) target
        else "https://$target"
        val uri = Uri.parse(candidate)
        if ((uri.scheme == "http" || uri.scheme == "https") && !uri.host.isNullOrBlank()) {
            address.setText(candidate); web.loadUrl(candidate)
        } else status.text = "Only ordinary HTTP and HTTPS web addresses are supported."
    }

    private fun saveOffline() {
        val url = web.url ?: run { status.text = "There is no page to save."; return }
        if (!url.startsWith("http://") && !url.startsWith("https://")) {
            status.text = "Open an online HTTP/HTTPS page before saving."; return
        }
        val id = UUID.randomUUID().toString()
        val target = File(offlineDir, "$id.mht")
        val title = web.title?.takeIf { it.isNotBlank() } ?: url
        status.text = "Saving complete page archive…"
        web.saveWebArchive(target.absolutePath, false) { result ->
            runOnUiThread {
                val archive = result?.let { File(it) }
                if (archive == null || !archive.exists() || archive.length() == 0L) {
                    target.delete(); status.text = "Offline save failed. Keep the page open and retry."
                } else {
                    val t = Base64.encodeToString(title.toByteArray(Charsets.UTF_8), Base64.NO_WRAP)
                    val u = Base64.encodeToString(url.toByteArray(Charsets.UTF_8), Base64.NO_WRAP)
                    File(offlineDir, "$id.meta").writeText("$t\n$u\n")
                    status.text = "Saved offline • $title"
                }
            }
        }
    }

    private fun savedPages(): List<SavedPage> =
        offlineDir.listFiles { f -> f.extension == "mht" }?.mapNotNull { f ->
            val id = f.nameWithoutExtension
            val meta = File(offlineDir, "$id.meta")
            try {
                val lines = meta.readLines()
                SavedPage(id,
                    String(Base64.decode(lines[0], Base64.DEFAULT), Charsets.UTF_8),
                    String(Base64.decode(lines[1], Base64.DEFAULT), Charsets.UTF_8), f)
            } catch (_: Exception) { null }
        }?.sortedByDescending { it.file.lastModified() } ?: emptyList()

    private fun findSavedPage(id: String): SavedPage? {
        if (!id.matches(Regex("[0-9a-fA-F-]{36}"))) return null
        return savedPages().firstOrNull { it.id == id }
    }

    private fun openOffline(page: SavedPage) {
        offlineMode = true
        web.settings.javaScriptEnabled = false
        web.settings.allowFileAccess = true
        web.settings.allowFileAccessFromFileURLs = false
        web.settings.allowUniversalAccessFromFileURLs = false
        address.setText(page.url)
        status.text = "Opening offline archive…"
        web.loadUrl(Uri.fromFile(page.file).toString())
    }

    private fun showSavedPages() {
        val pages = savedPages()
        if (pages.isEmpty()) {
            AlertDialog.Builder(this).setTitle("Saved pages")
                .setMessage("No offline pages yet. Open a website and tap SAVE OFFLINE.")
                .setPositiveButton("OK", null).show()
        } else {
            AlertDialog.Builder(this).setTitle("Open saved page")
                .setItems(pages.map { it.title }.toTypedArray()) { _, which -> openOffline(pages[which]) }
                .setNegativeButton("CLOSE", null).show()
        }
    }

    private fun toggleLocalServiceDiscovery(button: Button) {
        if (localDiscoveryActive) {
            localDiscovery?.stop()
            localDiscoveryActive = false
            button.text = "FIND LOCAL WEB SERVICES"
            status.text = "Local service discovery stopped."
            return
        }
        val discovery = LocalServiceDiscovery(
            this,
            { services -> runOnUiThread { renderLocalServices(services) } },
            { message -> runOnUiThread { if (::status.isInitialized) status.text = message } }
        )
        localDiscovery = discovery
        localDiscoveryActive = true
        button.text = "STOP LOCAL SERVICE DISCOVERY"
        localServicesView.text = "Searching this LAN for advertised HTTP/HTTPS services…"
        discovery.start()
    }

    private fun renderLocalServices(services: List<LocalServiceDiscovery.Service>) {
        if (!::localServicesView.isInitialized) return
        if (services.isEmpty()) {
            localServicesView.text = if (localDiscoveryActive) {
                "Local services: none found yet • only advertised HTTP/HTTPS DNS-SD services appear here"
            } else "Local services: discovery stopped"
            localServicesView.setOnClickListener(null)
            return
        }
        localServicesView.text = "LOCAL WEB SERVICES (tap to open):\n" + services.joinToString("\n") { service ->
            val endpoint = if (service.host.isBlank()) "resolving…" else "${service.host}:${service.port}"
            "• ${service.instanceName} — ${service.availability} — $endpoint"
        }
        val available = services.filter {
            it.availability == LocalServiceDiscovery.Availability.AVAILABLE && it.host.isNotBlank() && it.port in 1..65535
        }
        if (available.isNotEmpty()) {
            localServicesView.setOnClickListener {
                AlertDialog.Builder(this).setTitle("Open local service")
                    .setItems(available.map { "${it.instanceName}  •  ${it.host}:${it.port}" }.toTypedArray()) { _, which ->
                        val service = available[which]
                        val scheme = if (service.serviceType.startsWith("_https")) "https" else "http"
                        val host = if (service.host.contains(":")) "[${service.host}]" else service.host
                        navigate("$scheme://$host:${service.port}/")
                    }.setNegativeButton("CLOSE", null).show()
            }
        } else localServicesView.setOnClickListener(null)
    }

    private fun startPeerDiscovery() {
        val intent = Intent(this, CanoeTransportService::class.java)
            .setAction(CanoeTransportService.ACTION_START)
            .putExtra(CanoeTransportService.EXTRA_PORT, UdpTransport.DEFAULT_PORT)
        if (Build.VERSION.SDK_INT >= 26) startForegroundService(intent) else startService(intent)
        status.text = "Nearby discovery started • waiting for Canoe beacons on UDP 39014…"
        renderNearbyPeers()
    }

    private fun renderNearbyPeers() {
        if (!::peersView.isInitialized) return
        val now = System.currentTimeMillis()
        val online = PeerDirectory.load(this)
            .filter { now - it.lastSeenMs <= 15000L && it.address.isNotBlank() }
            .sortedBy { it.name.lowercase() }
        peersView.text = if (online.isEmpty()) {
            "Nearby peers: none yet • tap FIND on both phones and use the same broadcast-capable Wi-Fi"
        } else {
            "NEARBY (${online.size} online):\n" + online.joinToString("\n") {
                val ready = ReceiverReadiness.isReady(it.address)
                "• ${it.name} — ${it.address} — ${if (ready) "READY TO RECEIVE" else "ONLINE"}"
            }
        }
    }

    private fun sendPageTo(page: SavedPage, target: String) {
        if (target.isBlank()) { status.text = "No destination address."; return }
        Thread({
            try {
                OfflinePageTransfer.send(target, page = OfflinePageTransfer.Page(page.title, page.url, page.file)) {
                    runOnUiThread { status.text = it }
                }
            } catch (e: Exception) {
                runOnUiThread { status.text = "Page transfer failed: ${e.message}" }
            }
        }, "canoe-page-send").start()
        status.text = "Starting page transfer to $target:${OfflinePageTransfer.PORT}…"
    }

    private fun showManualDestination(page: SavedPage) {
        val host = EditText(this).apply {
            hint = "Receiver phone LAN IP"
            setSingleLine(true)
            inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_URI
        }
        AlertDialog.Builder(this).setTitle("Manual destination")
            .setMessage("The receiver must have RECEIVE PAGE active. Page transfer uses UDP ${OfflinePageTransfer.PORT}.")
            .setView(host)
            .setPositiveButton("SEND") { _, _ -> sendPageTo(page, host.text.toString().trim()) }
            .setNegativeButton("CANCEL", null).show()
    }

    private fun choosePageDestination(page: SavedPage) {
        val now = System.currentTimeMillis()
        val online = PeerDirectory.load(this)
            .filter { now - it.lastSeenMs <= 15000L && it.address.isNotBlank() }
            .sortedBy { it.name.lowercase() }
        if (online.isEmpty()) {
            AlertDialog.Builder(this).setTitle("No nearby Canoe peers")
                .setMessage("Tap FIND NEARBY CANOE PEERS on both phones and wait for discovery, or enter an IP manually.")
                .setPositiveButton("ENTER IP") { _, _ -> showManualDestination(page) }
                .setNegativeButton("CANCEL", null).show()
            return
        }
        val ordered = online.sortedByDescending { ReceiverReadiness.isReady(it.address) }
        val labels = ordered.map { peer ->
            val state = if (ReceiverReadiness.isReady(peer.address)) "READY TO RECEIVE" else "ONLINE — not receiving yet"
            "${peer.name}  •  ${peer.address}  •  $state"
        }.toTypedArray()
        AlertDialog.Builder(this).setTitle("Choose nearby Canoe peer")
            .setItems(labels) { _, which ->
                // The beacon dataPort is the benchmark listener (39013); page transfer
                // intentionally uses its separate fixed UDP port (39015).
                sendPageTo(page, ordered[which].address)
            }
            .setNeutralButton("MANUAL IP") { _, _ -> showManualDestination(page) }
            .setNegativeButton("CANCEL", null).show()
    }

    private fun showSendPage() {
        val pages = savedPages()
        if (pages.isEmpty()) { status.text = "Save a page offline before sending it."; return }
        AlertDialog.Builder(this).setTitle("Choose page to send")
            .setItems(pages.map { it.title }.toTypedArray()) { _, which ->
                choosePageDestination(pages[which])
            }.setNegativeButton("CLOSE", null).show()
    }

    private fun receivePage() {
        if (!ReceiverReadiness.isRunning()) {
            status.text = "Nearby status service is not running yet. Keep Canoe Browser open and retry."
            return
        }
        if (!ReceiverReadiness.setReady(true)) {
            status.text = "Receiver status could not be announced. Check Wi-Fi and retry."
            return
        }
        renderNearbyPeers()
        status.text = "READY TO RECEIVE • announcing readiness to nearby Canoe peers…"
        Thread({
            try {
                val received = OfflinePageTransfer.receiveOne(offlineDir) {
                    runOnUiThread { status.text = it }
                }
                runOnUiThread {
                    val id = received.archive.nameWithoutExtension
                    findSavedPage(id)?.let { openOffline(it) }
                    status.text = "Received and verified • ${received.title}"
                }
            } catch (e: Exception) {
                runOnUiThread { status.text = "Receive stopped: ${e.message}" }
            } finally {
                ReceiverReadiness.setReady(false)
                runOnUiThread { renderNearbyPeers() }
            }
        }, "canoe-page-receive").start()
    }

    private fun sharePointer() {
        val pages = savedPages()
        if (pages.isEmpty()) { status.text = "Save a page offline before sharing its pointer."; return }
        AlertDialog.Builder(this).setTitle("Share a reverse pointer")
            .setItems(pages.map { it.title }.toTypedArray()) { _, which ->
                val p = pages[which]
                val pointer = "canoe://offline/${p.id}"
                val send = Intent(Intent.ACTION_SEND).apply {
                    type = "text/plain"
                    putExtra(Intent.EXTRA_SUBJECT, "Canoe page pointer: ${p.title}")
                    putExtra(Intent.EXTRA_TEXT, "$pointer\n${p.title}\n${p.url}")
                }
                startActivity(Intent.createChooser(send, "Share Canoe reverse pointer"))
                status.text = "Pointer shared. It resolves on the device holding this archive; use SEND PAGE / RECEIVE PAGE to copy the archive to another device."
            }.setNegativeButton("CLOSE", null).show()
    }

    override fun onStart() {
        super.onStart()
        ReceiverReadiness.start(this, PeerDirectory.stableNodeId(this), (Build.MODEL ?: "Canoe").take(32))
        val filter = IntentFilter(CanoeTransportService.ACTION_PEERS_UPDATED)
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(peersUpdatedReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("DEPRECATION")
            registerReceiver(peersUpdatedReceiver, filter)
        }
        peersReceiverRegistered = true
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(readinessUpdatedReceiver, IntentFilter(ReceiverReadiness.ACTION_UPDATED), Context.RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("DEPRECATION")
            registerReceiver(readinessUpdatedReceiver, IntentFilter(ReceiverReadiness.ACTION_UPDATED))
        }
        readinessReceiverRegistered = true
        renderNearbyPeers()
    }

    override fun onStop() {
        if (readinessReceiverRegistered) {
            try { unregisterReceiver(readinessUpdatedReceiver) } catch (_: IllegalArgumentException) { }
            readinessReceiverRegistered = false
        }
        ReceiverReadiness.stop()
        localDiscovery?.stop()
        localDiscovery = null
        localDiscoveryActive = false
        localDiscoveryButton?.text = "FIND LOCAL WEB SERVICES"
        if (peersReceiverRegistered) {
            try { unregisterReceiver(peersUpdatedReceiver) } catch (_: IllegalArgumentException) { }
            peersReceiverRegistered = false
        }
        super.onStop()
    }

    override fun onBackPressed() {
        if (::web.isInitialized && web.canGoBack()) web.goBack()
        else if (offlineMode) navigate("https://example.com")
        else super.onBackPressed()
    }
    override fun onDestroy() {
        if (::web.isInitialized) { web.stopLoading(); web.destroy() }
        super.onDestroy()
    }
    private fun LinearParams(width: Int, height: Int, weight: Float = 0f) =
        LinearLayout.LayoutParams(width, height, weight)
}
