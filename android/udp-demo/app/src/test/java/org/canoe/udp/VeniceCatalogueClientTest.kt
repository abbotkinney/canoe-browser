package org.canoe.udp

import java.net.URL
import java.net.InetSocketAddress
import java.nio.file.Files
import com.sun.net.httpserver.HttpServer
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
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/catalog.json") { exchange ->
            exchange.sendResponseHeaders(200, json.size.toLong())
            exchange.responseBody.use { it.write(json) }
        }
        server.start()
        val endpoint = "http://127.0.0.1:" + server.address.port + "/catalog.json"
        val cache = Files.createTempDirectory("canoe-catalogue-test").toFile()
        try {
            val fresh = VeniceCatalogueClient.fetch(endpoint, cache)
            assertEquals(false, fresh.cached)
        } finally {
            server.stop(0)
        }
        val offline = VeniceCatalogueClient.fetch(endpoint, cache)
        assertEquals(true, offline.cached)
        assertEquals("Cached Venice", offline.title)
        assertEquals(1, offline.items.size)
        cache.deleteRecursively()
    }
}
