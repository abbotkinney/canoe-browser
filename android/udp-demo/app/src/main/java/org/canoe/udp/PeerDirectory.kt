package org.canoe.udp

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import kotlin.random.Random

/** Plain local peer directory. Stable node identity and sightings survive app restarts. */
object PeerDirectory {
    private const val PREFS = "canoe_peer_directory"
    private const val NODE_ID = "node_id"
    private const val PEERS = "peers"
    private const val MAX_AGE_MS = 7L * 24 * 60 * 60 * 1000

    data class Entry(
        val nodeId: Long,
        val name: String,
        val address: String,
        val dataPort: Int,
        val lastSeenMs: Long
    )

    fun stableNodeId(context: Context): Long {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val existing = prefs.getLong(NODE_ID, 0L)
        if (existing != 0L) return existing
        var created = Random.nextLong()
        if (created == 0L) created = 1L
        prefs.edit().putLong(NODE_ID, created).apply()
        return created
    }

    @Synchronized
    fun upsert(context: Context, peer: LanDiscovery.Peer) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val entries = load(context).associateBy { it.nodeId }.toMutableMap()
        entries[peer.nodeId] = Entry(
            peer.nodeId, peer.name, peer.address, peer.dataPort, System.currentTimeMillis()
        )
        val cutoff = System.currentTimeMillis() - MAX_AGE_MS
        val json = JSONArray()
        entries.values.filter { it.lastSeenMs >= cutoff }.sortedBy { it.name.lowercase() }.forEach {
            json.put(JSONObject().put("id", it.nodeId).put("name", it.name)
                .put("address", it.address).put("port", it.dataPort).put("seen", it.lastSeenMs))
        }
        prefs.edit().putString(PEERS, json.toString()).apply()
    }

    @Synchronized
    fun load(context: Context): List<Entry> {
        val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(PEERS, "[]") ?: "[]"
        return try {
            val json = JSONArray(raw)
            val cutoff = System.currentTimeMillis() - MAX_AGE_MS
            buildList {
                for (i in 0 until json.length()) {
                    val item = json.getJSONObject(i)
                    val seen = item.optLong("seen")
                    if (seen >= cutoff) add(Entry(
                        item.getLong("id"), item.optString("name"), item.optString("address"),
                        item.optInt("port"), seen
                    ))
                }
            }.sortedBy { it.name.lowercase() }
        } catch (_: Exception) { emptyList() }
    }
}
