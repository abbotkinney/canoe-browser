/** Android connectivity adapter. Native Canoe bridge is preferred.
 * Android browsers fall back to the OS Internet panel on explicit user action.
 * A web page cannot scan, associate, or install Passpoint profiles.
 */
export const ANDROID_INTERNET_PANEL_INTENT = "intent:#Intent;action=android.settings.panel.action.INTERNET_CONNECTIVITY;end";
export const ANDROID_WIFI_SETTINGS_INTENT = "intent:#Intent;action=android.settings.WIFI_SETTINGS;end";

export function createAndroidAdapter(host = globalThis.CanoeNative, environment = globalThis) {
  const bridge = host?.connectivity;
  const isAndroid = /Android/i.test(environment.navigator?.userAgent ?? "");
  return {
    async capabilities() {
      if (!bridge || typeof bridge.capabilities !== "function") {
        return {
          available: false,
          capabilities: [],
          platform: isAndroid ? "android-browser" : "browser",
          message: isAndroid
            ? "Android phone detected. This browser can request the system Wi-Fi panel, but has no Canoe native bridge."
            : "No Canoe native Android bridge is present. Use your device's Wi-Fi settings."
        };
      }
      try {
        const result = await bridge.capabilities();
        return {
          available: true,
          capabilities: Array.isArray(result?.capabilities) ? result.capabilities.filter(x => typeof x === "string") : [],
          platform: "canoe-android",
          message: "Canoe Android host responded."
        };
      } catch {
        return { available: false, capabilities: [], platform: "canoe-android", message: "Canoe's Android connectivity bridge did not respond." };
      }
    },
    async openWifiSettings() {
      if (typeof bridge?.openWifiSettings === "function") {
        try {
          await bridge.openWifiSettings();
          return { requested: true, method: "native-bridge", message: "Requested Android's Internet / Wi-Fi panel from the Canoe host." };
        } catch {
          return { requested: false, method: "native-bridge", message: "Canoe could not open Android's Wi-Fi controls. Open Settings → Network & internet → Internet / Wi-Fi." };
        }
      }
      if (isAndroid && typeof environment.location?.assign === "function") {
        try {
          environment.location.assign(ANDROID_INTERNET_PANEL_INTENT);
          return { requested: true, method: "android-intent", message: "Requested Android's Internet panel. Android decides whether to open it; choose Wi-Fi there, then return to Canoe." };
        } catch {
          return { requested: false, method: "manual", message: "Android did not accept the settings handoff. Open Settings → Network & internet → Internet / Wi-Fi." };
        }
      }
      return {
        requested: false,
        method: "manual",
        message: "Open your phone's Settings → Network & internet → Internet / Wi-Fi to choose a network."
      };
    },
    async provisionPasspointProfile(request) {
      if (!request?.userRequested) return { outcome: "refuse", message: "User action is required." };
      if (typeof bridge?.passpoint?.provisionProfile !== "function") {
        return { outcome: "unavailable", message: "AT&T or another participating provider must authorize and supply the Passpoint profile. Android installs and manages it; Canoe cannot create an operator profile." };
      }
      try {
        return await bridge.passpoint.provisionProfile({ enrollmentUrl: request.enrollmentUrl });
      } catch {
        return { outcome: "error", message: "The Android Passpoint host returned an error." };
      }
    }
  };
}
