# RTT-Ping receive-only client

Canoe's `rtt-ping-sdr-client.js` calls the authenticated Chirp Bridge SDR
proxy. It uses the registered Chirp Bridge device token; the Site Agent
bearer token remains on the daemon.

```js
const capture = await host.sdrClient.captureIq(5, {siteId: "roof"});
// capture.raw_iq is the exact interleaved CU8 byte stream.
// capture.native_parameters and capture.provenance describe the observation.
```

The client exposes capabilities, status, bounded IQ session creation, session
status, cancellation, and capture. Capture duration is limited to 0.5–30
seconds and the returned stream is bounded by the Site Agent's maximum byte
budget. It verifies format, sample-rate and center-frequency headers, even
I/Q byte count, and always attempts to stop the session.

The returned capture object is ready to be converted into a Ghost-SDR
`NativeObservation`; it does not claim the browser itself runs the Python DSP
engine. The Ghost-SDR Python adapter has a separate CU8-to-complex conversion
and traceable GSD1 detector derivation.

There is no transmit method. This client does not enable privileged radio
operations.
