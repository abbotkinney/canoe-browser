(() => {
 const $ = id => document.getElementById(id);
 let socket = null, sent = 0, received = 0, built = null, sentAt = 0;
 const state = (text, online) => { $('connectionState').textContent=text; $('connectionState').className='pill '+(online?'on':'off'); };
 const hex = bytes => Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join(' ');
 function buildFrame(){
  const mode=Number($('mode').value), node=Number($('node').value), field=Number($('row').value);
  if(!Number.isInteger(node)||node<0||node>15) throw Error('Node ID must be 0–15.');
  if(!Number.isInteger(field)||field<0||field>65535) throw Error('Row/tick must fit u16.');
  const p=$('payload').value.trim().replace(/\s+/g,'');
  if(!/^[0-9a-fA-F]{20}$/.test(p)) throw Error('Payload must be exactly 10 bytes (20 hex characters).');
  const bytes=new Uint8Array(13); bytes[0]=(mode<<4)|node; if(mode===3){bytes[1]=field>>8;bytes[2]=field&255;} // Mode 1 reserves bytes 1–2.
  for(let i=0;i<10;i++) bytes[i+3]=parseInt(p.slice(i*2,i*2+2),16);
  if(mode===1){
   const view=new DataView(bytes.buffer); const lat=view.getInt32(3,false),lon=view.getInt32(7,false);
   if(lat < -900000000 || lat > 900000000 || lon < -1800000000 || lon > 1800000000) throw Error('GPS keyframe coordinates out of range.');
  }
  built=bytes; $('frameHex').textContent=hex(bytes); $('frameLength').textContent='13 / 13 BYTES';
  $('byteStrip').innerHTML=''; bytes.forEach((b,i)=>{const s=document.createElement('span');s.textContent=i+':'+b.toString(16).padStart(2,'0');$('byteStrip').appendChild(s)});
  $('send').disabled=!socket||socket.readyState!==WebSocket.OPEN;
  $('message').textContent='Valid RP13 frame constructed. The payload is binary, not JSON.';
 }
 $('build').addEventListener('click',()=>{try{buildFrame()}catch(e){$('message').textContent=e.message}});
 $('mode').addEventListener('change',()=>{if($('mode').value==='1'){$('payload').value='00000000000000000001'}else{$('payload').value='80000000000000000001'}});
 $('connect').addEventListener('click',()=>{
  if(socket){socket.close();socket=null}
  const url=$('endpoint').value.trim();
  if(!/^wss?:\/\//i.test(url)){$('message').textContent='Endpoint must begin with ws:// or wss://.';return}
  try{socket=new WebSocket(url);socket.binaryType='arraybuffer';state('CONNECTING',false);
   socket.onopen=()=>{state('CONNECTED',true);$('send').disabled=!built;$('message').textContent='Connected. Binary RP13 frames can now be sent.';$('connect').textContent='Disconnect'};
   socket.onmessage=e=>{if(!(e.data instanceof ArrayBuffer)){ $('message').textContent='Rejected non-binary response.';return;}const b=new Uint8Array(e.data);if(b.length!==13){$('message').textContent='Received non-RP13 frame length: '+b.length;return;}received++;$('receivedCount').textContent=received;$('rtt').textContent=(performance.now()-sentAt).toFixed(1)+' ms';$('message').textContent='Received '+b.length+' bytes: '+hex(b);};
   socket.onerror=()=>{$('message').textContent='WebSocket error. Check endpoint, DNS, port, and gateway firewall.'};
   socket.onclose=()=>{state('OFFLINE',false);$('send').disabled=true;$('connect').textContent='Connect';$('message').textContent='Disconnected.';socket=null};
  }catch(e){$('message').textContent=e.message}
 });
 $('send').addEventListener('click',()=>{try{if(!socket||socket.readyState!==WebSocket.OPEN)throw Error('Connect first.');if(!built)buildFrame();socket.send(built);sent++;sentAt=performance.now();$('sentCount').textContent=sent;$('message').textContent='Sent 13-byte binary RP13 frame.';}catch(e){$('message').textContent=e.message}});
 $('build').click();
})();