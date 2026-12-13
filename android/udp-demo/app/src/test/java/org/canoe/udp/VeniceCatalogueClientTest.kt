package org.canoe.udp

import java.net.URL
import java.io.ByteArrayInputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.nio.file.Files
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class VeniceCatalogueClientTest {
    private val source = URL("http://192.168.1.20:8080/venice/catalog/index.json")

    @Test fun parsesSupportedEntriesAndResolvesRelativePaths() {
        val json = """{"schema":"venice.catalog.v1","title":"Venice","items":[
            {"id":"music","type":"music","title":"Music room","description":"Local audio","url":"/music/"},
            {"id":"bad","type":"unknown","title":"Ignored","url":"/bad"}
        ]}""".toByteArray()
        val feed = VeniceCatalogueClient.parse(source, json)
        assertEquals("Venice", feed.title)
        assertEquals("192.168.1.20", feed.publisherHost)
        assertEquals(1, feed.items.size)
        assertEquals("http://192.168.1.20:8080/music/", feed.items[0].url)
    }

    @Test fun rejectsOffHostAndOffPortLinks() {
        val json = """{"schema":"venice.catalog.v1","title":"Test","items":[
            {"id":"a","type":"website","title":"External host","url":"http://example.com/"},
            {"id":"b","type":"website","title":"External port","url":"http://192.168.1.20:9090/"},
            {"id":"c","type":"website","title":"Safe","url":"/safe"}
        ]}""".toByteArray()
        val feed = VeniceCatalogueClient.parse(source, json)
        assertEquals(1, feed.items.size)
        assertEquals("Safe", feed.items[0].title)
    }

    @Test fun rejectsUnsupportedSchema() {
        val json = """{"schema":"venice.catalog.v2","title":"Test","items":[]}""".toByteArray()
        val error = runCatching { VeniceCatalogueClient.parse(source, json) }.exceptionOrNull()
        assertTrue(error is IllegalArgumentException)
    }

    @Test fun rejectsOversizedPayload() {
        val error = runCatching {
            VeniceCatalogueClient.parse(source, ByteArray(VeniceCatalogueClient.MAX_BYTES + 1))
        }.exceptionOrNull()
        assertTrue(error is IllegalArgumentException)
    }

    @Test fun servesLastKnownGoodCatalogueWhenPublisherGoesOffline() {
        val json = """{"schema":"venice.catalog.v1","title":"Cached Venice","items":[
            {"id":"home","type":"website","title":"Home","url":"/"}
        ]}""".toByteArray()
        val endpoint = "http://127.0.0.1:8080/catalog.json"
        val cache = Files.createTempDirectory("canoe-catalogue-test").toFile()
        val onlineFactory: (URL) -> HttpURLConnection = { url ->
            object : HttpURLConnection(url) {
                override fun connect() {}
                override fun disconnect() {}
                override fun usingProxy() = false
                override fun getResponseCode() = 200
                override fun getContentLengthLong() = json.size.toLong()
                override fun getInputStream() = ByteArrayInputStream(json)
            }
        }
        try {
            val fresh = VeniceCatalogueClient.fetch(endpoint, cache, onlineFactory)
            assertEquals(false, fresh.cached)
        } finally {
            // The default connection factory now sees an unavailable endpoint;
            // the client must return only the validated last-known-good cache.
        }
        val offline = VeniceCatalogueClient.fetch(endpoint, cache) { throw IOException("publisher offline") }
        assertEquals(true, offline.cached)
        assertEquals("Cached Venice", offline.title)
        assertEquals(1, offline.items.size)
        cache.deleteRecursively()
    }
}
