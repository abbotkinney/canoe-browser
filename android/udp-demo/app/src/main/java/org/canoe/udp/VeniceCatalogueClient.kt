package org.canoe.udp

import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/** Bounded parser/fetcher with an app-private last-known-good catalogue cache. */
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
        val items: List<Item>,
        val cached: Boolean = false
    )

    const val MAX_BYTES = 256 * 1024
    const val MAX_ITEMS = 200
    private val allowedTypes = setOf("website", "music", "event", "service", "document")

    /**
     * Network is always attempted first. On failure, only a previously validated
     * feed for this exact endpoint may be returned from the app-private cache.
     */
    fun fetch(\n        endpoint: String,\n        cacheDir: File? = null,\n        connectionFactory: (URL) -> HttpURLConnection = { it.openConnection() as HttpURLConnection }\n    ): Feed {
        val source = URL(endpoint)
        require(source.protocol == "http" || source.protocol == "https") { "Catalogue must use HTTP or HTTPS" }
        require(source.host.isNotBlank() && source.userInfo == null) { "Invalid catalogue publisher address" }
        val cacheFile = cacheDir?.let { File(it, cacheName(endpoint)) }
        var connection: HttpURLConnection? = null
        var networkFailure: Exception? = null
        try {
            connection = connectionFactory(source).apply {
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
            val feed = parse(source, bytes)
            cacheFile?.let { writeCacheAtomically(it, bytes) }
            return feed
        } catch (error: Exception) {
            networkFailure = error
        } finally {
            connection?.disconnect()
        }

        if (cacheFile != null && cacheFile.isFile && cacheFile.length() in 1..MAX_BYTES.toLong()) {
            try {
                return parse(source, cacheFile.readBytes()).copy(cached = true)
            } catch (_: Exception) {
                // A damaged or no-longer-valid cache is never served.
            }
        }
        throw networkFailure ?: IllegalStateException("Catalogue unavailable")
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

    private fun cacheName(endpoint: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(endpoint.toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) } + ".json"
    }

    private fun writeCacheAtomically(destination: File, bytes: ByteArray) {
        if (bytes.size > MAX_BYTES) return
        destination.parentFile?.mkdirs()
        val temporary = File(destination.parentFile, destination.name + ".tmp")
        try {
            temporary.writeBytes(bytes)
            if (!temporary.renameTo(destination)) {
                destination.delete()
                if (!temporary.renameTo(destination)) temporary.delete()
            }
        } catch (_: Exception) {
            temporary.delete()
        }
        val cacheFiles = destination.parentFile?.listFiles { file ->
            file.isFile && file.name.endsWith(".json")
        }?.sortedByDescending { it.lastModified() }
        cacheFiles?.drop(64)?.forEach { it.delete() }
    }

    private fun effectivePort(url: URL): Int =
        if (url.port >= 0) url.port else if (url.protocol == "https") 443 else 80
}
