package org.canoe.udp

import android.util.Base64
import java.io.ByteArrayOutputStream
import java.io.DataOutputStream
import java.io.File
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.security.MessageDigest
import java.util.UUID

/**
 * Stop-and-wait plaintext MHTML transfer over VCF-framed UDP.
 * The receiver must be open in the browser screen on UDP 39015.
 */
object OfflinePageTransfer {
    const val PORT = 39015
    const val MAX_ARCHIVE_BYTES = 20 * 1024 * 1024
    private const val CHUNK_BYTES = 1000
    private const val MAX_RETRIES = 5
    internal const val TIMEOUT_MS = 1200
    internal const val RECEIVER_IDLE_TIMEOUT_MS = 15_000
    internal const val FINAL_ACK_GRACE_MS = 3_000
    private const val OFFER = 0x71
    private const val CHUNK = 0x72
    private const val FINISH = 0x73
    private const val ACK = 0x74
    private const val PREFIX_BYTES = 20
    private const val MAX_PACKET = 1200

    internal enum class ChunkDisposition { ACCEPT, DUPLICATE, OUT_OF_ORDER }

    internal fun classifyChunk(sequence: Int, nextChunk: Int): ChunkDisposition = when {
        sequence == nextChunk -> ChunkDisposition.ACCEPT
        sequence < nextChunk -> ChunkDisposition.DUPLICATE
        else -> ChunkDisposition.OUT_OF_ORDER
    }

    data class Page(val title: String, val url: String, val archive: File)

    private fun prefix(id: UUID, sequence: Int, body: ByteArray = byteArrayOf()): ByteArray {
        val out = ByteArrayOutputStream()
        DataOutputStream(out).use {
            it.writeLong(id.mostSignificantBits)
            it.writeLong(id.leastSignificantBits)
            it.writeInt(sequence)
            it.write(body)
        }
        return out.toByteArray()
    }

    private data class Message(val id: UUID, val sequence: Int, val body: ByteArray)

    private fun parse(payload: ByteArray): Message {
        require(payload.size >= PREFIX_BYTES) { "Short page-transfer payload" }
        val input = java.io.DataInputStream(payload.inputStream())
        val id = UUID(input.readLong(), input.readLong())
        val sequence = input.readInt()
        val body = ByteArray(payload.size - PREFIX_BYTES)
        input.readFully(body)
        return Message(id, sequence, body)
    }

    private fun frame(kind: Int, payload: ByteArray, source: Int = 1, destination: Int = 2) =
        VcfFrame.encode(source, destination, kind, payload)

    private fun sendAck(socket: DatagramSocket, address: InetAddress, port: Int, id: UUID, sequence: Int) {
        val bytes = frame(ACK, prefix(id, sequence), 2, 1)
        socket.send(DatagramPacket(bytes, bytes.size, address, port))
    }

    fun send(host: String, port: Int = PORT, page: Page, progress: (String) -> Unit) {
        require(page.archive.isFile && page.archive.length() in 1..MAX_ARCHIVE_BYTES.toLong()) {
            "Archive must be between 1 byte and 20 MiB"
        }
        val address = InetAddress.getByName(host)
        val id = UUID.randomUUID()
        val archiveBytes = page.archive.readBytes()
        val digest = MessageDigest.getInstance("SHA-256").digest(archiveBytes)
        val title = page.title.toByteArray(Charsets.UTF_8)
        val url = page.url.toByteArray(Charsets.UTF_8)
        require(title.size <= 4096 && url.size <= 4096 && title.size + url.size <= 900) { "Page metadata is too long for a single UDP offer" }
        val offerBody = ByteArrayOutputStream().also { stream ->
            DataOutputStream(stream).use {
                it.writeLong(archiveBytes.size.toLong())
                it.writeInt(CHUNK_BYTES)
                it.writeShort(title.size)
                it.writeShort(url.size)
                it.write(digest)
                it.write(title)
                it.write(url)
            }
        }.toByteArray()
        DatagramSocket().use { socket ->
            socket.soTimeout = TIMEOUT_MS
            socket.sendAndAwait(address, port, frame(OFFER, prefix(id, -1, offerBody)), id, -1)
            val total = (archiveBytes.size + CHUNK_BYTES - 1) / CHUNK_BYTES
            for (seq in 0 until total) {
                val start = seq * CHUNK_BYTES
                val end = minOf(start + CHUNK_BYTES, archiveBytes.size)
                socket.sendAndAwait(address, port, frame(CHUNK, prefix(id, seq, archiveBytes.copyOfRange(start, end))), id, seq)
                progress("Sending page: ${end * 100 / archiveBytes.size}%")
            }
            socket.sendAndAwait(address, port, frame(FINISH, prefix(id, total)), id, total)
        }
        progress("Page transfer complete.")
    }

