/*
 * "VM machine harmony los" doc: x86-64 cache-line Q6 sled arena + 0x3F-op
 * antipodal reverse engine + hyperbit_step_rp13, ported to the browser.
 * The sled pages hold the exact x86-64 machine bytes from the doc
 * (runtime/q6_sled_x86.c); a tiny x86 interpreter executes those bytes
 * (only the instructions the doc emits: mov eax,edi / add|sub eax,imm8 /
 * xor eax,imm32 / rol|ror eax,1 / nop / ret). No JIT, no mmap: the 8192-byte
 * arena is a Uint8Array.
 */
(function (root) {
  'use strict';
  const u32 = (x) => x >>> 0;
  const HB = { OK: 0, OOG: 1, CAP: 2, INVALID: 3, RP13E_DENY: 4 };
  const HB_NAMES = ['HB_OK', 'HB_TRAP_OOG', 'HB_TRAP_CAP', 'HB_TRAP_INVALID', 'HB_TRAP_RP13E_DENY'];
  const OPS = { 0x00: 'NOP', 0x01: 'ADD_IMM1', 0x02: 'XOR_KEY', 0x03: 'ROL1', 0x04: 'ADD_IMM7',
    0x3B: 'INV_ADD7', 0x3C: 'INV_ROL1', 0x3D: 'INV_XOR', 0x3E: 'INV_ADD1', 0x3F: 'INV_NOP' };
  const SLED = {
    id: [0x89, 0xF8], add1: [0x89, 0xF8, 0x83, 0xC0, 0x01], sub1: [0x89, 0xF8, 0x83, 0xE8, 0x01],
    xor: [0x89, 0xF8, 0x35, 0x5A, 0x5A, 0x5A, 0x5A], rol1: [0x89, 0xF8, 0xD1, 0xC0], ror1: [0x89, 0xF8, 0xD1, 0xC8],
    add7: [0x89, 0xF8, 0x83, 0xC0, 0x07], sub7: [0x89, 0xF8, 0x83, 0xE8, 0x07] };
  function emit(arena, page, slot, code) {
    const at = page * 0x1000 + (slot & 63) * 64;
    arena.fill(0x90, at, at + 64); arena.set(code, at); arena[at + code.length] = 0xC3;
  }
  /* q6_arena_init(): page 0 forward, page 1 antipodal inverse at slot 0x3F-op */
  function arenaInit() {
    const a = new Uint8Array(8192);
    for (let i = 0; i < 64; i++) { emit(a, 0, i, SLED.id); emit(a, 1, i, SLED.id); }
    emit(a, 0, 0x01, SLED.add1); emit(a, 1, 0x3E, SLED.sub1);
    emit(a, 0, 0x02, SLED.xor); emit(a, 1, 0x3D, SLED.xor);
    emit(a, 0, 0x03, SLED.rol1); emit(a, 1, 0x3C, SLED.ror1);
    emit(a, 0, 0x04, SLED.add7); emit(a, 1, 0x3B, SLED.sub7);
    return a;
  }
  /* minimal x86-64 interpreter for the sled subset; edi = arg, returns eax */
  function x86call(arena, off, edi) {
    let eax = 0, ip = off;
    for (let n = 0; n < 64; n++) {
      const b = arena[ip];
      if (b === 0xC3) return u32(eax);
      if (b === 0x90) { ip++; continue; }
      if (b === 0x89 && arena[ip + 1] === 0xF8) { eax = u32(edi); ip += 2; continue; }
      if (b === 0x83 && arena[ip + 1] === 0xC0) { eax = u32(eax + ((arena[ip + 2] << 24) >> 24)); ip += 3; continue; }
      if (b === 0x83 && arena[ip + 1] === 0xE8) { eax = u32(eax - ((arena[ip + 2] << 24) >> 24)); ip += 3; continue; }
      if (b === 0x35) { eax = u32(eax ^ (arena[ip + 1] | (arena[ip + 2] << 8) | (arena[ip + 3] << 16) | (arena[ip + 4] << 24))); ip += 5; continue; }
      if (b === 0xD1 && arena[ip + 1] === 0xC0) { eax = u32((eax << 1) | (eax >>> 31)); ip += 2; continue; }
      if (b === 0xD1 && arena[ip + 1] === 0xC8) { eax = u32((eax >>> 1) | (eax << 31)); ip += 2; continue; }
      throw new Error('x86 subset: unsupported byte 0x' + b.toString(16) + ' at +' + (ip - off));
    }
    throw new Error('x86 subset: sled did not return within its 64-byte cache line');
  }
  function disasm(arena, off) {
    const out = []; let ip = off;
    for (let n = 0; n < 64 && ip < off + 64; n++) {
      const b = arena[ip], h = (k) => Array.from(arena.slice(ip, ip + k), x => x.toString(16).padStart(2, '0')).join(' ');
      if (b === 0xC3) { out.push([h(1), 'ret']); break; }
      if (b === 0x89) { out.push([h(2), 'mov eax, edi']); ip += 2; }
      else if (b === 0x83 && arena[ip + 1] === 0xC0) { out.push([h(3), 'add eax, ' + arena[ip + 2]]); ip += 3; }
      else if (b === 0x83 && arena[ip + 1] === 0xE8) { out.push([h(3), 'sub eax, ' + arena[ip + 2]]); ip += 3; }
      else if (b === 0x35) { out.push([h(5), 'xor eax, 0x5a5a5a5a']); ip += 5; }
      else if (b === 0xD1 && arena[ip + 1] === 0xC0) { out.push([h(2), 'rol eax, 1']); ip += 2; }
      else if (b === 0xD1 && arena[ip + 1] === 0xC8) { out.push([h(2), 'ror eax, 1']); ip += 2; }
      else { out.push([h(1), 'db 0x' + b.toString(16)]); ip++; }
    }
    return out;
  }
  /* q6_exec_op(): the doc computes base ^ 0x1000. Here 'base' is a pretend
   * mmap address so the page can show where that lands; execution uses the
   * corrected offset (page 1 = +0x1000). */
  function execOp(arena, acc, op, reverse) {
    const idx = reverse ? 0x3F - (op & 0x3F) : (op & 0x3F);
    return x86call(arena, (reverse ? 0x1000 : 0) + idx * 64, acc);
  }
  function newState() { return { acc: 0, ram: new Uint8Array(256), tick: 0, caps: 0x001F, gas: 256 }; }
  function cloneState(s) { return { acc: s.acc, ram: Uint8Array.from(s.ram), tick: s.tick, caps: s.caps, gas: s.gas }; }
  const rdU16 = (p, i) => (p[i] << 8) | p[i + 1];
  const rdI32 = (p, i) => ((p[i] << 24) | (p[i + 1] << 16) | (p[i + 2] << 8) | p[i + 3]) | 0;
  /* hyperbit_step_rp13() as in the doc, line for line */
  function stepRp13(arena, inp, frame) {
    const out = cloneState(inp);
    if (frame.length !== 13) return { rc: HB.RP13E_DENY, out };
    const ver = (frame[0] >> 6) & 3, op = frame[0] & 0x3F, b = frame.subarray(1);
    if (ver !== 0) return { rc: HB.INVALID, out };
    if (out.gas < 8) return { rc: HB.OOG, out };
    out.gas -= 8; out.tick = u32(out.tick + 1);
    switch (op) {
      case 0x01: { const nid = rdU16(b, 0); if (nid === 0 || nid === 0xFFFF) return { rc: HB.INVALID, out }; out.ram.set(b.subarray(0, 12), 0); break; }
      case 0x10: {
        if (!(out.caps & 1)) return { rc: HB.CAP, out };
        const nid = rdU16(b, 0), lat = rdI32(b, 2), lon = rdI32(b, 6);
        if (nid === 0 || nid === 0xFFFF) return { rc: HB.INVALID, out };
        if (lat < -900000000 || lat > 900000000 || lon < -1800000000 || lon > 1800000000) return { rc: HB.INVALID, out };
        out.ram.set(b.subarray(0, 12), 16); break;
      }
      case 0x11: case 0x12: case 0x20: case 0x21: case 0x23: out.ram.set(b.subarray(0, 12), (op & 0x0F) * 16); break;
      case 0x22: {
        out.ram.set(b.subarray(0, 12), 32);
        const reverse = (b[4] & 1) !== 0, count = b[5] <= 6 ? b[5] : 6;
        if (!reverse) for (let i = 0; i < count; i++) out.acc = execOp(arena, out.acc, b[6 + i], false);
        else for (let i = count - 1; i >= 0; i--) out.acc = execOp(arena, out.acc, b[6 + i], true);
        break;
      }
      default: return { rc: HB.INVALID, out: cloneState(inp) };
    }
    return { rc: HB.OK, out };
  }
  /* hyperbit_hash(): FNV-1a 64 over the struct bytes (x86 little-endian layout:
   * acc u32, ram[256], tick u32, caps u16, gas u16 = 268 bytes, no padding) */
  function packState(s) {
    const b = new Uint8Array(268), dv = new DataView(b.buffer);
    dv.setUint32(0, s.acc, true); b.set(s.ram, 4); dv.setUint32(260, s.tick, true); dv.setUint16(264, s.caps, true); dv.setUint16(266, s.gas, true);
    return b;
  }
  function unpackState(b) {
    const dv = new DataView(b.buffer, b.byteOffset, 268);
    return { acc: dv.getUint32(0, true), ram: Uint8Array.from(b.subarray(4, 260)), tick: dv.getUint32(260, true), caps: dv.getUint16(264, true), gas: dv.getUint16(266, true) };
  }
  function fnv1a64(bytes) {
    let h = 0xcbf29ce484222325n; const P = 0x100000001b3n, M = (1n << 64n) - 1n;
    for (const x of bytes) { h ^= BigInt(x); h = (h * P) & M; }
    return h;
  }
  const hashState = (s) => fnv1a64(packState(s));
  const api = { HB, HB_NAMES, OPS, arenaInit, x86call, disasm, execOp, newState, cloneState, stepRp13, packState, unpackState, fnv1a64, hashState };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Q6SLED = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
