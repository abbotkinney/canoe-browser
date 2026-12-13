package org.canoe.udp

import android.content.Context

/** Local, plaintext operational counters; no packet contents or identities are retained here. */
object NetworkTelemetry {
    private const val PREFS = "canoe_network_telemetry"
    private const val TX = "tx_packets"
    private const val RX = "rx_packets"
    private const val ACK = "ack_packets"
    private const val TX_BYTES = "tx_bytes"
    private const val RX_BYTES = "rx_bytes"
    private const val RTT_SUM = "rtt_sum_ms"
    private const val RTT_SAMPLES = "rtt_samples"
    private const val LAST_EVENT = "last_event_ms"

    data class Snapshot(
        val txPackets: Long, val rxPackets: Long, val ackPackets: Long,
        val txBytes: Long, val rxBytes: Long, val avgRttMs: Double, val lastEventMs: Long
    ) {
        val missingAcks: Long get() = (txPackets - ackPackets).coerceAtLeast(0)
        val deliveryPercent: Double get() = if (txPackets == 0L) 0.0 else ackPackets * 100.0 / txPackets
    }

    @Synchronized
    fun record(context: Context, event: String, frameBytes: Int, rttMs: Double = 0.0) {
        val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val edit = p.edit().putLong(LAST_EVENT, System.currentTimeMillis())
        when (event) {
            "TX" -> edit.putLong(TX, p.getLong(TX, 0) + 1)
                .putLong(TX_BYTES, p.getLong(TX_BYTES, 0) + frameBytes)
            "RX" -> edit.putLong(RX, p.getLong(RX, 0) + 1)
                .putLong(RX_BYTES, p.getLong(RX_BYTES, 0) + frameBytes)
            "ACK" -> {
                val samples = p.getLong(RTT_SAMPLES, 0)
                edit.putLong(ACK, p.getLong(ACK, 0) + 1)
                    .putLong(RTT_SAMPLES, samples + 1)
                    .putFloat(RTT_SUM, p.getFloat(RTT_SUM, 0f) + rttMs.toFloat())
            }
        }
        edit.apply()
    }

    fun snapshot(context: Context): Snapshot {
        val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val samples = p.getLong(RTT_SAMPLES, 0)
        val sum = p.getFloat(RTT_SUM, 0f).toDouble()
        return Snapshot(
            p.getLong(TX, 0), p.getLong(RX, 0), p.getLong(ACK, 0),
            p.getLong(TX_BYTES, 0), p.getLong(RX_BYTES, 0),
            if (samples == 0L) 0.0 else sum / samples,
            p.getLong(LAST_EVENT, 0)
        )
    }
}
