package org.canoe.udp

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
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

    private fun showSendPage() {
        val pages = savedPages()
        if (pages.isEmpty()) { status.text = "Save a page offline before sending it."; return }
        AlertDialog.Builder(this).setTitle("Choose page to send")
            .setItems(pages.map { it.title }.toTypedArray()) { _, which ->
                val page = pages[which]
                val host = EditText(this).apply {
                    hint = "Receiver phone LAN IP"
                    setSingleLine(true)
                    inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_URI
                }
                AlertDialog.Builder(this).setTitle("Send to Canoe peer")
                    .setMessage("The other phone must have Canoe Browser open with RECEIVE PAGE active on the same reachable Wi-Fi LAN.")
                    .setView(host)
                    .setPositiveButton("SEND") { _, _ ->
                        val target = host.text.toString().trim()
                        if (target.isBlank()) { status.text = "Enter the receiver's LAN IP."; return@setPositiveButton }
                        Thread({
                            try {
                                OfflinePageTransfer.send(target, page = OfflinePageTransfer.Page(page.title, page.url, page.file)) {
                                    runOnUiThread { status.text = it }
                                }
                            } catch (e: Exception) {
                                runOnUiThread { status.text = "Page transfer failed: ${e.message}" }
                            }
                        }, "canoe-page-send").start()
                        status.text = "Starting page transfer to $target…"
                    }
                    .setNegativeButton("CANCEL", null).show()
            }.setNegativeButton("CLOSE", null).show()
    }

    private fun receivePage() {
        status.text = "Starting receiver on UDP ${OfflinePageTransfer.PORT}…"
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