    private fun DatagramSocket.sendAndAwait(
        address: InetAddress, port: Int, bytes: ByteArray, id: UUID, expectedSequence: Int
    ) {
        repeat(MAX_RETRIES) { attempt ->
            send(DatagramPacket(bytes, bytes.size, address, port))
            val deadline = System.currentTimeMillis() + TIMEOUT_MS
            while (System.currentTimeMillis() < deadline) {
                try {
                    val buffer = ByteArray(MAX_PACKET)
                    val packet = DatagramPacket(buffer, buffer.size)
                    receive(packet)
                    val decoded = VcfFrame.decode(packet.data.copyOfRange(packet.offset, packet.offset + packet.length))
                    if (decoded.kind != ACK || decoded.source != 2 || decoded.destination != 1) continue
                    val ack = parse(decoded.payload)
                    if (ack.id == id && ack.sequence == expectedSequence) return
                } catch (_: java.net.SocketTimeoutException) {
                    break
                }
            }
            if (attempt == MAX_RETRIES - 1) throw java.io.IOException("Peer did not acknowledge transfer packet $expectedSequence")
        }
    }

    private fun acknowledgeDuplicateFinish(
        socket: DatagramSocket, address: InetAddress, port: Int, id: UUID, finalSequence: Int
    ) {
        val deadline = System.currentTimeMillis() + FINAL_ACK_GRACE_MS
        while (!socket.isClosed) {
            val remaining = deadline - System.currentTimeMillis()
            if (remaining <= 0) return
            socket.soTimeout = remaining.coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
            try {
                val buffer = ByteArray(MAX_PACKET)
                val packet = DatagramPacket(buffer, buffer.size)
                socket.receive(packet)
                if (packet.address != address || packet.port != port) continue
                val decoded = try {
                    VcfFrame.decode(packet.data.copyOfRange(packet.offset, packet.offset + packet.length))
                } catch (_: Exception) { continue }
                if (decoded.kind != FINISH || decoded.source != 1 || decoded.destination != 2) continue
                val message = try { parse(decoded.payload) } catch (_: Exception) { continue }
                if (message.id == id && message.sequence == finalSequence) {
                    sendAck(socket, address, port, id, finalSequence)
                }
            } catch (_: java.net.SocketTimeoutException) {
                return
            }
        }
    }

