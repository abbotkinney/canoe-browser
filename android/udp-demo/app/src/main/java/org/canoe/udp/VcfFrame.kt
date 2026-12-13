package org.canoe.udp

import java.nio.ByteBuffer
import java.nio.ByteOrder

/** Experimental UDP benchmark frames. The VCF header is 13 bytes.
 * 0x7D/0x7E are test-only DATA/ACK kinds; 0x75 is an experimental
 * receiver-readiness beacon kind. These are not registered VCF kinds.
 */
object VcfFrame {
    const val HEADER_BYTES = 13
    const val DATA_KIND = 0x7D
    const val ACK_KIND = 0x7E
    const val SUBJECT_HASH = 0x43414E4F4542454EL
    private val DATA_MAGIC = byteArrayOf(0x43, 0x42, 0x54, 0x31)
    private val ACK_MAGIC = byteArrayOf(0x41, 0x43, 0x4B, 0x31)

    data class Decoded(val source: Int, val destination: Int, val subjectHash: Long, val kind: Int, val payload: ByteArray)

    fun encode(source: Int, destination: Int, kind: Int, payload: ByteArray): ByteArray {
        require(source in 0..255 && destination in 0..255 && kind in 0..255)
        val out = ByteBuffer.allocate(HEADER_BYTES + payload.size).order(ByteOrder.LITTLE_ENDIAN)
        out.put(source.toByte()).put(destination.toByte()).put(0).put(0)
        out.putLong(SUBJECT_HASH).put(kind.toByte()).put(payload)
        return out.array()
    }

    fun decode(bytes: ByteArray): Decoded {
        require(bytes.size >= HEADER_BYTES) { "VCF frame shorter than 13-byte header" }
        val b = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
        val src = b.get().toInt() and 0xff
        val dst = b.get().toInt() and 0xff
        b.get(); b.get()
        val subject = b.long
        val kind = b.get().toInt() and 0xff
        require(subject == SUBJECT_HASH) { "Unexpected benchmark subject" }
        return Decoded(src, dst, subject, kind, bytes.copyOfRange(HEADER_BYTES, bytes.size))
    }

    fun dataPayload(sequence: Long, sentNanos: Long, body: ByteArray): ByteArray {
        val b = ByteBuffer.allocate(16 + body.size).order(ByteOrder.BIG_ENDIAN)
        b.put(DATA_MAGIC).putInt(sequence.toInt()).putLong(sentNanos).put(body)
        return b.array()
    }

    fun parseData(payload: ByteArray): Pair<Long, Long> {
        require(payload.size >= 16 && payload.copyOfRange(0, 4).contentEquals(DATA_MAGIC))
        val b = ByteBuffer.wrap(payload).order(ByteOrder.BIG_ENDIAN); b.position(4)
        return (b.int.toLong() and 0xffffffffL) to b.long
    }

    fun ackPayload(sequence: Long, receiverNanos: Long): ByteArray {
        val b = ByteBuffer.allocate(16).order(ByteOrder.BIG_ENDIAN)
        b.put(ACK_MAGIC).putInt(sequence.toInt()).putLong(receiverNanos)
        return b.array()
    }

    fun parseAck(payload: ByteArray): Pair<Long, Long> {
        require(payload.size == 16 && payload.copyOfRange(0, 4).contentEquals(ACK_MAGIC))
        val b = ByteBuffer.wrap(payload).order(ByteOrder.BIG_ENDIAN); b.position(4)
        return (b.int.toLong() and 0xffffffffL) to b.long
    }
}
