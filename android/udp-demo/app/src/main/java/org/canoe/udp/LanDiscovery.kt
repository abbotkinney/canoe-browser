package org.canoe.udp

import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean

/** Small, plaintext LAN beacon. It carries presence only, never user messages. */
object LanBeaconCodec {
    private val MAGIC = byteArrayOf(0x43, 0x4E, 0x4F, 0x44) // CNOD
    const val VERSION = 1
    const val MAX_NAME_BYTES = 32
    const val DISCOVERY_PORT = 39014

    data class Beacon(val nodeId: Long, val dataPort: Int, val name: String)

    fun encode(beacon: Beacon): ByteArray {
        val name = beacon.name.toByteArray(Charsets.UTF_8).take(MAX_NAME_BYTES).toByteArray()
        require(beacon.dataPort in 1..65535)
        return ByteBuffer.allocate(4 + 1 + 8 + 2 + 1 + name.size).order(ByteOrder.BIG_ENDIAN)
            .put(MAGIC).put(VERSION.toByte()).putLong(beacon.nodeId)
            .putShort(beacon.dataPort.toShort()).put(name.size.toByte()).put(name).array()
    }

    fun decode(bytes: ByteArray): Beacon {
        require(bytes.size >= 16) { "Beacon too short" }
        val b = ByteBuffer.wrap(bytes).order(ByteOrder.BIG_ENDIAN)
        val magic = ByteArray(4); b.get(magic)
        require(magic.contentEquals(MAGIC)) { "Not a Canoe discovery beacon" }
        require((b.get().toInt() and 0xff) == VERSION) { "Unsupported discovery version" }
        val nodeId = b.long
        val port = b.short.toInt() and 0xffff
        val nameLength = b.get().toInt() and 0xff
        require(port != 0 && nameLength <= MAX_NAME_BYTES && b.remaining() == nameLength) { "Invalid beacon fields" }
        val name = ByteArray(nameLength); b.get(name)
        return Beacon(nodeId, port, name.toString(Charsets.UTF_8))
    }
}

class LanDiscovery(
    private val dataPort: Int = UdpTransport.DEFAULT_PORT,
    private val onPeersChanged: (List<Peer>) -> Unit,
    private val report: (String) -> Unit
) {
    data class Peer(val nodeId: Long, val name: String, val address: String, val dataPort: Int, val lastSeenMs: Long)

    private val running = AtomicBoolean(false)
    private val peers = ConcurrentHashMap<Long, Peer>()
    private val nodeId = System.nanoTime() xor System.currentTimeMillis()
    @Volatile private var socket: DatagramSocket? = null
    @Volatile private var worker: Thread? = null

    fun start() {
        if (!running.compareAndSet(false, true)) return
        worker = Thread({ loop() }, "canoe-lan-discovery").apply { isDaemon = true; start() }
    }

    private fun loop() {
        try {
            DatagramSocket(null).use { s ->
                socket = s
                s.reuseAddress = true
                s.broadcast = true
                s.soTimeout = 500
                s.bind(InetSocketAddress(LanBeaconCodec.DISCOVERY_PORT))
                val beacon = LanBeaconCodec.encode(
                    LanBeaconCodec.Beacon(nodeId, dataPort, android.os.Build.MODEL ?: "Canoe node")
                )
                var nextSend = 0L
                report("LAN discovery active on UDP ${LanBeaconCodec.DISCOVERY_PORT}")
                while (running.get()) {
                    val now = android.os.SystemClock.elapsedRealtime()
                    if (now >= nextSend) {
                        val destinations = broadcastAddresses()
                        for (destination in destinations) {
                            try {
                                s.send(DatagramPacket(beacon, beacon.size, destination, LanBeaconCodec.DISCOVERY_PORT))
                            } catch (e: Exception) { report("Discovery TX: ${e.message}") }
                        }
                        nextSend = now + 3000
                    }
                    try {
                        val buffer = ByteArray(128)
                        val packet = DatagramPacket(buffer, buffer.size)
                        s.receive(packet)
                        val decoded = LanBeaconCodec.decode(packet.data.copyOfRange(packet.offset, packet.offset + packet.length))
                        if (decoded.nodeId != nodeId) {
                            peers[decoded.nodeId] = Peer(
                                decoded.nodeId, decoded.name, packet.address.hostAddress ?: continue,
                                decoded.dataPort, android.os.SystemClock.elapsedRealtime()
                            )
                            publishPeers()
                        }
                    } catch (_: java.net.SocketTimeoutException) {
                        // Periodic expiry and beacon scheduling.
                    } catch (e: IllegalArgumentException) {
                        report("Ignored invalid discovery packet: ${e.message}")
                    }
                    val cutoff = android.os.SystemClock.elapsedRealtime() - 15000
                    val changed = peers.entries.removeIf { it.value.lastSeenMs < cutoff }
                    if (changed) publishPeers()
                }
            }
        } catch (e: Exception) {
            if (running.get()) report("LAN discovery stopped: ${e.message}")
        } finally {
            socket = null
            running.set(false)
            peers.clear()
            publishPeers()
        }
    }

    private fun broadcastAddresses(): List<InetAddress> {
        val result = LinkedHashSet<InetAddress>()
        try {
            val interfaces = NetworkInterface.getNetworkInterfaces()
            while (interfaces.hasMoreElements()) {
                val network = interfaces.nextElement()
                if (!network.isUp || network.isLoopback) continue
                for (address in network.interfaceAddresses) {
                    val ip = address.address
                    val broadcast = address.broadcast
                    if (ip is Inet4Address && broadcast != null) result.add(broadcast)
                }
            }
        } catch (e: Exception) { report("Could not enumerate LAN broadcasts: ${e.message}") }
        if (result.isEmpty()) result.add(InetAddress.getByName("255.255.255.255"))
        return result.toList()
    }

    private fun publishPeers() {
        onPeersChanged(peers.values.sortedBy { it.name.lowercase() })
    }

    fun stop() {
        running.set(false)
        socket?.close()
        worker?.interrupt()
        report("LAN discovery stop requested")
    }
}
