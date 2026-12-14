/* Browser client for Chirp Bridge's receive-only RTT-Ping Site Agent proxy.
 * This client never receives the Site Agent token and exposes no transmit API.
 */
const fail=code=>{const e=new Error(code);e.code=code;throw e;};
const MAX_IQ_BYTES=64*1024*1024;
const validSessionId=value=>typeof value==="string"&&/^[0-9a-fA-F]{32}$/.test(value);

export function createRttPingSdrClient({apiBase="",deviceToken,fetchImpl=globalThis.fetch}={}) {
  if(typeof deviceToken!=="string"||!deviceToken.trim())fail("ERR_DEVICE_TOKEN_REQUIRED");
  if(typeof fetchImpl!=="function")fail("ERR_FETCH_UNAVAILABLE");
  const base=String(apiBase).replace(/\/$/,"");
  const headers={Authorization:"Bearer "+deviceToken};
  let closed=false;

  async function request(path,options={}) {
    if(closed)fail("ERR_SDR_CLIENT_CLOSED");
    const response=await fetchImpl(base+path,{
      ...options,
      headers:{...headers,...(options.headers||{})},
      credentials:"omit"
    });
    if(!response.ok)fail("ERR_SDR_HTTP_"+response.status);
    return response;
  }

  async function json(path,options) {
    const response=await request(path,options);
    const value=await response.json();
    if(!value||typeof value!=="object"||Array.isArray(value))fail("ERR_SDR_JSON");
    return value;
  }

  return Object.freeze({
    async capabilities(){return json("/api/sdr/capabilities");},
    async status(){return json("/api/sdr/status");},
    async createIqSession(durationS=5) {
      if(!Number.isFinite(durationS)||durationS<0.5||durationS>30)fail("ERR_IQ_DURATION");
      const session=await json("/api/sdr/iq/sessions",{
        method:"POST",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({duration_s:durationS})
      });
      if(!validSessionId(session.id)||session.format!=="rtl_tcp-cu8")fail("ERR_IQ_SESSION");
      return session;
    },
    async getIqSession(sessionId) {
      if(!validSessionId(sessionId))fail("ERR_IQ_SESSION_ID");
      return json("/api/sdr/iq/sessions/"+sessionId);
    },
    async stopIqSession(sessionId) {
      if(!validSessionId(sessionId))fail("ERR_IQ_SESSION_ID");
      return json("/api/sdr/iq/sessions/"+sessionId,{method:"DELETE"});
    },
    async captureIq(durationS=5,{siteId=null}={}) {
      const session=await this.createIqSession(durationS);
      const id=session.id;
      try {
        const maximum=Number(session.max_bytes);
        const sampleRate=Number(session.sample_rate_hz);
        const centerFrequency=Number(session.center_frequency_hz);
        if(!Number.isSafeInteger(maximum)||maximum<=0||maximum>MAX_IQ_BYTES||
          !Number.isSafeInteger(sampleRate)||sampleRate<=0||
          !Number.isSafeInteger(centerFrequency)||centerFrequency<=0)fail("ERR_IQ_SESSION_METADATA");
        const response=await request("/api/sdr/iq/sessions/"+id+"/stream");
        if(response.headers.get("x-iq-format")!=="rtl_tcp-cu8")fail("ERR_IQ_FORMAT");
        if(Number(response.headers.get("x-iq-sample-rate"))!==sampleRate||
          Number(response.headers.get("x-iq-center-frequency-hz"))!==centerFrequency)fail("ERR_IQ_METADATA_MISMATCH");
        const raw=new Uint8Array(await response.arrayBuffer());
        if(raw.length>maximum||raw.length%2!==0)fail("ERR_IQ_BYTE_COUNT");
        return Object.freeze({
          session,
          raw_iq:raw,
          native_format:"rtl_tcp-cu8",
          native_parameters:{
            sample_rate_hz:sampleRate,
            center_frequency_hz:centerFrequency,
            sample_format:"rtl_tcp-cu8",
            complex_sample_layout:"unsigned_interleaved_iq",
            requested_duration_s:Number(session.duration_s),
            actual_duration_s:raw.length/(2*sampleRate),
            captured_bytes:raw.length,
            session_max_bytes:maximum,
            site_id:siteId,
            site_agent_session_id:id
          },
          provenance:{kind:"captured",source:"rtt-ping-site-agent",site_id:siteId,session_id:id}
        });
      } finally {
        try { await this.stopIqSession(id); } catch {}
      }
    },
    close(){closed=true;}
  });
}
