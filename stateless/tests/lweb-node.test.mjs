import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {sha256Bytes} from '../sha256.js';
import {readFileSync} from 'node:fs';
import {
  LWebSpecError,canonicalAnchorsBytes,canonicalStatesBytes,crc32Ieee,
  decodeWireFragment,encodeWireFragment,resolveCanoeRoute,resolveReference
} from '../lweb-spec-v1.js';

const fixture=JSON.parse(readFileSync(new URL('../lweb-spec-v1.json',import.meta.url),'utf8'));
const enc=new TextEncoder();

test('Venice anchor bytes match literal fixture before fingerprints',()=>{
 const c=fixture.cartridge,actual=canonicalAnchorsBytes(c.anchors);
 assert.deepEqual(actual,enc.encode(c.anchors_utf8));
 assert.equal(actual.length,459);
 const digest=createHash('sha256').update(actual).digest('hex');
 assert.equal(digest,c.anchors_sha256);
 assert.equal(digest.slice(0,8),c.table_hash);
});

test('Venice state bytes match literal fixture before CRC',()=>{
 const c=fixture.cartridge,actual=canonicalStatesBytes(c.states);
 assert.deepEqual(actual,enc.encode(c.states_utf8));
 assert.equal(actual.length,144);
 assert.equal(crc32Ieee(actual).toString(16).padStart(8,'0'),c.states_crc32_ieee);
});

test('aliases and canonical local addresses resolve to typed resources',()=>{
 for(const v of fixture.address_vectors.valid)assert.deepEqual(resolveReference(v.input,fixture.registry),v.expected,v.input);
});

test('invalid addresses fail with the specified typed error',()=>{
 for(const v of fixture.address_vectors.invalid)assert.throws(()=>resolveReference(v.input,fixture.registry),e=>e instanceof LWebSpecError&&e.code===v.error,v.input);
});

test('Canoe #lweb routes stay separate from #x256 wire frames',()=>{
 for(const v of fixture.address_vectors.canoe_route_valid)assert.deepEqual(resolveCanoeRoute(v.input,fixture.registry),v.expected);
 for(const v of fixture.address_vectors.canoe_route_invalid)assert.throws(()=>resolveCanoeRoute(v.input,fixture.registry),e=>e instanceof LWebSpecError&&e.code===v.error);
});

test('#x256 accepts only canonical 19-byte Base64URL representations',()=>{
 const v=fixture.wire_vectors.valid,frame=decodeWireFragment(v.fragment);
 assert.equal(Buffer.from(frame).toString('hex'),v.frame_hex);
 assert.equal(frame.length,19);
 assert.equal(encodeWireFragment(frame),v.fragment);
 for(const bad of fixture.wire_vectors.invalid)assert.throws(()=>decodeWireFragment(bad.fragment),e=>e instanceof LWebSpecError&&e.code===bad.error);
});

test('Canoe shell routes local links through the local node adapter',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const adapter=readFileSync(new URL('../lweb-canoe.js',import.meta.url),'utf8');
 assert.match(html,/type="module" src="\.\/lweb-canoe\.js"/);
 assert.match(adapter,/resolveCanoeRoute/);
 assert.match(adapter,/window\.confirm\(/);
 assert.doesNotMatch(adapter,/window\.open\s*\(/);
});

test('local SHA-256 implementation matches standard SHA-256 vectors',()=>{
 assert.equal(Buffer.from(sha256Bytes(enc.encode('abc'))).toString('hex'),'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
 const bytes=canonicalAnchorsBytes(fixture.cartridge.anchors);
 assert.equal(Buffer.from(sha256Bytes(bytes)).toString('hex'),createHash('sha256').update(bytes).digest('hex'));
});

test('inline browser shell script is syntactically valid',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const start=html.indexOf("const KEY='canoe.stateless.state.v1'");
 const end=html.indexOf('</script>',start);
 assert.ok(start>=0&&end>start,'inline script exists');
 assert.doesNotThrow(()=>new Function(html.slice(start,end)));
});
