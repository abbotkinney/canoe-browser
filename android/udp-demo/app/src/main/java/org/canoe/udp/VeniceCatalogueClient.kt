package org.canoe.udp

import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL

/** Bounded parser/fetcher for user-selected Venice.local catalogue feeds. */
object VeniceCatalogueClient {
    data class Item(
        val id: String,
        val type: String,
        val title: String,
        val description: String,
        val url: String
    )

    data class Feed(
        val title: String,
        val publisherHost: String,
        val items: List<Item>
    )

    const val MAX_BYTES = 256 * 1024
    const val MAX_ITEMS = 200
    private val allowedTypes = setOf("website", "music", "event", "service", "document")

    fun fetch(endpoint: String): Feed {
        val source = URL(endpoint)
        require(source.protocol == "http" || source.protocol == "https") { "Catalogue must use HTTP or HTTPS" }
        require(source.host.isNotBlank() && source.userInfo == null) { "Invalid catalogue publisher address" }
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
            require(code in 200..299) { "HTTP $code" }
            require(connection.contentLengthLong <= MAX_BYTES) { "Catalogue exceeds 256 KiB limit" }
            val bytes = connection.inputStream.use { input ->
                val out = ByteArrayOutputStream()
                val buffer = ByteArray(8192)
                var total = 0
                while (true) {
                    val count = input.read(buffer)
                    if (count < 0) break
                    total += count
                    require(total <= MAX_BYTES) { "Catalogue exceeds 256 KiB limit" }
                    out.write(buffer, 0, count)
                }
                out.toByteArray()
            }
            return parse(source, bytes)
        } finally {
            connection?.disconnect()
        }
    }

    fun parse(source: URL, bytes: ByteArray): Feed {
        require(bytes.size <= MAX_BYTES) { "Catalogue exceeds 256 KiB limit" }
        require(source.protocol == "http" || source.protocol == "https")
        require(source.host.isNotBlank() && source.userInfo == null)
        val json = JSONObject(String(bytes, Charsets.UTF_8))
        require(json.optString("schema") == "venice.catalog.v1") { "Unsupported catalogue schema" }
        val title = json.optString("title", "Venice.local").take(120).ifBlank { "Venice.local" }
        val array = json.optJSONArray("items") ?: throw IllegalArgumentException("Missing items list")
        require(array.length() <= MAX_ITEMS) { "Catalogue has more than 200 entries" }
        val items = ArrayList<Item>()
        for (i in 0 until array.length()) {
            val item = array.optJSONObject(i) ?: continue
            val id = item.optString("id")
            val type = item.optString("type")
            val itemTitle = item.optString("title").take(120)
            val description = item.optString("description").take(300)
            val rawUrl = item.optString("url")
            if (id.isBlank() || id.length > 80 || itemTitle.isBlank()) continue
            if (type !in allowedTypes || rawUrl.isBlank()) continue
            val resolved = try { URL(source, rawUrl) } catch (_: Exception) { null } ?: continue
            if (resolved.protocol != source.protocol ||
                !resolved.host.equals(source.host, true) ||
                effectivePort(resolved) != effectivePort(source) ||
                resolved.userInfo != null) continue
            items.add(Item(id, type, itemTitle, description, resolved.toString()))
        }
        return Feed(title, source.host, items)
    }

    private fun effectivePort(url: URL): Int =
        if (url.port >= 0) url.port else if (url.protocol == "https") 443 else 80
}
