package org.canoe.udp

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class VcfFrameTest {
    @Test fun encodesAndDecodesThe13ByteHeader() {
        val frame = VcfFrame.encode(1, 2, VcfFrame.DATA_KIND, byteArrayOf(1, 2, 3))
        assertEquals(16, frame.size)
        val decoded = VcfFrame.decode(frame)
        assertEquals(1, decoded.source)
        assertEquals(2, decoded.destination)
        assertEquals(VcfFrame.DATA_KIND, decoded.kind)
        assertTrue(decoded.payload.contentEquals(byteArrayOf(1, 2, 3)))
    }

    @Test fun roundTripsBenchmarkDataAndAckPrefixes() {
        val data = VcfFrame.dataPayload(42, 987654321L, "hi".toByteArray())
        assertEquals(42L, VcfFrame.parseData(data).first)
        assertEquals(987654321L, VcfFrame.parseData(data).second)
        val ack = VcfFrame.ackPayload(42, 123456789L)
        assertEquals(42L, VcfFrame.parseAck(ack).first)
        assertEquals(123456789L, VcfFrame.parseAck(ack).second)
    }

    @Test fun rejectsShortFramesAndWrongSubject() {
        try {
            VcfFrame.decode(ByteArray(12))
            throw AssertionError("short frame should fail")
        } catch (_: IllegalArgumentException) { }
        val frame = VcfFrame.encode(1, 2, VcfFrame.DATA_KIND, byteArrayOf())
        frame[4] = 0
        try {
            VcfFrame.decode(frame)
            throw AssertionError("wrong subject should fail")
        } catch (_: IllegalArgumentException) { }
    }
}
