/** Browser-to-native Android host boundary.
 * A normal web page cannot scan, associate, or install Passpoint profiles.
 * The Canoe Android shell may expose the documented bridge below.
 */
export function createAndroidAdapter(host = globalThis.CanoeNative) {
  const bridge = host?.connectivity;
  return {
    async capabilities() {
      if (!bridge || typeof bridge.capabilities !== "function") {
        return {
          available: false,
          capabilities: [],
          message: "This page is running without Canoe's Android system bridge. Android owns Wi-Fi access; open Settings to choose a network."
        };
      }
      try {
        const result = await bridge.capabilities();
        return {
          available: true,
          capabilities: Array.isArray(result?.capabilities) ? result.capabilities.filter(x => typeof x === "string") : [],
          message: "Native capability response received."
        };
      } catch {
        return { available: false, capabilities: [], message: "Android connectivity bridge did not respond." };
      }
    },
    async openWifiSettings() {
      if (typeof bridge?.openWifiSettings !== "function") {
        return {
          opened: false,
          message: "This browser cannot open Android system settings directly. On your phone, open Settings → Network & internet → Internet / Wi-Fi."
        };
      }
      try {
        await bridge.openWifiSettings();
        return { opened: true, message: "Requested Android Wi-Fi settings from the Canoe host." };
      } catch {
        return { opened: false, message: "The Canoe host could not open Wi-Fi settings." };
      }
    },
    async provisionPasspointProfile(request) {
      if (!request?.userRequested) return { outcome: "refuse", message: "User action is required." };
      if (typeof bridge?.passpoint?.provisionProfile !== "function") {
        return { outcome: "unavailable", message: "Passpoint enrollment requires a Canoe Android host with the native Passpoint adapter. No profile was installed." };
      }
      try {
        return await bridge.passpoint.provisionProfile({ enrollmentUrl: request.enrollmentUrl });
      } catch {
        return { outcome: "error", message: "The Android Passpoint host returned an error." };
      }
    }
  };
}
