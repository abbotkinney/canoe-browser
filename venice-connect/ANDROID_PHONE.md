# Android phone integration

Venice Connect is intended to be opened on the same Android phone that runs Canoe.

1. Open the hosted portal in the phone's browser or Canoe.
2. Tap **Open Android Internet / Wi-Fi settings**. The portal requests Android's system Internet panel.
3. Choose a network or use a Passpoint profile already provisioned by its operator.
4. Return to Canoe. Venice Connect remains the portal and Atlas; Android remains the authority for Wi-Fi association and saved profiles.

## AT&T Passpoint

Passpoint is the roaming standard. If AT&T has provisioned an eligible profile for the phone/account, Android can use it when a matching participating hotspot is available. Canoe cannot create that AT&T entitlement or silently install the profile. If no profile is present, use AT&T's authorized enrollment flow.

## Install the portal on the home screen

On supported Android browsers, choose **Install app** when prompted, or use the browser menu → **Install app / Add to Home screen**. The portal includes a web app manifest and a service worker so its shell and local adapters can be available offline after the first successful load. Network discovery and operator authentication still require their respective sources and services.
