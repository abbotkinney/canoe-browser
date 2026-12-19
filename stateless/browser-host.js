/* Canoe browser-host adapter.
 * WebCrypto Ed25519 key custody + IndexedDB persistence for the browser node.
 * This is browser-origin storage, NOT an Android/TPM/OS keystore.
 * Provisioning is explicit; missing/corrupt storage never creates a replacement key.
 */
import {AdapterHub,DeviceIdentityProvider,LWebNodeRuntime,ResourcePublisher} from "./node-runtime.js";
import {createRttPingSdrClient} from "./rtt-ping-sdr-client.js";

const DB_NAME="canoe-lweb-node-v1";
const DB_VERSION=1;
const IDENTITY_STORE="identity";
const EPOCH_STORE="epochs";
const SEQUENCE_STORE="sequences";
const fail=code=>{const e=new Error(code);e.code=code;throw e;};
const copyBytes=value=>new Uint8Array(value);
const validU32=n=>Number.isInteger(n)&&n>=0&&n<=0xffffffff;

function openDatabase({indexedDB=globalThis.indexedDB}={}) {
  if(!indexedDB?.open) fail("ERR_INDEXEDDB_UNAVAILABLE");
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(DB_NAME,DB_VERSION);
    request.onupgradeneeded=()=>{
      const db=request.result;
      if(!db.objectStoreNames.contains(IDENTITY_STORE))db.createObjectStore(IDENTITY_STORE);
      if(!db.objectStoreNames.contains(EPOCH_STORE))db.createObjectStore(EPOCH_STORE);
      if(!db.objectStoreNames.contains(SEQUENCE_STORE))db.createObjectStore(SEQUENCE_STORE);
    };
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error||new Error("ERR_INDEXEDDB_OPEN"));
    request.onblocked=()=>reject(new Error("ERR_INDEXEDDB_BLOCKED"));
  });
}

function readValue(db,storeName,key) {
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(storeName,"readonly"),request=tx.objectStore(storeName).get(key);
    let value;
    request.onsuccess=()=>{value=request.result;};
    request.onerror=()=>reject(request.error);
    tx.oncomplete=()=>resolve(value);
    tx.onerror=()=>reject(tx.error||new Error("ERR_INDEXEDDB_READ"));
    tx.onabort=()=>reject(tx.error||new Error("ERR_INDEXEDDB_ABORT"));
  });
}

function writeValue(db,storeName,key,value) {
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(storeName,"readwrite");
    tx.objectStore(storeName).put(value,key);
    tx.oncomplete=()=>resolve();
    tx.onerror=()=>reject(tx.error||new Error("ERR_INDEXEDDB_WRITE"));
    tx.onabort=()=>reject(tx.error||new Error("ERR_INDEXEDDB_ABORT"));
  });
}

function atomicUpdate(db,storeName,key,update) {
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(storeName,"readwrite"),store=tx.objectStore(storeName);
    let result,error;
    const request=store.get(key);
    request.onsuccess=()=>{
      try {
        const next=update(request.result);
        result=next.result;
        if(next.write)store.put(next.value,key);
      } catch(e) {
        error=e;
        tx.abort();
      }
    };
    request.onerror=()=>{error=request.error;};
    tx.oncomplete=()=>resolve(result);
    tx.onerror=()=>reject(error||tx.error||new Error("ERR_INDEXEDDB_ATOMIC_UPDATE"));
    tx.onabort=()=>reject(error||tx.error||new Error("ERR_INDEXEDDB_ABORT"));
  });
}

async function cryptoApi() {
  const c=globalThis.crypto;
  if(!c?.subtle)fail("ERR_WEBCRYPTO_UNAVAILABLE");
  return c;
}

async function fingerprint(publicKey,crypto) {
  const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",publicKey));
  return Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("");
}

