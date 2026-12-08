# VCF two-peer local simulation

Open `vcf-peer-tests.html` in a modern browser. The page loads the binary codec and two in-memory peers. It exercises capability exchange, a successful empty-INQUIRE / LOCATE round trip, NOT_AVAILABLE, AMBIGUOUS, and route/hash matching.

This is a deterministic in-browser simulation only. It does not open sockets, radio, WebRTC, WebSocket, or contact any remote host. Capability exchange is only meaningful between peers that already know to send/understand the VCF capability frame; an unknown-kind legacy peer may silently discard it. Therefore VCF control frames must not be sent to an unverified peer merely because an advertisement was transmitted. A deployment needs a trusted transport profile, configured peer capability, or other bootstrap mechanism before relying on this exchange.

Run the codec checks in `vcf-wire-tests.html` and the peer simulation in `vcf-peer-tests.html`.
