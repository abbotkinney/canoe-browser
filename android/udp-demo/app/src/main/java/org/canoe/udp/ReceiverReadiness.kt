package org.canoe.udp

import android.content.Context
import android.content.Intent
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface
import java.net.SocketException
import java.net.InetSocketAddress
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

/**
 * Plaintext VCF-framed receiver-readiness beacons. This is separate from CNOD
 * presence discovery and does not alter the existing page-transfer handshake.
 */
object ReceiverReadiness {
    const val ACTION_UPDATED = "org.canoe.udp.RECEIVER_READINESS_UPDATED"
    private const val PORT = 39016
    private const val KIND_READY = 0x75
    private const val MAGIC_VERSION = 1
    private const val HEARTBEAT_MS = 2000L
    private const val EXPIRY_MS = 8000L
    private val running = AtomicBoolean(false)
    @Volatile private var ready = false
    @Volatile private var nodeId: Long = 0L
    @Volatile private var nodeName: String = "Canoe"
    @Volatile private var appContext: Context? = null
    @Volatile private var socket: DatagramSocket? = null
    private data class Seen(val name: String, val ready: Boolean, val seenAt: Long)
    private val peers = ConcurrentHashMap<String, Seen>()

    fun start(context: Context, localNodeId: Long, name: String) {
        appContext = context.applicationContext
        nodeId = localNodeId
        nodeName = name.take(32)
        if (!running.compareAndSet(false, true)) return
        thread(name = "canoe-receiver-presence", isDaemon = true) {
            try {
                DatagramSocket(null).use { s ->
                    socket = s
                    s.reuseAddress = true
                    s.broadcast = true
                    s.bind(InetSocketAddress(PORT))
                    s.soTimeout = 400
                    var lastSent = 0L
                    while (running.get()) {
                        val now = System.currentTimeMillis()
                        if (now - lastSent >= HEARTBEAT_MS) {
                            val payload = encodePayload(nodeId, ready, nodeName)
                            val bytes = VcfFrame.encode(1, 255, KIND_READY, payload)
                            broadcastAddresses().forEach { address ->
                                try { s.send(DatagramPacket(bytes, bytes.size, address, PORT)) }
                                catch (_: Exception) { }
                            }
                            lastSent = now
                        }
                        try {
                            val buf = ByteArray(256)
                            val packet = DatagramPacket(buf, buf.size)
                            s.receive(packet)
                            val decoded = try {
                                VcfFrame.decode(packet.data.copyOfRange(packet.offset, packet.offset + packet.length))
                            } catch (_: Exception) { continue }
                            if (decoded.kind != KIND_READY) continue
                            val record = try { decodePayload(decoded.payload) } catch (_: Exception) { continue }
                            if (record.first == nodeId) continue
                            val address = packet.address.hostAddress ?: continue
                            val previous = peers.put(address, Seen(record.third, record.second, now))
                            if (previous == null || previous.ready != record.second || previous.name != record.third) {
                                notifyChanged()
                            }
                            publish(now)
                        } catch (_: java.net.SocketTimeoutException) {
                            publish(now)
                        } catch (_: Exception) {
                            if (running.get()) { /* transient LAN receive failure; retry */ }
                        }
                    }
                }
            } catch (_: Exception) {
                // The normal peer-discovery and transfer paths remain usable if
                // this optional readiness socket cannot bind on a restricted LAN.
            } finally {
                socket = null
                running.set(false)
                peers.clear()
            }
        }
    }

    fun isRunning(): Boolean = running.get()
    fun setReady(value: Boolean): Boolean {
        if (!running.get()) return false
        ready = value
        return true
    }
    fun isReady(address: String): Boolean {
        val seen = peers[address] ?: return false
        return seen.ready && System.currentTimeMillis() - seen.seenAt <= EXPIRY_MS
    }

    fun stop() {
        ready = false
        running.set(false)
        socket?.close()
        socket = null
        peers.clear()
        appContext = null
    }

    private fun publish(now: Long) {
        val removed = peers.entries.removeIf { now - it.value.seenAt > EXPIRY_MS }
        if (removed) notifyChanged()
    }
    private fun notifyChanged() {
        appContext?.sendBroadcast(Intent(ACTION_UPDATED).setPackage(appContext?.packageName))
    }

    private fun encodePayload(id: Long, isReady: Boolean, name: String): ByteArray {
        val nameBytes = name.toByteArray(Charsets.UTF_8).let { if (it.size <= 32) it else it.copyOf(32) }
        return ByteBuffer.allocate(11 + nameBytes.size).order(ByteOrder.BIG_ENDIAN)
            .put(MAGIC_VERSION.toByte()).putLong(id).put((if (isReady) 1 else 0).toByte())
            .putShort(nameBytes.size.toShort()).put(nameBytes).array()
    }
    private fun decodePayload(payload: ByteArray): Triple<Long, Boolean, String> {
        require(payload.size >= 11)
        val b = ByteBuffer.wrap(payload).order(ByteOrder.BIG_ENDIAN)
        require((b.get().toInt() and 0xff) == MAGIC_VERSION)
        val id = b.long
        val isReady = b.get().toInt() != 0
        val length = b.short.toInt() and 0xffff
        require(length <= 32 && payload.size == 11 + length)
        val name = ByteArray(length).also { b.get(it) }.toString(Charsets.UTF_8)
        return Triple(id, isReady, name)
    }
    private fun broadcastAddresses(): List<InetAddress> {
        val found = mutableListOf<InetAddress>()
        try {
            NetworkInterface.getNetworkInterfaces()?.toList()?.forEach { network ->
                if (network.isUp && !network.isLoopback) network.interfaceAddresses.forEach { iface ->
                    val address = iface.broadcast
                    if (address is Inet4Address) found.add(address)
                }
            }
        } catch (_: SocketException) { }
        if (found.isEmpty()) found.add(InetAddress.getByName("255.255.255.255"))
        return found.distinct()
    }
}
