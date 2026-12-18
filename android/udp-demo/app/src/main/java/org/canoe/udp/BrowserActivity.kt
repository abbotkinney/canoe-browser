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
import android.graphics.Color
import android.content.res.ColorStateList
import android.util.Base64
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.Manifest
import android.content.pm.PackageManager
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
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
    private data class CanoeSkin(
        val label: String,
        val outer: Int,
        val surface: Int,
        val accent: Int,
        val text: Int,
        val muted: Int,
        val page: String,
        val pageText: String,
        val card: String,
        val cardBorder: String,
        val highlight: String
    )

    private val skins = listOf(
        CanoeSkin("Sunlight", Color.rgb(244, 218, 145), Color.rgb(250, 238, 198),
            Color.rgb(214, 166, 69), Color.rgb(69, 52, 24), Color.rgb(119, 94, 48),
            "#F8EBC3", "#443719", "#F2D98F", "#D5B96E", "#9A762B"),
        CanoeSkin("LWeb", Color.rgb(19, 31, 43), Color.rgb(28, 43, 58),
            Color.rgb(66, 151, 139), Color.rgb(237, 244, 244), Color.rgb(174, 195, 197),
            "#101827", "#F4F7FB", "#1C2B40", "#344760", "#79D8D0"),
        CanoeSkin("Quiet", Color.rgb(222, 225, 207), Color.rgb(235, 237, 222),
            Color.rgb(151, 164, 132), Color.rgb(54, 63, 49), Color.rgb(105, 113, 94),
            "#E8EBDD", "#3D4738", "#F1F2E8", "#D0D5C3", "#74866A")
    )
    private var activeSkin = 0 // Sunlight (boat yellow) by default
    private lateinit var browserRoot: LinearLayout
    private var internalPage = "home"
    private lateinit var address: EditText
    private lateinit var web: WebView
    private lateinit var status: TextView
    private lateinit var peersView: TextView
    private lateinit var localServicesView: TextView
    private var localDiscovery: LocalServiceDiscovery? = null
    private var localDiscoveryButton: Button? = null
    private var localDiscoveryActive = false
    private var runtimeBridge: CanoeRuntimeBridge? = null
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
        activeSkin = getSharedPreferences("canoe-browser", MODE_PRIVATE)
            .getInt("skin-index-v2", 0).coerceIn(0, skins.lastIndex)
        browserRoot = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(12, 10, 12, 8)
        }
        val bar = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        address = EditText(this).apply {
            hint = "Enter a website or search"; setSingleLine(true)
            inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_URI
            imeOptions = EditorInfo.IME_ACTION_GO
        }
        bar.addView(address, LinearParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        bar.addView(Button(this).apply { text = "GO"; setOnClickListener { navigate(address.text.toString()) } })
        browserRoot.addView(bar)
        val nav = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
        }
        nav.addView(Button(this).apply { text = "BACK"; setOnClickListener { if (web.canGoBack()) web.goBack() } })
        nav.addView(Button(this).apply { text = "FORWARD"; setOnClickListener { if (web.canGoForward()) web.goForward() } })
        nav.addView(Button(this).apply { text = "RELOAD"; setOnClickListener { web.reload() } })
        nav.addView(Button(this).apply { text = "HOME"; setOnClickListener { showVeniceHome() } })
        nav.addView(Button(this).apply { text = "SKIN"; setOnClickListener { showSkinPicker() } })
        browserRoot.addView(nav)
        val offline = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
        }
        offline.addView(Button(this).apply { text = "SAVE OFFLINE"; setOnClickListener { saveOffline() } },
            LinearParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        offline.addView(Button(this).apply { text = "SAVED PAGES"; setOnClickListener { showSavedPages() } },
            LinearParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        browserRoot.addView(offline)
        val transfer = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
        }
        transfer.addView(Button(this).apply { text = "SEND PAGE"; setOnClickListener { showSendPage() } },
            LinearParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        transfer.addView(Button(this).apply { text = "RECEIVE PAGE"; setOnClickListener { receivePage() } },
            LinearParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        browserRoot.addView(transfer)
        browserRoot.addView(Button(this).apply {
            text = "FIND NEARBY CANOE PEERS"
            setOnClickListener { startPeerDiscovery() }
        })
        peersView = TextView(this).apply {
            textSize = 11f
            text = "Nearby peers: discovery not started"
            setPadding(4, 2, 4, 6)
        }
        browserRoot.addView(peersView)
        val discoveryButton = Button(this).apply {
            text = "FIND LOCAL WEB SERVICES"
            setOnClickListener { toggleLocalServiceDiscovery(this) }
        }
        localDiscoveryButton = discoveryButton
        browserRoot.addView(discoveryButton)
        localServicesView = TextView(this).apply {
            textSize = 11f
            text = "Local services: discovery not started"
            setPadding(4, 2, 4, 6)
        }
        browserRoot.addView(localServicesView)
        browserRoot.addView(Button(this).apply { text = "SHARE SAVED PAGE POINTER"; setOnClickListener { sharePointer() } })
        status = TextView(this).apply { textSize = 11f; text = "Ready • Android System WebView" }
        browserRoot.addView(status)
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
                if (s == "http" || s == "https") detachRuntimeBridge()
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
                if (s == "http" || s == "https") detachRuntimeBridge()
                return s != "http" && s != "https" && s != "file"
            }
            override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
                if (url != "https://venice.local/") detachRuntimeBridge()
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
        web.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) { runOnUiThread { askMicrophone(request) } }
            override fun onPermissionRequestCanceled(request: PermissionRequest) {
                if (pendingMic === request) pendingMic = null
            }
        }
        browserRoot.addView(web, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        setContentView(browserRoot)
        applySkin()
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
        internalPage = "home"
        offlineMode = false
        web.settings.allowFileAccess = false
        web.settings.javaScriptEnabled = true
        attachRuntimeBridge()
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
            <a class="card" href="canoe://action/lora"><b>LoRa &amp; mesh field guide</b><span>Open Meshtastic, MeshCore, Reticulum, LoRaWAN and radio-network resources over the internet.</span></a>
            <a class="card" href="canoe://action/saved"><b>Offline library</b><span>Open pages saved on this device or received from another Canoe user.</span></a>
            <a class="card" href="canoe://action/receive"><b>Receive a page</b><span>Make this device ready to receive a shared offline page.</span></a>
            <a class="card" href="canoe://action/send"><b>Share a page</b><span>Send a saved page to a nearby Canoe peer.</span></a>
            <section class="card"><b>Canoe Runtime • native host</b><span id="runtime-info">Checking host adapter…</span>
              <p><button onclick="runRuntime('network.discovery','start')">Allow &amp; start local service discovery</button></p>
              <p><button onclick="runRuntime('network.discovery','list')">List discovered web services</button></p>
              <p><button onclick="runRuntime('transport.udp','start')">Allow &amp; start UDP peer node</button></p>
              <p><button onclick="runRuntime('transport.udp','peers')">List nearby Canoe peers</button></p>
              <p><button onclick="runRuntime('transport.udp','stop')">Stop UDP peer node</button></p>
              <pre id="runtime-result" style="white-space:pre-wrap;overflow-wrap:anywhere;color:#b9c6d8"></pre>
            </section>
            <p class="foot">Local-first • No account required • No internet required for this home screen</p>
            <script>
            (function(){
              var pending={},seq=0;
              window.CanoeRuntimeHost={_resolve:function(id,result){if(pending[id]){pending[id](result);delete pending[id];}}};
              function call(method,args){return new Promise(function(resolve){var id='c'+(++seq);pending[id]=resolve;args.push(id);window.CanoeNative[method].apply(window.CanoeNative,args);});}
              window.CANOE_HOST_RUNTIME={
                getInfo:async function(){return JSON.parse(CanoeNative.getInfo());},
                listCapabilities:async function(){return JSON.parse(CanoeNative.listCapabilities());},
                requestCapability:async function(name){var r=await call('requestCapability',[name]);if(!r.ok)throw Error(r.error||'Capability request failed');return r.data===true;},
                invoke:async function(capability,operation,payload){var r=await call('invoke',[capability,operation,JSON.stringify(payload||{})]);if(!r.ok)throw Error(r.error||'Native operation failed');return r.data;}
              };
              window.CanoeRuntime={contractVersion:'1.0.0',mode:'android-host-adapter',getInfo:window.CANOE_HOST_RUNTIME.getInfo,listCapabilities:window.CANOE_HOST_RUNTIME.listCapabilities,requestCapability:window.CANOE_HOST_RUNTIME.requestCapability,invoke:window.CANOE_HOST_RUNTIME.invoke};
              window.CANOE_HOST_RUNTIME.getInfo().then(function(i){document.getElementById('runtime-info').textContent=i.name+' v'+i.version+' • '+i.trust+' • contract '+i.contractVersion;}).catch(function(e){document.getElementById('runtime-info').textContent=e.message;});
              window.runRuntime=async function(cap,op){var out=document.getElementById('runtime-result');try{var allowed=await CanoeRuntime.requestCapability(cap);if(!allowed){out.textContent='Permission denied: '+cap;return;}var data=await CanoeRuntime.invoke(cap,op,{});out.textContent=JSON.stringify(data,null,2);}catch(e){out.textContent='Runtime error: '+e.message;}};
            })();
            </script>
            </body></html>
        """.trimIndent()
        web.loadDataWithBaseURL("https://venice.local/", skinHtml(html), "text/html", "UTF-8", null)
    }

    /** Curated Internet directory for LoRa and mesh-network research. */
    private fun showLoraDirectory() {
        internalPage = "lora"
        detachRuntimeBridge()
        offlineMode = false
        web.settings.allowFileAccess = false
        web.settings.javaScriptEnabled = false
        address.setText("canoe://lora")
        status.text = "LORA FIELD GUIDE • links open over the phone's normal internet connection"
        val html = """
            <!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
            <style>
            body{font-family:system-ui,sans-serif;background:#101827;color:#f4f7fb;margin:0;padding:22px}
            .tag{color:#79d8d0;letter-spacing:.16em;font-size:12px;font-weight:700}
            h1{font-size:30px;margin:8px 0}h2{font-size:17px;margin:22px 0 8px;color:#79d8d0}
            p{color:#b9c6d8;line-height:1.5}.card{display:block;text-decoration:none;color:#f4f7fb;background:#1c2b40;border:1px solid #344760;border-radius:14px;padding:15px;margin:10px 0}
            .card b{display:block;font-size:16px;margin-bottom:5px}.card span{color:#b9c6d8;font-size:13px;line-height:1.4}
            .note{background:#172235;border-left:3px solid #79d8d0;padding:12px;border-radius:8px;color:#c8d4e3;font-size:13px;line-height:1.5}
            a.back{color:#79d8d0;text-decoration:none}
            </style></head><body>
            <div class="tag">CANOE • INTERNET DIRECTORY</div><h1>LoRa &amp; mesh field guide</h1>
            <p>Research radio networks, firmware, clients, gateways and community deployments. These links open as ordinary HTTPS websites using your phone's internet connection.</p>
            <div class="note"><b>Keep the network types straight:</b> Meshtastic and MeshCore are independent LoRa mesh ecosystems. Reticulum is a broader networking stack that can use LoRa and other transports. ChirpStack and The Things Network are LoRaWAN infrastructure, not Meshtastic/MeshCore mesh networks. A shared radio band does not make their protocols interoperable.</div>
            <h2>LoRa mesh networks</h2>
            <a class="card" href="https://meshtastic.org/docs/introduction/"><b>Meshtastic documentation</b><span>Off-grid LoRa messaging, network concepts, supported devices and setup.</span></a>
            <a class="card" href="https://client.meshtastic.org/"><b>Meshtastic web client</b><span>Browser interface for supported radio connections. Bluetooth and USB support depend on the browser and platform; USB Serial is mainly a desktop-browser path.</span></a>
            <a class="card" href="https://meshcore.co.uk/"><b>MeshCore</b><span>Independent LoRa mesh firmware and ecosystem.</span></a>
            <a class="card" href="https://reticulum.network/"><b>Reticulum Network Stack</b><span>Transport-independent networking designed to work across constrained links, including LoRa.</span></a>
            <h2>LoRaWAN networks</h2>
            <a class="card" href="https://www.chirpstack.io/docs/"><b>ChirpStack</b><span>Open-source LoRaWAN network server documentation for gateways, devices and integrations.</span></a>
            <a class="card" href="https://www.thethingsnetwork.org/"><b>The Things Network</b><span>Community LoRaWAN network and learning resources.</span></a>
            <a class="card" href="https://lora-alliance.org/lorawan-for-developers/"><b>LoRa Alliance</b><span>LoRaWAN standards and developer resources.</span></a>
            <h2>Use Canoe with these resources</h2>
            <p>Open a page while online, then tap <b>SAVE OFFLINE</b> to keep an MHTML copy in Canoe. Saved pages can be reopened offline and shared with another Canoe phone on the same reachable LAN. This does not send ordinary web pages over LoRa.</p>
            <p><a class="back" href="canoe://action/home">← Back to Venice.local</a></p>
            </body></html>
        """.trimIndent()
        web.loadDataWithBaseURL("https://venice.local/lora/", skinHtml(html), "text/html", "UTF-8", null)
    }

    private fun showSkinPicker() {
        val labels = skins.map { it.label }.toTypedArray()
        AlertDialog.Builder(this)
            .setTitle("Canoe appearance")
            .setSingleChoiceItems(labels, activeSkin) { dialog, which ->
                activeSkin = which
                getSharedPreferences("canoe-browser", MODE_PRIVATE).edit()
                    .putInt("skin-index-v2", which).apply()
                applySkin()
                when (internalPage) {
                    "home" -> showVeniceHome()
                    "lora" -> showLoraDirectory()
                }
                dialog.dismiss()
            }
            .setNegativeButton("CLOSE", null)
            .show()
    }

    private fun applySkin() {
        val skin = skins[activeSkin]
        fun tint(view: View) {
            if (view is WebView) return // Never recolor arbitrary websites or saved page content.
            when (view) {
                is LinearLayout -> view.setBackgroundColor(
                    if (view === browserRoot) skin.outer else skin.surface
                )
                is Button -> {
                    view.backgroundTintList = ColorStateList.valueOf(skin.surface)
                    view.setTextColor(skin.text)
                }
                is EditText -> {
                    view.setTextColor(skin.text)
                    view.setHintTextColor(skin.muted)
                    view.backgroundTintList = ColorStateList.valueOf(skin.accent)
                }
                is TextView -> view.setTextColor(skin.muted)
            }
            if (view is ViewGroup) {
                for (i in 0 until view.childCount) tint(view.getChildAt(i))
            }
        }
        tint(browserRoot)
        window.statusBarColor = skin.outer
        window.navigationBarColor = skin.outer
        window.decorView.systemUiVisibility =
            if (activeSkin == 1) 0 else
                View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
    }

    private fun skinHtml(source: String): String {
        val skin = skins[activeSkin]
        val replacements = listOf(
            "#101827" to skin.page,
            "#f4f7fb" to skin.pageText,
            "#79d8d0" to skin.highlight,
            "#b9c6d8" to skin.mutedHex(),
            "#1c2b40" to skin.card,
            "#344760" to skin.cardBorder,
            "#91a2b8" to skin.mutedHex(),
            "#172235" to skin.card,
            "#c8d4e3" to skin.pageText
        )
        var result = source
        replacements.forEach { (from, to) -> result = result.replace(from, to, ignoreCase = true) }
        return result
    }

    private fun CanoeSkin.mutedHex(): String =
        String.format("#%06X", 0xFFFFFF and muted)

    private fun handleHomeAction(action: String) {
        when (action) {
            "discover" -> {
                if (!localDiscoveryActive) localDiscoveryButton?.let { toggleLocalServiceDiscovery(it) }
                status.text = "Searching for advertised local HTTP/HTTPS services…"
            }
            "saved" -> showSavedPages()
            "receive" -> receivePage()
            "send" -> showSendPage()
            "lora" -> showLoraDirectory()
            "home" -> showVeniceHome()
            else -> status.text = "Unknown Venice.local action."
        }
    }

    private fun navigate(raw: String) {
        internalPage = "web"
        detachRuntimeBridge()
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
        detachRuntimeBridge()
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
                val publishers = available.filter { it.txt["venice"] == "1" && !it.txt["catalog"].isNullOrBlank() }
                val choices = available.map { "${it.instanceName}  •  ${it.host}:${it.port}" }.toMutableList()
                if (publishers.size > 1) choices.add(0, "OPEN ALL ${publishers.size} VENICE CATALOGUES")
                AlertDialog.Builder(this).setTitle("Open local service")
                    .setItems(choices.toTypedArray()) { _, selected ->
                        if (publishers.size > 1 && selected == 0) {
                            loadAllVeniceCatalogues(publishers)
                        } else {
                            val index = if (publishers.size > 1) selected - 1 else selected
                            val service = available[index]
                            val scheme = if (service.serviceType.startsWith("_https")) "https" else "http"
                            val host = if (service.host.contains(":")) "[${service.host.replace("%", "%25")}]" else service.host
                            val path = service.txt["catalog"]?.takeIf {
                                it.startsWith("/") && !it.startsWith("//") && !it.contains("\\") && !it.contains("..")
                            } ?: "/"
                            val endpoint = "$scheme://$host:${service.port}$path"
                            if (service.txt["venice"] == "1" && !service.txt["catalog"].isNullOrBlank()) loadVeniceCatalogue(endpoint)
                            else navigate(endpoint)
                        }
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

    /** Fetch one explicitly selected publisher catalogue. */
    private fun loadVeniceCatalogue(endpoint: String) {
        val host = try { URL(endpoint).host } catch (_: Exception) { "unknown publisher" }
        loadCatalogueEndpoints(listOf(endpoint to host))
    }

    /** Aggregate independent local publishers; no central catalogue server is assumed. */
    private fun loadAllVeniceCatalogues(services: List<LocalServiceDiscovery.Service>) {
        val endpoints = services.take(12).mapNotNull { service ->
            val scheme = if (service.serviceType.startsWith("_https")) "https" else "http"
            val host = if (service.host.contains(":")) "[${service.host.replace("%", "%25")}]" else service.host
            val path = service.txt["catalog"] ?: return@mapNotNull null
            if (!path.startsWith("/") || path.startsWith("//") || path.contains("\\") || path.contains("..")) return@mapNotNull null
            "$scheme://$host:${service.port}$path" to service.instanceName
        }
        loadCatalogueEndpoints(endpoints)
    }

    private fun loadCatalogueEndpoints(endpoints: List<Pair<String, String>>) {
        if (endpoints.isEmpty()) { status.text = "No valid Venice catalogues found."; return }
        status.text = "Loading ${endpoints.size} local catalogue(s)…"
        Thread({
            val merged = ArrayList<CatalogueItem>()
            val publisherNames = ArrayList<String>()
            endpoints.forEach { (endpoint, name) ->
                try {
                    val feed = VeniceCatalogueClient.fetch(endpoint, File(filesDir, "venice-catalogue-cache"))
                    publisherNames.add("$name (${feed.publisherHost})${if (feed.cached) " • CACHED" else ""}")
                    feed.items.take((500 - merged.size).coerceAtLeast(0)).forEach { item ->
                        merged.add(CatalogueItem(
                            id = "${feed.publisherHost}:${item.id}",
                            type = item.type,
                            title = item.title,
                            description = item.description,
                            url = item.url
                        ))
                    }
                } catch (_: Exception) {
                    publisherNames.add("$name (unavailable)")
                }
            }
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                showNativeCatalogue("Venice.local • ${publisherNames.size} publishers", publisherNames.joinToString(" • "), merged)
                status.text = "Combined catalogue • ${merged.size} entries from ${endpoints.size} publishers"
            }
        }, "canoe-catalogue-aggregate").start()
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

    private fun attachRuntimeBridge() {
        detachRuntimeBridge()
        runtimeBridge = CanoeRuntimeBridge(
            activity = this,
            webView = web,
            startLocalDiscovery = { if (!localDiscoveryActive) localDiscoveryButton?.let { toggleLocalServiceDiscovery(it) } },
            stopLocalDiscovery = { if (localDiscoveryActive) localDiscoveryButton?.let { toggleLocalServiceDiscovery(it) } },
            localServices = { localDiscovery?.snapshot().orEmpty() },
            startUdpNode = { startPeerDiscovery() },
            stopUdpNode = { stopPeerDiscovery() },
            peers = { PeerDirectory.load(this) },
            nodeId = { PeerDirectory.stableNodeId(this) }
        )
        web.addJavascriptInterface(runtimeBridge!!, "CanoeNative")
    }

    private fun detachRuntimeBridge() {
        if (::web.isInitialized) web.removeJavascriptInterface("CanoeNative")
        runtimeBridge = null
    }

    private fun stopPeerDiscovery() {
        startService(Intent(this, CanoeTransportService::class.java).setAction(CanoeTransportService.ACTION_STOP))
        status.text = "Canoe UDP node stop requested."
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
        detachRuntimeBridge()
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
    // ---- Microphone for L-Web sound (Chirp, Spaces) ----
    // Only audio capture is ever granted, only to https pages, and only after the person
    // says yes for that site. The Android permission is asked the first time.
    private var pendingMic: PermissionRequest? = null
    private val micSites = mutableSetOf<String>()
    private val micRequestCode = 4413

    private fun askMicrophone(request: PermissionRequest) {
        val origin = request.origin
        val audioOnly = request.resources.all { it == PermissionRequest.RESOURCE_AUDIO_CAPTURE }
        if (!audioOnly || origin.scheme != "https" || offlineMode) { request.deny(); return }
        val site = "${origin.scheme}://${origin.host}"
        val grant = {
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
            } else {
                pendingMic = request
                requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), micRequestCode)
            }
        }
        if (site in micSites) { grant(); return }
        AlertDialog.Builder(this)
            .setTitle("Use the microphone?")
            .setMessage("${origin.host} wants to listen for L-Web sound. Canoe only lets it hear; nothing is recorded or sent by Canoe itself.")
            .setPositiveButton("Allow") { _, _ -> micSites.add(site); grant() }
            .setNegativeButton("Block") { _, _ -> request.deny() }
            .setOnCancelListener { request.deny() }
            .show()
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != micRequestCode) return
        val req = pendingMic ?: return
        pendingMic = null
        if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) req.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
        else {
            req.deny()
            status.text = "Microphone is off for Canoe. Turn it on in Settings → Apps → Canoe → Permissions."
        }
    }

    override fun onDestroy() {
        if (::web.isInitialized) { web.stopLoading(); web.destroy() }
        super.onDestroy()
    }
    private fun LinearParams(width: Int, height: Int, weight: Float = 0f) =
        LinearLayout.LayoutParams(width, height, weight)
}