export class IndexedDBEpochStore {
  constructor(db){this.db=db;}
  get(gatewayId){return readValue(this.db,EPOCH_STORE,String(gatewayId));}
  set(gatewayId,value){return writeValue(this.db,EPOCH_STORE,String(gatewayId),value);}
  checkAndSetEpoch(gatewayId,candidate){
    return atomicUpdate(this.db,EPOCH_STORE,String(gatewayId),previous=>{
      if(!previous)return {write:true,value:candidate,result:true};
      if(candidate.key_epoch<previous.key_epoch)return {write:false,result:false};
      if(candidate.key_epoch===previous.key_epoch)return {write:false,result:candidate.fingerprint===previous.fingerprint};
      return {write:true,value:candidate,result:true};
    });
  }
}

export class IndexedDBSequenceStore {
  constructor(db){this.db=db;}
  get(key){return readValue(this.db,SEQUENCE_STORE,key).then(v=>v??0);}
  set(key,value){return writeValue(this.db,SEQUENCE_STORE,key,value);}
  claim(key,sequence){
    return atomicUpdate(this.db,SEQUENCE_STORE,key,previous=>{
      const high=previous??0;
      if(!Number.isSafeInteger(high)||high<0||sequence<=high)return {write:false,result:false};
      return {write:true,value:sequence,result:true};
    });
  }
}

export class BrowserIdentityKeyStore {
  constructor(db,crypto=globalThis.crypto){this.db=db;this.crypto=crypto;}
  async descriptor(){
    const record=await readValue(this.db,IDENTITY_STORE,"primary");
    if(!record?.privateKey||!record?.publicKey||!record?.descriptor)fail("ERR_HOST_IDENTITY_MISSING");
    return {...record.descriptor,pubkey_ed25519:copyBytes(record.descriptor.pubkey_ed25519)};
  }
  async sign(message){
    const record=await readValue(this.db,IDENTITY_STORE,"primary");
    if(!record?.privateKey)fail("ERR_HOST_PRIVATE_KEY_MISSING");
    try {
      return new Uint8Array(await this.crypto.subtle.sign({name:"Ed25519"},record.privateKey,message));
    } catch { fail("ERR_HOST_SIGN_FAILED"); }
  }
}

export async function provisionBrowserIdentity({
  gateway_id,cartridges,can_relay=false,expires_at,anchorIds=[],
  indexedDB=globalThis.indexedDB,crypto=globalThis.crypto
}={}) {
  if(!validU32(gateway_id)||anchorIds.includes(gateway_id))fail("ERR_GATEWAY_ID");
  if(!Array.isArray(cartridges)||!cartridges.length||
    cartridges.some(p=>!Array.isArray(p)||p.length!==2||!validU32(p[0])||!validU32(p[1])))fail("ERR_CARTRIDGE_BINDING");
  if(typeof can_relay!=="boolean")fail("ERR_RELAY_FLAG");
  if(expires_at!==undefined&&(!Number.isSafeInteger(expires_at)||expires_at<=Math.floor(Date.now()/1000)))fail("ERR_IDENTITY_EXPIRY");
  const c=await cryptoApi();
  if(!crypto?.subtle)fail("ERR_WEBCRYPTO_UNAVAILABLE");
  let pair;
  try { pair=await crypto.subtle.generateKey({name:"Ed25519"},false,["sign","verify"]); }
  catch { fail("ERR_ED25519_UNAVAILABLE"); }
  const pub=new Uint8Array(await crypto.subtle.exportKey("raw",pair.publicKey));
  if(pub.length!==32||pair.privateKey.extractable!==false)fail("ERR_KEY_CUSTODY");
  const descriptor={gateway_id,pubkey_ed25519:pub,key_epoch:1,cartridges:cartridges.map(p=>[p[0]>>>0,p[1]>>>0]),can_relay};
  if(expires_at!==undefined)descriptor.expires_at=expires_at;
  const db=await openDatabase({indexedDB});
  try {
    await new Promise((resolve,reject)=>{
      const tx=db.transaction(IDENTITY_STORE,"readwrite");
      tx.objectStore(IDENTITY_STORE).add({descriptor,privateKey:pair.privateKey,publicKey:pair.publicKey},"primary");
      tx.oncomplete=resolve;
      tx.onerror=()=>reject(tx.error||new Error("ERR_IDENTITY_ALREADY_PROVISIONED"));
      tx.onabort=()=>reject(tx.error||new Error("ERR_IDENTITY_ALREADY_PROVISIONED"));
    });
  } catch { fail("ERR_IDENTITY_ALREADY_PROVISIONED"); }
  const pin=await fingerprint(pub,crypto);
  return Object.freeze({descriptor:{...descriptor,pubkey_ed25519:copyBytes(pub)},pinnedFingerprint:pin});
}

