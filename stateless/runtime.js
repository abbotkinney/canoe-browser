/* Canoe Runtime Contract v1.0
 * Browser fallback is deliberately unprivileged. A trusted host may provide
 * window.CANOE_HOST_RUNTIME before this file loads, implementing:
 *   getInfo() -> {name, version, trust}
 *   listCapabilities() -> string[]
 *   requestCapability(name) -> Promise<boolean>
 *   invoke(capability, operation, payload) -> Promise<JSON value>
 * The host adapter is trusted code installed by the host/OS, never downloaded
 * or evaluated by this page. No browser page can self-grant host capabilities.
 */
(() => {
  'use strict';
  const REQUIRED = ['getInfo', 'listCapabilities', 'requestCapability', 'invoke'];
  const host = window.CANOE_HOST_RUNTIME;
  const validHost = !!host && REQUIRED.every(k => typeof host[k] === 'function');
  const browserCaps = ['network.http', 'storage.local'];
  const denied = new Set(['transport.udp', 'transport.lora', 'device.identity', 'device.usb', 'device.serial', 'device.bluetooth', 'filesystem.private']);
  const runtime = {
    contractVersion: '1.0.0',
    mode: validHost ? 'host-adapter' : 'browser',
    async getInfo() {
      if (!validHost) return {name:'Canoe Browser Runtime', version:'1.0.0', trust:'browser-sandbox'};
      const info = await host.getInfo();
      return {name:String(info?.name || 'Canoe Host'), version:String(info?.version || 'unknown'), trust:String(info?.trust || 'host-provided')};
    },
    async listCapabilities() {
      const base = [...browserCaps];
      if (!validHost) return base;
      const supplied = await host.listCapabilities();
      return [...new Set([...base, ...(Array.isArray(supplied) ? supplied.filter(x => typeof x === 'string') : [])])].sort();
    },
    async requestCapability(name) {
      if (typeof name !== 'string' || !name) return false;
      if (!validHost) return false;
      return (await host.requestCapability(name)) === true;
    },
    async invoke(capability, operation, payload = {}) {
      if (typeof capability !== 'string' || typeof operation !== 'string') throw new TypeError('Invalid runtime operation');
      if (!validHost || denied.has(capability)) throw new Error('Capability unavailable in this browser runtime');
      const allowed = await runtime.listCapabilities();
      if (!allowed.includes(capability)) throw new Error('Capability not advertised by the host runtime');
      return host.invoke(capability, operation, payload);
    }
  };
  Object.defineProperty(window, 'CanoeRuntime', {value:Object.freeze(runtime), configurable:false, writable:false});
})();
