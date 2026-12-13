import { validateFeedUrl } from "../atlas/atlas.js";

/** Passpoint client adapter. Actual profile enrollment belongs to Android/provider APIs. */
export function createPasspointAdapter(androidAdapter) {
  return {
    async capabilities() {
      const host = await androidAdapter.capabilities();
      return {
        supported: host.available && host.capabilities.includes("passpoint.provision"),
        hostAvailable: host.available,
        capabilities: host.capabilities
      };
    },
    async beginEnrollment({ enrollmentUrl, userRequested }) {
      if (!userRequested) return { outcome: "refuse", message: "Choose to continue before opening provider enrollment." };
      const checked = validateFeedUrl(enrollmentUrl);
      if (!checked.valid) return { outcome: "refuse", message: checked.error };
      const result = await androidAdapter.provisionPasspointProfile({
        enrollmentUrl: checked.url,
        userRequested: true
      });
      if (result.outcome === "unavailable") {
        return {
          outcome: "handoff",
          url: checked.url,
          message: "Opening the provider's HTTPS enrollment page. The provider and Android must complete profile installation; Canoe has not installed a profile."
        };
      }
      return { ...result, url: result.outcome === "handoff" ? checked.url : undefined };
    }
  };
}