export async function createBrowserNodeHost({
  pinnedFingerprint,activeTableHash,activeDictCrc32,anchorIds=[],
  indexedDB=globalThis.indexedDB,crypto=globalThis.crypto
}={}) {
  if(typeof pinnedFingerprint!=="string"||!/^[0-9a-f]{64}$/.test(pinnedFingerprint))fail("ERR_PIN_REQUIRED");
  const db=await openDatabase({indexedDB});
  const host=new BrowserIdentityKeyStore(db,crypto);
  const epochStore=new IndexedDBEpochStore(db);
  const sequenceStore=new IndexedDBSequenceStore(db);
  const identityProvider=new DeviceIdentityProvider(host,{
    pinnedFingerprint,activeTableHash,activeDictCrc32,anchorIds,epochStore
  });
  return Object.freeze({identityProvider,epochStore,sequenceStore,close:()=>db.close()});
}

/* Construct the local node and its persistent publication replay guard.
 * Provisioning and pinning must happen out-of-band before this factory is called.
 */
export async function createBrowserLWebNode({
  pinnedFingerprint,activeTableHash,activeDictCrc32,registry,anchorIds=[],
  capabilities=[],adapters=[],deviceToken=null,apiBase="",indexedDB=globalThis.indexedDB,crypto=globalThis.crypto
}={}) {
  if(!registry)fail("ERR_NODE_REGISTRY_REQUIRED");
  const host=await createBrowserNodeHost({
    pinnedFingerprint,activeTableHash,activeDictCrc32,anchorIds,indexedDB,crypto
  });
  try {
    const node=new LWebNodeRuntime({
      identityProvider:host.identityProvider,registry,tableHash:activeTableHash,
      dictCrc32:activeDictCrc32,anchorIds,capabilities
    });
    await node.initialize();
    const publisher=new ResourcePublisher({
      identityProvider:host.identityProvider,capabilities,registry,
      tableHash:activeTableHash,dictCrc32:activeDictCrc32,anchorIds,
      replayStore:host.sequenceStore
    });
    const adapterHub=new AdapterHub({adapters});
    const sdrClient=deviceToken?createRttPingSdrClient({apiBase,deviceToken}):null;
    const close=async()=>{await adapterHub.close();sdrClient?.close();host.close();};
    return Object.freeze({node,publisher,adapterHub,sdrClient,identityProvider:host.identityProvider,
      epochStore:host.epochStore,sequenceStore:host.sequenceStore,close});
  } catch(error) {
    host.close();
    throw error;
  }
}


/* Obtain a short-lived host-issued RPJ session and keep the RPJ HMAC key server-side.
 * The one-use join code should be entered by the operator, never baked into the static bundle.
 */
