package org.canoe.udp

import android.app.Activity
import android.os.Bundle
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
import android.net.Uri
import java.net.URLEncoder

/** First usable Canoe web shell, backed by Android System WebView. */
class BrowserActivity : Activity() {
    private lateinit var address: EditText
    private lateinit var web: WebView
    private lateinit var status: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(12, 16, 12, 8)
        }
        root.addView(TextView(this).apply {
            text = "CANOE BROWSER"
            textSize = 22f
        })
        val bar = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        address = EditText(this).apply {
            hint = "Enter a website or search"
            setSingleLine(true)
            inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_URI
            imeOptions = EditorInfo.IME_ACTION_GO
        }
        bar.addView(address, LinearParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        bar.addView(Button(this).apply {
            text = "GO"
            setOnClickListener { navigate(address.text.toString()) }
        }, LinearParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        root.addView(bar)
        val controls = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        controls.addView(Button(this).apply { text = "BACK"; setOnClickListener { if (web.canGoBack()) web.goBack() } })
        controls.addView(Button(this).apply { text = "FORWARD"; setOnClickListener { if (web.canGoForward()) web.goForward() } })
        controls.addView(Button(this).apply { text = "RELOAD"; setOnClickListener { web.reload() } })
        controls.addView(Button(this).apply { text = "HOME"; setOnClickListener { navigate("https://example.com") } })
        root.addView(controls)
        status = TextView(this).apply { textSize = 11f; text = "Ready • Android System WebView" }
        root.addView(status)
        web = WebView(this)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            javaScriptCanOpenWindowsAutomatically = false
            setSupportMultipleWindows(false)
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val scheme = request.url.scheme?.lowercase()
                return scheme != "http" && scheme != "https"
            }
            @Suppress("DEPRECATION")
            override fun shouldOverrideUrlLoading(view: WebView, url: String): Boolean {
                val scheme = Uri.parse(url).scheme?.lowercase()
                return scheme != "http" && scheme != "https"
            }
            override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
                address.setText(url)
                status.text = "Loading…"
            }
            override fun onPageFinished(view: WebView, url: String) {
                address.setText(url)
                status.text = view.title ?: url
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
        navigate(intent.getStringExtra("url") ?: "https://example.com")
    }

    private fun navigate(raw: String) {
        val target = raw.trim()
        if (target.isEmpty()) return
        val candidate = if (target.contains(" ") || (!target.contains(".") && !target.startsWith("http"))) {
            "https://www.google.com/search?q=" + URLEncoder.encode(target, "UTF-8")
        } else if (target.startsWith("http://", true) || target.startsWith("https://", true)) {
            target
        } else {
            "https://$target"
        }
        val uri = Uri.parse(candidate)
        if ((uri.scheme == "http" || uri.scheme == "https") && !uri.host.isNullOrBlank()) {
            address.setText(candidate)
            web.loadUrl(candidate)
        } else {
            status.text = "Only ordinary HTTP and HTTPS web addresses are supported."
        }
    }

    override fun onBackPressed() {
        if (::web.isInitialized && web.canGoBack()) web.goBack() else super.onBackPressed()
    }

    override fun onDestroy() {
        if (::web.isInitialized) { web.stopLoading(); web.destroy() }
        super.onDestroy()
    }

    private fun LinearParams(width: Int, height: Int, weight: Float = 0f) =
        LinearLayout.LayoutParams(width, height, weight)
}
