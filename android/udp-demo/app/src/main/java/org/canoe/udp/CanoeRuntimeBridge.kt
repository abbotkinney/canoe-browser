package org.canoe.udp

import android.app.Activity
import android.app.AlertDialog
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject

/**
 * Native host adapter for the Canoe Runtime Contract.
 *
 * This bridge is attached only while the app-owned Venice.local home screen is
 * displayed. It is removed before ordinary Internet pages or saved archives load.
 * Every capability requires an in-app user approval before its operations work.
 */
class CanoeRuntimeBridge(
    private val activity: Activity,
    private val webView: WebView,
    private val startLocalDiscovery: () -> Unit,
    private val stopLocalDiscovery: () -> Unit,
    private val localServices: () -> List<LocalServiceDiscovery.Service>,
    private val startUdpNode: () -> Unit,
    private val stopUdpNode: () -> Unit,
    private val peers: () -> List<PeerDirectory.Entry>,
    private val nodeId: () -> Long
) {
    companion object {
        private const val CONTRACT_VERSION = "1.0.0"
        private const val RUNTIME_VERSION = "0.2.0"
        private const val MAX_PAYLOAD_CHARS = 4096
        private val CAPABILITIES = setOf(
            "network.discovery",
            "transport.udp",
            "device.identity"
        )
    }

    private val granted = mutableSetOf<String>()

    @JavascriptInterface
    fun getInfo(): String = JSONObject()
        .put("name", "Canoe Android Host Adapter")
        .put("version", RUNTIME_VERSION)
        .put("trust", "native-app-user-approved")
        .put("contractVersion", CONTRACT_VERSION)
        .toString()

    @JavascriptInterface
    fun listCapabilities(): String = JSONArray(CAPABILITIES.sorted()).toString()

    @JavascriptInterface
    fun requestCapability(name: String, callbackId: String) {
        if (!validCallback(callbackId)) return
        if (name !in CAPABILITIES) {
            complete(callbackId, JSONObject().put("ok", false).put("error", "Capability is not installed"))
            return
        }
        synchronized(granted) {
            if (name in granted) {
                complete(callbackId, JSONObject().put("ok", true).put("data", true))
                return
            }
        }
        activity.runOnUiThread {
            if (activity.isFinishing || activity.isDestroyed) {
                complete(callbackId, JSONObject().put("ok", false).put("error", "Canoe host is closing"))
                return@runOnUiThread
            }
            val explanation = when (name) {
                "network.discovery" -> "Allow Canoe to browse explicitly advertised HTTP/HTTPS services on this Wi-Fi network? Discovery can reveal service names and local addresses."
                "transport.udp" -> "Allow Canoe to start its visible local UDP node and nearby-peer beacon. VCF V1 traffic is plaintext and unauthenticated."
                "device.identity" -> "Allow Canoe to read this installation's stable local node identifier. It is not cryptographic proof of identity."
                else -> "Allow this capability?"
            }
            AlertDialog.Builder(activity)
                .setTitle("Canoe capability request")
                .setMessage(explanation)
                .setPositiveButton("ALLOW") { _, _ ->
                    synchronized(granted) { granted.add(name) }
                    complete(callbackId, JSONObject().put("ok", true).put("data", true))
                }
                .setNegativeButton("DENY") { _, _ ->
                    complete(callbackId, JSONObject().put("ok", true).put("data", false))
                }
                .setOnCancelListener {
                    complete(callbackId, JSONObject().put("ok", true).put("data", false))
                }
                .show()
        }
    }

    @JavascriptInterface
    fun invoke(capability: String, operation: String, payloadJson: String, callbackId: String) {
        if (!validCallback(callbackId)) return
        if (payloadJson.length > MAX_PAYLOAD_CHARS) {
            complete(callbackId, JSONObject().put("ok", false).put("error", "Payload exceeds limit"))
            return
        }
        val allowed = synchronized(granted) { capability in granted }
        if (!allowed) {
            complete(callbackId, JSONObject().put("ok", false).put("error", "Capability has not been granted"))
            return
        }
        activity.runOnUiThread {
            try {
                val payload = if (payloadJson.isBlank()) JSONObject() else JSONObject(payloadJson)
                val data = when (capability) {
                    "network.discovery" -> when (operation) {
                        "start" -> { startLocalDiscovery(); JSONObject().put("state", "starting") }
                        "stop" -> { stopLocalDiscovery(); JSONObject().put("state", "stopped") }
                        "list" -> JSONArray().also { out ->
                            localServices().forEach { service ->
                                out.put(JSONObject()
                                    .put("name", service.instanceName)
                                    .put("type", service.serviceType)
                                    .put("host", service.host)
                                    .put("port", service.port)
                                    .put("availability", service.availability.name.lowercase())
                                    .put("lastSeenMs", service.lastSeenMs)
                                    .put("txt", JSONObject(service.txt)))
                            }
                        }
                        else -> throw IllegalArgumentException("Unsupported discovery operation")
                    }
                    "transport.udp" -> when (operation) {
                        "start" -> { startUdpNode(); JSONObject().put("state", "starting").put("plaintext", true) }
                        "stop" -> { stopUdpNode(); JSONObject().put("state", "stop-requested") }
                        "peers" -> JSONArray().also { out ->
                            peers().forEach { peer ->
                                out.put(JSONObject()
                                    .put("nodeId", java.lang.Long.toUnsignedString(peer.nodeId))
                                    .put("name", peer.name)
                                    .put("address", peer.address)
                                    .put("port", peer.dataPort)
                                    .put("lastSeenMs", peer.lastSeenMs))
                            }
                        }
                        else -> throw IllegalArgumentException("Unsupported UDP operation")
                    }
                    "device.identity" -> when (operation) {
                        "read" -> JSONObject()
                            .put("nodeId", java.lang.Long.toUnsignedString(nodeId()))
                            .put("kind", "local-stable-id")
                            .put("authenticated", false)
                        else -> throw IllegalArgumentException("Unsupported identity operation")
                    }
                    else -> throw IllegalArgumentException("Capability is not installed")
                }
                complete(callbackId, JSONObject().put("ok", true).put("data", data))
            } catch (error: Exception) {
                complete(callbackId, JSONObject().put("ok", false)
                    .put("error", error.message ?: "Native operation failed"))
            }
        }
    }

    private fun validCallback(id: String): Boolean = id.matches(Regex("[A-Za-z0-9_-]{1,48}"))

    private fun complete(callbackId: String, result: JSONObject) {
        val id = JSONObject.quote(callbackId)
        val json = JSONObject.quote(result.toString())
        activity.runOnUiThread {
            if (!activity.isFinishing && !activity.isDestroyed) {
                webView.evaluateJavascript(
                    "window.CanoeRuntimeHost&&window.CanoeRuntimeHost._resolve($id,JSON.parse($json));",
                    null
                )
            }
        }
    }
}
