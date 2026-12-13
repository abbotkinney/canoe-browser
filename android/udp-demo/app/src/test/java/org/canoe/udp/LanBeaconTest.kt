package org.canoe.udp

import org.junit.Assert.assertEquals
import org.junit.Test

class LanBeaconTest {
    @Test fun roundTripsNodePresenceBeacon() {
        val original = LanBeaconCodec.Beacon(0x1020304050607080L, 39013, "Canoe Phone")
        val decoded = LanBeaconCodec.decode(LanBeaconCodec.encode(original))
        assertEquals(original, decoded)
    }

    @Test fun truncatesLongDisplayNamesToBoundedUtf8Payload() {
        val decoded = LanBeaconCodec.decode(
            LanBeaconCodec.encode(LanBeaconCodec.Beacon(7L, 39013, "C".repeat(100)))
        )
        assertEquals(32, decoded.name.toByteArray(Charsets.UTF_8).size)
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsWrongMagic() {
        val bytes = LanBeaconCodec.encode(LanBeaconCodec.Beacon(7L, 39013, "peer"))
        bytes[0] = 0
        LanBeaconCodec.decode(bytes)
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsUnsupportedVersion() {
        val bytes = LanBeaconCodec.encode(LanBeaconCodec.Beacon(7L, 39013, "peer"))
        bytes[4] = 2
        LanBeaconCodec.decode(bytes)
    }
}
