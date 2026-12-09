package org.canoe.udp

import org.junit.Assert.assertEquals
import org.junit.Test

class OfflinePageTransferReliabilityTest {
    @Test fun acceptsOnlyTheNextExpectedChunk() {
        assertEquals(
            OfflinePageTransfer.ChunkDisposition.ACCEPT,
            OfflinePageTransfer.classifyChunk(sequence = 4, nextChunk = 4)
        )
        assertEquals(
            OfflinePageTransfer.ChunkDisposition.DUPLICATE,
            OfflinePageTransfer.classifyChunk(sequence = 3, nextChunk = 4)
        )
        assertEquals(
            OfflinePageTransfer.ChunkDisposition.OUT_OF_ORDER,
            OfflinePageTransfer.classifyChunk(sequence = 5, nextChunk = 4)
        )
    }

    @Test fun keepsReliabilityChangesWithinTheExistingTransferProfile() {
        assertEquals(39015, OfflinePageTransfer.PORT)
        assertEquals(1200, OfflinePageTransfer.TIMEOUT_MS)
        assertEquals(15_000, OfflinePageTransfer.RECEIVER_IDLE_TIMEOUT_MS)
        assertEquals(3_000, OfflinePageTransfer.FINAL_ACK_GRACE_MS)
    }
}
