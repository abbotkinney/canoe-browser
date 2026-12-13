package org.canoe.udp

import android.os.Build
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface
import java.net.SocketException
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread
import kotlin.random.Random

object LanBeaconCodec {
    data class Beacon(val nodeId: Long, val dataPort: Int, val name: String)
    private val MAGIC = byteArrayOf(0x43, 0x4e, 0x4f, 0x44) // CNOD
    private const val VERSION = 1
    private const val MAX_NAME_BYTES = 32
    private const val HEADER_BYTES = 16

    fun encode(beacon: Beacon): ByteArray {
        require(beacon.dataPort in 1..65535)
        val name = beacon.name.toByteArray(Charsets.UTF_8).let {
            if (it.size <= MAX_NAME_BYTES) it else it.copyOf(MAX_NAME_BYTES)
        }
        return ByteBuffer.allocate(HEADER_BYTES + name.size).order(ByteOrder.BIG_ENDIAN)
            .put(MAGIC).put(VERSION.toByte()).putLong(beacon.nodeId)
            .putShort(beacon.dataPort.toShort()).put(name.size.toByte()).put(name).array()
    }

    fun decode(bytes: ByteArray): Beacon {
        require(bytes.size >= HEADER_BYTES) { "Beacon too short" }
        val b = ByteBuffer.wrap(bytes).order(ByteOrder.BIG_ENDIAN)
        val magic = ByteArray(4); b.get(magic)
        require(magic.contentEquals(MAGIC)) { "Invalid beacon magic" }
        require((b.get().toInt() and 0xff) == VERSION) { "Unsupported beacon version" }
        val nodeId = b.long
        val port = b.short.toInt() and 0xffff
        val length = b.get().toInt() and 0xff
        require(port in 1..65535 && length <= MAX_NAME_BYTES && bytes.size == HEADER_BYTES + length) {
            "Invalid beacon fields"
        }
        val nameBytes = ByteArray(length); b.get(nameBytes)
        return Beacon(nodeId, port, nameBytes.toString(Charsets.UTF_8))
    }
}

class LanDiscovery(
    private val dataPort: Int = UdpTransport.DEFAULT_PORT,
    private val nodeId: Long = Random.nextLong(),
    private val onPeersChanged: (List<Peer>) -> Unit,
    private val report: (String) -> Unit
) {
    data class Peer(val nodeId: Long, val name: String, val address: String, val dataPort: Int, val lastSeenMs: Long)
    private data class Seen(val peer: Peer, val seenAt: Long)

    companion object {
        private const val BEACON_PORT = 39014
        private const val INTERVAL_MS = 3000L
        private const val EXPIRY_MS = 15000L
    }

    private val running = AtomicBoolean(false)
    private val peers = ConcurrentHashMap<Long, Seen>()
    @Volatile private var socket: DatagramSocket? = null

    fun start() {
        if (!running.compareAndSet(false, true)) return
        thread(name = "canoe-lan-discovery", isDaemon = true) {
            try {
                DatagramSocket(null).use { s ->
                    socket = s
                    s.reuseAddress = true
                    s.broadcast = true
                    s.bind(java.net.InetSocketAddress(BEACON_PORT))
                    s.soTimeout = 500
                    var lastBeacon = 0L
                    val name = (Build.MODEL ?: "Canoe node").take(32)
                    while (running.get()) {
                        val now = System.currentTimeMillis()
                        if (now - lastBeacon >= INTERVAL_MS) {
                            val data = LanBeaconCodec.encode(LanBeaconCodec.Beacon(nodeId, dataPort, name))
                            val packet = DatagramPacket(data, data.size)
                            broadcastAddresses().forEach { address ->
                                try {
                                    packet.address = address
                                    packet.port = BEACON_PORT
                                    s.send(packet)
                                } catch (e: Exception) { report("Beacon send: ${e.message}") }
                            }
                            lastBeacon = now
                        }
                        try {
                            val buffer = ByteArray(128)
                            val packet = DatagramPacket(buffer, buffer.size)
                            s.receive(packet)
                            val beacon = LanBeaconCodec.decode(packet.data.copyOfRange(packet.offset, packet.offset + packet.length))
                            if (beacon.nodeId != nodeId) {
                                val peer = Peer(beacon.nodeId, beacon.name, packet.address.hostAddress ?: "", beacon.dataPort, now)
                                peers[peer.nodeId] = Seen(peer, now)
                                publish(now, force = true)
                            }
                        } catch (_: java.net.SocketTimeoutException) {
                            publish(now)
                        } catch (e: IllegalArgumentException) {
                            report("Ignored invalid presence beacon: ${e.message}")
                        } catch (e: Exception) {
                            if (running.get()) report("Discovery receive: ${e.message}")
                        }
                    }
                }
            } catch (e: Exception) {
                if (running.get()) report("Discovery stopped: ${e.message}")
            } finally {
                socket = null
                running.set(false)
            }
        }
    }

    private fun publish(now: Long, force: Boolean = false) {
        val changed = peers.entries.removeIf { now - it.value.seenAt > EXPIRY_MS }
        val snapshot = peers.values.map { it.peer }.sortedBy { it.name.lowercase() }
        if (changed || force) onPeersChanged(snapshot)
    }

    fun stop() {
        running.set(false)
        socket?.close()
        socket = null
        peers.clear()
        onPeersChanged(emptyList())
    }

    private fun broadcastAddresses(): List<InetAddress> {
        val found = mutableListOf<InetAddress>()
        try {
            NetworkInterface.getNetworkInterfaces()?.toList()?.forEach { network ->
                if (network.isUp && !network.isLoopback) {
                    network.interfaceAddresses.forEach { iface ->
                        val address = iface.broadcast
                        if (address is Inet4Address) found.add(address)
                    }
                }
            }
        } catch (_: SocketException) { }
        if (found.isEmpty()) found.add(InetAddress.getByName("255.255.255.255"))
        return found.distinct()
    }
}
