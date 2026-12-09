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
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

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
        nav.addView(Button(this).apply { text = "HOME"; setOnClickListener { showVeniceHome() } })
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
                if (s == "canoe" && request.url.host == "action") {
                    handleHomeAction(request.url.lastPathSegment ?: "")
                    return true
                }
                return s != "http" && s != "https" && s != "file"
            }
            @Suppress("DEPRECATION")
            override fun shouldOverrideUrlLoading(view: WebView, url: String): Boolean {
                val uri = Uri.parse(url)
                val s = uri.scheme?.lowercase()
                if (s == "canoe" && uri.host == "action") {
                    handleHomeAction(uri.lastPathSegment ?: "")
                    return true
                }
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


    /** Render the Venice.local directory entirely on-device; no gateway or WAN is required. */
    private fun showVeniceHome() {
        offlineMode = false
        web.settings.allowFileAccess = false
        web.settings.javaScriptEnabled = false
        address.setText("venice.local")
        status.text = "VENICE.LOCAL • local directory"
        val html = """
            <!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
            <style>
            body{font-family:system-ui,sans-serif;background:#101827;color:#f4f7fb;margin:0;padding:22px}
            .tag{color:#79d8d0;letter-spacing:.18em;font-size:12px;font-weight:700}
            h1{font-size:34px;margin:8px 0}p{color:#b9c6d8;line-height:1.5}
            .card{display:block;text-decoration:none;color:#f4f7fb;background:#1c2b40;border:1px solid #344760;border-radius:14px;padding:16px;margin:12px 0}
            .card b{display:block;font-size:17px;margin-bottom:5px}.card span{color:#b9c6d8;font-size:13px}
            .foot{font-size:12px;color:#91a2b8;margin-top:24px}
            </style></head><body>
            <div class="tag">CANOE • VENICE BEACH</div><h1>Venice.local</h1>
            <p>Your local network, your local directory. Find people, pages, music and services hosted nearby — even when the internet is down.</p>
            <a class="card" href="canoe://action/discover"><b>Find local websites</b><span>Discover services explicitly advertised on this Wi-Fi network.</span></a>
            <a class="card" href="canoe://action/saved"><b>Offline library</b><span>Open pages saved on this device or received from another Canoe user.</span></a>
            <a class="card" href="canoe://action/receive"><b>Receive a page</b><span>Make this device ready to receive a shared offline page.</span></a>
            <a class="card" href="canoe://action/send"><b>Share a page</b><span>Send a saved page to a nearby Canoe peer.</span></a>
            <p class="foot">Local-first • No account required • No internet required for this home screen</p>
            </body></html>
        """.trimIndent()
        web.loadDataWithBaseURL("https://venice.local/", html, "text/html", "UTF-8", null)
    }

    private fun handleHomeAction(action: String) {
        when (action) {
            "discover" -> {
                if (!localDiscoveryActive) localDiscoveryButton?.let { toggleLocalServiceDiscovery(it) }
                status.text = "Searching for advertised local HTTP/HTTPS services…"
            }
            "saved" -> showSavedPages()
            "receive" -> receivePage()
            "send" -> showSendPage()
            else -> status.text = "Unknown Venice.local action."
        }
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
            val marker = if (service.txt["venice"] == "1" && !service.txt["catalog"].isNullOrBlank()) " • VENICE CATALOG" else ""
            "• ${service.instanceName} — ${service.availability} — $endpoint$marker"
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
                        val host = if (service.host.contains(":")) "[${service.host.replace("%", "%25")}]" else service.host
                        val advertisedPath = service.txt["catalog"]
                        val path = if (service.txt["venice"] == "1" &&
                            !advertisedPath.isNullOrBlank() &&
                            advertisedPath.startsWith("/") &&
                            !advertisedPath.startsWith("//") &&
                            !advertisedPath.contains("\\") &&
                            !advertisedPath.contains("..")) advertisedPath else "/"
                        val endpoint = "$scheme://$host:${service.port}$path"
                        if (service.txt["venice"] == "1" && !service.txt["catalog"].isNullOrBlank()) {
                            loadVeniceCatalogue(endpoint)
                        } else navigate(endpoint)
                    }.setNegativeButton("CLOSE", null).show()
            }
        } else localServicesView.setOnClickListener(null)
    }


    private data class CatalogueItem(
        val id: String,
        val type: String,
        val title: String,
        val description: String,
        val url: String
    )

    /** Fetch a bounded, user-selected same-host catalogue and render entries as native Android controls. */
    private fun loadVeniceCatalogue(endpoint: String) {
        val source = try { URL(endpoint) } catch (_: Exception) {
            status.text = "Invalid catalogue address."
            return
        }
        if (source.protocol != "http" && source.protocol != "https") {
            status.text = "Catalogue must use HTTP or HTTPS."
            return
        }
        status.text = "Loading Venice.local catalogue from ${source.host}…"
        Thread({
            var connection: HttpURLConnection? = null
            try {
                connection = (source.openConnection() as HttpURLConnection).apply {
                    connectTimeout = 5000
                    readTimeout = 5000
                    instanceFollowRedirects = false
                    requestMethod = "GET"
                    setRequestProperty("Accept", "application/json")
                }
                val code = connection.responseCode
                if (code !in 200..299) throw IllegalStateException("HTTP $code")
                val length = connection.contentLengthLong
                if (length > 256 * 1024) throw IllegalStateException("Catalogue exceeds 256 KiB limit")
                val bytes = connection.inputStream.use { input ->
                    val out = java.io.ByteArrayOutputStream()
                    val buffer = ByteArray(8192)
                    var total = 0
                    while (true) {
                        val count = input.read(buffer)
                        if (count < 0) break
                        total += count
                        if (total > 256 * 1024) throw IllegalStateException("Catalogue exceeds 256 KiB limit")
                        out.write(buffer, 0, count)
                    }
                    out.toByteArray()
                }
                val json = JSONObject(String(bytes, Charsets.UTF_8))
                if (json.optString("schema") != "venice.catalog.v1") {
                    throw IllegalStateException("Unsupported catalogue schema")
                }
                val title = json.optString("title", "Venice.local").take(120)
                val array = json.optJSONArray("items") ?: throw IllegalStateException("Missing items list")
                if (array.length() > 200) throw IllegalStateException("Catalogue has more than 200 entries")
                val items = ArrayList<CatalogueItem>()
                for (i in 0 until array.length()) {
                    val item = array.optJSONObject(i) ?: continue
                    val id = item.optString("id")
                    val type = item.optString("type")
                    val itemTitle = item.optString("title").take(120)
                    val description = item.optString("description").take(300)
                    val rawUrl = item.optString("url")
                    if (id.isBlank() || id.length > 80 || itemTitle.isBlank()) continue
                    if (type !in setOf("website", "music", "event", "service", "document")) continue
                    val resolved = try { URL(source, rawUrl) } catch (_: Exception) { null } ?: continue
                    if (resolved.protocol != source.protocol || !resolved.host.equals(source.host, true) ||
                        resolved.port != source.port || resolved.userInfo != null) continue
                    items.add(CatalogueItem(id, type, itemTitle, description, resolved.toString()))
                }
                runOnUiThread {
                    if (isFinishing || isDestroyed) return@runOnUiThread
                    showNativeCatalogue(title, source.host, items)
                }
            } catch (e: Exception) {
                runOnUiThread {
                    if (!isFinishing && !isDestroyed) status.text = "Catalogue unavailable: ${e.message ?: "invalid response"}"
                }
            } finally {
                connection?.disconnect()
            }
        }, "canoe-catalogue-fetch").start()
    }

    private fun showNativeCatalogue(title: String, publisher: String, items: List<CatalogueItem>) {
        val scroll = android.widget.ScrollView(this)
        val list = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(20, 12, 20, 12)
        }
        list.addView(TextView(this).apply {
            text = "VENICE.LOCAL  •  $publisher"
            textSize = 12f
            setTextColor(android.graphics.Color.rgb(0, 121, 120))
        })
        list.addView(TextView(this).apply {
            text = title
            textSize = 24f
            setPadding(0, 8, 0, 12)
        })
        if (items.isEmpty()) {
            list.addView(TextView(this).apply {
                text = "This catalogue has no supported entries."
                textSize = 14f
            })
        } else {
            items.forEach { item ->
                val card = LinearLayout(this).apply {
                    orientation = LinearLayout.VERTICAL
                    setPadding(16, 12, 16, 12)
                    setBackgroundColor(android.graphics.Color.rgb(235, 242, 247))
                }
                card.addView(TextView(this).apply {
                    text = item.type.uppercase()
                    textSize = 10f
                    setTextColor(android.graphics.Color.rgb(0, 121, 120))
                })
                card.addView(TextView(this).apply {
                    text = item.title
                    textSize = 18f
                })
                if (item.description.isNotBlank()) card.addView(TextView(this).apply {
                    text = item.description
                    textSize = 13f
                })
                card.addView(Button(this).apply {
                    text = "OPEN"
                    setOnClickListener {
                        loadUrlFromCatalogue(item.url)
                    }
                })
                val params = LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
                ).apply { bottomMargin = 12 }
                list.addView(card, params)
            }
        }
        scroll.addView(list)
        AlertDialog.Builder(this)
            .setTitle("Community catalogue")
            .setView(scroll)
            .setPositiveButton("CLOSE", null)
            .show()
        status.text = "Catalogue loaded • ${items.size} entries • publisher: $publisher"
    }

    private fun loadUrlFromCatalogue(raw: String) {
        val uri = Uri.parse(raw)
        if ((uri.scheme == "http" || uri.scheme == "https") && !uri.host.isNullOrBlank()) {
            navigate(raw)
        } else {
            status.text = "Catalogue entry rejected: unsupported URL."
        }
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
