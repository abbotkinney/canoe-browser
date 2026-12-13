import { validateFeedUrl } from "../atlas/atlas.js";

/** Client-side handoff only. AAA, RadSec, IdP and accounting are operator-side. */
export function createOpenRoamingAdapter() {
  return {
    capabilities: () => ({
      clientHandoff: true,
      operatorFederationRequired: true,
      localAuthentication: false
    }),
    beginProvisioning({ portalUrl, userRequested }) {
      if (!userRequested) return { outcome: "refuse", message: "User action is required before leaving Canoe." };
      const checked = validateFeedUrl(portalUrl);
      if (!checked.valid) return { outcome: "refuse", message: checked.error };
      return {
        outcome: "handoff",
        url: checked.url,
        message: "Opening the participating operator or identity provider. OpenRoaming authentication is not active until the provider and OS confirm enrollment."
      };
    }
  };
}