export async function createRPJSessionBridge({
  apiBase,joinCode,gatewayId,fetchImpl=globalThis.fetch,now=()=>Math.floor(Date.now()/1000)
}={}) {
  if(typeof apiBase!=="string"||!/^https:\/\//i.test(apiBase)&&!/^http:\/\/(localhost|127\.0.0.1)(:\d+)?$/i.test(apiBase))fail("ERR_RPJ_API_ORIGIN");
  if(typeof joinCode!=="string"||joinCode.length<16||joinCode.length>256)fail("ERR_RPJ_JOIN_CODE");
  if(!validU32(gatewayId)||gatewayId===0)fail("ERR_RPJ_GATEWAY_ID");
  if(typeof fetchImpl!=="function")fail("ERR_FETCH_UNAVAILABLE");
  const base=apiBase.replace(/\/$/,"");
  const response=await fetchImpl(base+"/v1/session",{
    method:"POST",cache:"no-store",credentials:"omit",
    headers:{"Content-Type":"application/json"},
    body:JSON.stringify({join_code:joinCode,gateway_id:gatewayId})
  });
  const session=await response.json();
  if(!response.ok||typeof session.token!=="string"||session.token_type!=="Bearer"||
     session.gateway_id!==gatewayId||!Number.isSafeInteger(session.expires_at)||
     !Array.isArray(session.scopes)||!session.scopes.includes("read")||!session.scopes.includes("publish"))
    fail("ERR_RPJ_SESSION_ISSUE");
  let token=session.token,expiresAt=session.expires_at,closed=false;
  const tokenProvider=async()=>{
    if(closed)fail("ERR_RPJ_SESSION_CLOSED");
    if(expiresAt<=now()+20)fail("ERR_RPJ_SESSION_EXPIRED_REJOIN_REQUIRED");
    return token;
  };
  const signEnvelope=async(frame)=>{
    if(closed)fail("ERR_RPJ_SESSION_CLOSED");
    const bytes=copyBytes(frame);
    if(bytes.length!==13)fail("ERR_RPJ_SIGN_FRAME_SIZE");
    const binary=Array.from(bytes,x=>String.fromCharCode(x)).join("");
    const encoded=btoa(binary);
    const signed=await fetchImpl(base+"/v1/sign",{
      method:"POST",cache:"no-store",credentials:"omit",
      headers:{"Content-Type":"application/json","Authorization":"Bearer "+token},
      body:JSON.stringify({frame:encoded})
    });
    const envelope=await signed.json();
    if(!signed.ok||envelope.rpj!==1||envelope.n!==session.node_id||
       !Array.isArray(envelope.f)||envelope.f.length!==1||envelope.f[0]!==encoded||
       typeof envelope.sig!=="string")fail("ERR_RPJ_HOST_SIGNING");
    return envelope;
  };
  return Object.freeze({
    nodeId:session.node_id,gatewayId:session.gateway_id,expiresAt,
    tokenProvider,signEnvelope,
    close(){closed=true;token="";expiresAt=0;}
  });
}


/* Compose the stateless field-console bootstrap from an already provisioned and pinned
 * browser identity. The join code is one-use and is held only in page memory.
 */
export async function createCanoeMeshBootstrap({
  pinnedFingerprint,activeTableHash,activeDictCrc32,registry,anchorIds=[],
  capabilities=["telemetry.read"],apiBase,streamUrl,joinCode,
  verifyPinnedKey,sentinelAuthorize,crawlwayObserve,rtcConfiguration,
  autoConnectPeers=false,indexedDB=globalThis.indexedDB,crypto=globalThis.crypto
}={}) {
  if(typeof streamUrl!=="string"||!/^wss:\/\//i.test(streamUrl)&&!/^ws:\/\/(localhost|127\.0\.0\.1)(:\\d+)?\//i.test(streamUrl))
    fail("ERR_RPJ_STREAM_URL");
  if(typeof verifyPinnedKey!=="function"||typeof sentinelAuthorize!=="function"||typeof crawlwayObserve!=="function")
    fail("ERR_MESH_POLICY_HOOKS_REQUIRED");
  const host=await createBrowserLWebNode({
    pinnedFingerprint,activeTableHash,activeDictCrc32,registry,anchorIds,capabilities,indexedDB,crypto
  });
  return Object.freeze({
    nodeRuntime:host.node,adapterHub:host.adapterHub,apiBase,streamUrl,joinCode,
    verifyPinnedKey,sentinelAuthorize,crawlwayObserve,rtcConfiguration,autoConnectPeers,
    close:host.close
  });
}