    /** Waits for one complete incoming page. Call on a worker thread, not the UI thread. */
    fun receiveOne(outputDir: File, progress: (String) -> Unit): Page {
        outputDir.mkdirs()
        DatagramSocket(null).use { socket ->
            socket.reuseAddress = true
            socket.bind(InetSocketAddress(PORT))
            socket.soTimeout = 120_000
            var transferId: UUID? = null
            var sender: InetAddress? = null
            var senderPort = 0
            var expectedBytes = 0L
            var expectedHash = ByteArray(0)
            var title = ""
            var url = ""
            var expectedChunks = 0
            var nextChunk = 0
            var receivedBytes = 0L
            var temp: File? = null
            var output: java.io.FileOutputStream? = null
            try {
                progress("Waiting for a Canoe page on UDP $PORT…")
                while (true) {
                    val buffer = ByteArray(MAX_PACKET)
                    val packet = DatagramPacket(buffer, buffer.size)
                    socket.receive(packet)
                    val decoded = try {
                        VcfFrame.decode(packet.data.copyOfRange(packet.offset, packet.offset + packet.length))
                    } catch (_: Exception) { continue }
                    if (decoded.destination != 2 || decoded.source != 1) continue
                    val msg = try { parse(decoded.payload) } catch (_: Exception) { continue }
                    when (decoded.kind) {
                        OFFER -> {
                            if (msg.sequence != -1) continue
                            if (transferId != null) {
                                if (msg.id == transferId && packet.address == sender && packet.port == senderPort) {
                                    sendAck(socket, sender!!, senderPort, msg.id, -1)
                                }
                                continue
                            }
                            try {
                                val input = java.io.DataInputStream(msg.body.inputStream())
                                expectedBytes = input.readLong()
                                val chunkSize = input.readInt()
                                val titleLength = input.readUnsignedShort()
                                val urlLength = input.readUnsignedShort()
                                expectedHash = ByteArray(32).also { input.readFully(it) }
                                require(expectedBytes in 1..MAX_ARCHIVE_BYTES.toLong())
                                require(chunkSize == CHUNK_BYTES && titleLength <= 4096 && urlLength <= 4096 && titleLength + urlLength <= 900)
                                require(msg.body.size == 8 + 4 + 2 + 2 + 32 + titleLength + urlLength)
                                title = ByteArray(titleLength).also { input.readFully(it) }.toString(Charsets.UTF_8)
                                url = ByteArray(urlLength).also { input.readFully(it) }.toString(Charsets.UTF_8)
                                require(url.startsWith("http://") || url.startsWith("https://"))
                                expectedChunks = ((expectedBytes + CHUNK_BYTES - 1) / CHUNK_BYTES).toInt()
                                transferId = msg.id
                                sender = packet.address
                                senderPort = packet.port
                                socket.soTimeout = RECEIVER_IDLE_TIMEOUT_MS
                                temp = File(outputDir, ".${msg.id}.part")
                                output = temp!!.outputStream()
                                sendAck(socket, sender!!, senderPort, msg.id, -1)
                                progress("Receiving: $title")
                            } catch (e: Exception) {
                                progress("Rejected page offer: ${e.message}")
                                throw e
                            }
                        }
                        CHUNK -> {
                            if (msg.id != transferId || packet.address != sender || packet.port != senderPort) continue
                            when (classifyChunk(msg.sequence, nextChunk)) {
                                ChunkDisposition.ACCEPT -> {
                                    if (msg.body.isEmpty() || msg.body.size > CHUNK_BYTES ||
                                        receivedBytes + msg.body.size > expectedBytes) continue
                                    output!!.write(msg.body)
                                    receivedBytes += msg.body.size
                                    nextChunk++
                                    sendAck(socket, sender!!, senderPort, msg.id, msg.sequence)
                                }
                                ChunkDisposition.DUPLICATE -> sendAck(socket, sender!!, senderPort, msg.id, msg.sequence)
                                ChunkDisposition.OUT_OF_ORDER -> Unit // Sender retries the missing sequence.
                            }
                            progress("Receiving page: ${receivedBytes * 100 / expectedBytes}%")
                        }
                        FINISH -> {
                            if (msg.id != transferId || msg.sequence != expectedChunks ||
                                nextChunk != expectedChunks || receivedBytes != expectedBytes) continue
                            output!!.flush()
                            output!!.fd.sync()
                            output!!.close()
                            output = null
                            val part = temp!!
                            val actualHash = MessageDigest.getInstance("SHA-256").digest(part.readBytes())
                            require(MessageDigest.isEqual(expectedHash, actualHash)) { "Archive integrity check failed" }
                            val localId = UUID.randomUUID().toString()
                            val archive = File(outputDir, "$localId.mht")
                            require(part.renameTo(archive)) { "Could not finalize received archive" }
                            val encodedTitle = Base64.encodeToString(title.toByteArray(Charsets.UTF_8), Base64.NO_WRAP)
                            val encodedUrl = Base64.encodeToString(url.toByteArray(Charsets.UTF_8), Base64.NO_WRAP)
                            File(outputDir, "$localId.meta").writeText("$encodedTitle\n$encodedUrl\n")
                            // Keep the socket alive briefly after commit. If the final ACK is lost,
                            // acknowledge a retransmitted FINISH so sender and receiver converge.
                            sendAck(socket, sender!!, senderPort, msg.id, expectedChunks)
                            acknowledgeDuplicateFinish(socket, sender!!, senderPort, msg.id, expectedChunks)
                            progress("Received and verified: $title")
                            return Page(title, url, archive)
                        }
                    }
                }
            } finally {
                try { output?.close() } catch (_: Exception) { }
                if (temp?.exists() == true) temp?.delete()
            }
        }
    }
}
