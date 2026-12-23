# L-Web Private SOS — Android first increment

## Implemented
- Native Android Private SOS launcher screen.
- SOS incident creation and local resolution.
- Best available last-known Android device location captured at incident creation, with provider, measurement timestamp, and reported accuracy when available.
- AES-GCM encrypted local persistence using an Android Keystore key.
- Trusted-contact records with separate SOS and incident-location permission flags.
- Android AlarmManager reminder and local notification.
- Existing Canoe LAN diagnostics remain accessible separately.

## Not implemented — do not rely on these capabilities
- No remote SOS delivery, invitation/acceptance, authenticated contact identity, peer authentication, E2E network encryption, relay, store-and-forward, or remote acknowledgment.
- Contact entries are local records, not verified invitations or authorization grants.
- The safety reminder notifies only this phone.
- Location is a last-known fix, not guaranteed fresh GPS or live tracking.
- The existing Canoe UDP/VCF transport is plaintext and unauthenticated and is not used for SOS.
- This app is not a replacement for public emergency services.

## Build and physical verification
Open `android/udp-demo` in Android Studio with JDK 17 and Android SDK 35, then build and install the debug APK. Verify location permission denied, no-last-known-fix behavior, encrypted persistence across restart, incident resolution, reminder behavior with notifications allowed/denied, and reboot behavior on physical phones. Record device model, OS version, permission state, fix age, and observed results. A successful compile is not field-safety verification.
