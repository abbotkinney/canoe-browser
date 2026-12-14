/* Browser-side adapter for Chirp Bridge's authenticated binary UDP HTTP API.
 * The HTTP hop is authenticated with a device token; UDP peer trust is enforced
 * by the daemon's configured IP:port allowlist. No RF authority is granted.
 */
const fail=code=>{const e=new Error(code);e.code=code;throw e;};

export function createChirpBridgeUdpAdapter({
  apiBase="",
  deviceToken,
  fetchImpl=globalThis.fetch
}={}) {
  if(typeof deviceToken!=="string"||!deviceToken.trim())fail("ERR_DEVICE_TOKEN_REQUIRED");
  if(typeof fetchImpl!=="function")fail("ERR_FETCH_UNAVAILABLE");
  const base=String(apiBase).replace(/\/$/,"");
  const headers={Authorization:"Bearer "+deviceToken};
  let closed=false;
  let activeController=null;

  return Object.freeze({
    adapter_id:"chirp-bridge-udp",
    max_frame_bytes:19,

    async send(frame) {
      if(closed)fail("ERR_ADAPTER_CLOSED");
      const data=frame instanceof Uint8Array?new Uint8Array(frame):new Uint8Array(frame);
      if(data.length!==13&&data.length!==19)fail("ERR_FRAME_LENGTH");
      const body=data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength);
      const response=await fetchImpl(base+"/api/udp/send",{
        method:"POST",
        headers:{...headers,"Content-Type":"application/octet-stream"},
        body,
        credentials:"omit"
      });
      if(response.status!==202)fail("ERR_UDP_SEND_"+response.status);
      return {
        adapter_overhead_bytes:0,
        phy_overhead_bytes:0,
        ack_bytes:0,
        retries:0,
        airtime_ms:0
      };
    },

    async *receive() {
      while(!closed) {
        const controller=new AbortController();
        activeController=controller;
        try {
          const response=await fetchImpl(base+"/api/udp/receive",{
            method:"GET",headers,credentials:"omit",signal:controller.signal
          });
          if(response.status===204)continue;
          if(!response.ok)fail("ERR_UDP_RECEIVE_"+response.status);
          const frame=new Uint8Array(await response.arrayBuffer());
          if(frame.length!==13&&frame.length!==19)fail("ERR_FRAME_LENGTH");
          yield {
            frame,
            received_at:Math.floor(Date.now()/1000),
            rssi_dbm:null,
            snr_db:null,
            udp_peer:response.headers.get("x-udp-peer")
          };
        } catch(error) {
          if(closed||error?.name==="AbortError")break;
          throw error;
        } finally {
          if(activeController===controller)activeController=null;
        }
      }
    },

    async close() {
      closed=true;
      activeController?.abort();
      activeController=null;
    }
  });
}
