package org.canoe.udp

import android.os.SystemClock
import java.io.File
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/** Activity-owned plaintext UDP transport for the first shared-LAN proof. */
class UdpTransport(private val outputDir: File, private val report: (String) -> Unit, private val onTelemetry: (String, Int, Double) -> Unit = { _, _, _ -> }) {
    companion object { const val DEFAULT_PORT = 39013; private const val MAX_DATAGRAM = 1200 }
    private val executor = Executors.newCachedThreadPool()
    private val running = AtomicBoolean(false)
    @Volatile private var listener: DatagramSocket? = null
    private val csvLock = Any()
    private val csv = File(outputDir, "canoe-udp-events.csv")

    init { if (!csv.exists()) csv.writeText("event,seq,timestamp_ms,frame_bytes,payload_bytes,hop\n") }

    fun startListener(port: Int = DEFAULT_PORT) {
        if (running.getAndSet(true)) return
        executor.execute {
            try {
                DatagramSocket(null).use { socket ->
                    listener = socket
                    socket.reuseAddress = true
                    socket.bind(InetSocketAddress(port))
                    socket.soTimeout = 1000
                    report("LISTENING UDP 0.0.0.0:$port")
                    val buffer = ByteArray(MAX_DATAGRAM)
                    while (running.get()) {
                        try {
                            val packet = DatagramPacket(buffer, buffer.size)
                            socket.receive(packet)
                            val frame = packet.data.copyOfRange(packet.offset, packet.offset + packet.length)
                            val decoded = VcfFrame.decode(frame)
                            if (decoded.kind != VcfFrame.DATA_KIND || decoded.source != 1 || decoded.destination != 2) {
                                report("IGNORED unsupported frame from ${packet.address.hostAddress}")
                                continue
                            }
                            val (seq, _) = VcfFrame.parseData(decoded.payload)
                            appendCsv("RX", seq, frame.size, decoded.payload.size - 16)
                            onTelemetry("RX", frame.size, 0.0)
                            val ack = VcfFrame.encode(2, 1, VcfFrame.ACK_KIND, VcfFrame.ackPayload(seq, SystemClock.elapsedRealtimeNanos()))
                            socket.send(DatagramPacket(ack, ack.size, packet.address, packet.port))
                            report("RX seq=$seq from ${packet.address.hostAddress}; ACK sent")
                        } catch (_: java.net.SocketTimeoutException) {
                            // Re-check stop flag.
                        } catch (e: Exception) { report("RX error: ${e.message}") }
                    }
                }
            } catch (e: Exception) { report("Listener stopped: ${e.message}") }
            finally { listener = null; running.set(false) }
        }
    }

    fun sendBurst(host: String, port: Int = DEFAULT_PORT, count: Int = 100, intervalMs: Long = 1000) {
        require(count > 0 && intervalMs >= 0)
        executor.execute {
            try {
                val address = InetAddress.getByName(host)
                DatagramSocket().use { socket ->
                    socket.soTimeout = 150
                    val pending = (1L..count.toLong()).toSet()
                    val acked = HashSet<Long>()
                    val sentAt = HashMap<Long, Long>()
                    val body = "Canoe plaintext VCF UDP test".toByteArray(Charsets.UTF_8)
                    for (seq in pending) {
                        val now = SystemClock.elapsedRealtimeNanos()
                        val payload = VcfFrame.dataPayload(seq, now, body)
                        val frame = VcfFrame.encode(1, 2, VcfFrame.DATA_KIND, payload)
                        sentAt[seq] = now
                        appendCsv("TX", seq, frame.size, body.size)
                        socket.send(DatagramPacket(frame, frame.size, address, port))
                        onTelemetry("TX", frame.size, 0.0)
                        report("TX seq=$seq to $host:$port")
                        val deadline = SystemClock.elapsedRealtime() + intervalMs
                        while (SystemClock.elapsedRealtime() < deadline) {
                            try {
                                val buffer = ByteArray(MAX_DATAGRAM)
                                val packet = DatagramPacket(buffer, buffer.size)
                                socket.receive(packet)
                                val decoded = VcfFrame.decode(packet.data.copyOfRange(packet.offset, packet.offset + packet.length))
                                if (decoded.kind == VcfFrame.ACK_KIND && decoded.source == 2 && decoded.destination == 1) {
                                    val (ackSeq, _) = VcfFrame.parseAck(decoded.payload)
                                    if (ackSeq in pending && acked.add(ackSeq)) {
                                        val rtt = (SystemClock.elapsedRealtimeNanos() - (sentAt[ackSeq] ?: now)) / 1_000_000.0
                                        appendCsv("ACK", ackSeq, frame.size, body.size)
                                        onTelemetry("ACK", frame.size, rtt)
                                        report("ACK seq=$ackSeq RTT=${"%.2f".format(rtt)} ms")
                                    }
                                }
                            } catch (_: java.net.SocketTimeoutException) { /* Continue until interval ends. */ }
                        }
                    }
                    val finalDeadline = SystemClock.elapsedRealtime() + 1500
                    while (acked.size < count && SystemClock.elapsedRealtime() < finalDeadline) {
                        try {
                            val buffer = ByteArray(MAX_DATAGRAM)
                            val packet = DatagramPacket(buffer, buffer.size)
                            socket.receive(packet)
                            val decoded = VcfFrame.decode(packet.data.copyOfRange(packet.offset, packet.offset + packet.length))
                            if (decoded.kind == VcfFrame.ACK_KIND) {
                                val (seq, _) = VcfFrame.parseAck(decoded.payload)
                                if (seq in pending && acked.add(seq)) { appendCsv("ACK", seq, 0, 0); onTelemetry("ACK", 0, 0.0) }
                            }
                        } catch (_: java.net.SocketTimeoutException) { break }
                    }
                    report("RESULT sent=$count acked=${acked.size} missing=${count - acked.size}")
                }
            } catch (e: Exception) { report("TX error: ${e.message}") }
        }
    }

    fun stop() { running.set(false); listener?.close(); report("Listener stop requested") }
    fun close() { stop(); executor.shutdownNow() }

    private fun appendCsv(event: String, seq: Long, frameBytes: Int, payloadBytes: Int) {
        synchronized(csvLock) {
            csv.appendText("$event,$seq,${SystemClock.elapsedRealtime()},$frameBytes,$payloadBytes,0\n")
        }
    }
}
