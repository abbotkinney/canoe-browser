# Canoe as the Native Browser for Venice.local

**Status:** architecture plan; implementation not yet claimed.

## Product decision

Canoe is intended to be the native browser and resource navigator for the local Venice network. People should be able to open Canoe, discover nearby local services and resources, and navigate them while the network has no internet connection. Chrome is optional and is not the local-network control plane. This does not mean Canoe may silently install, launch, or change defaults on a device.

## Three separate layers

1. **Browser and navigation UI:** address entry, history, saved pages, workspaces, content rendering, downloads, and clear offline/error states.
2. **Local discovery:** mDNS/DNS-SD discovers explicitly advertised services on the current LAN. On Android, prefer the platform Network Service Discovery APIs. Discovery returns service metadata and endpoints; it does not transfer content or grant authority.
3. **VCF transport and resource exchange:** the existing native UDP implementation carries its defined VCF messages. It remains separate from HTTP(S) page loading and mDNS/DNS-SD.

Do not turn VCF into DNS, make mDNS carry page bodies, or route ordinary web browsing through the UDP demo.

## Local navigation model

- venice.local is a friendly local entry point when the LAN's DNS/mDNS setup or a local landing service actually provides it.
- Canoe must still show a useful local home screen when no gateway landing page exists.
- Treat .local names as link-local/mDNS names, not globally routable internet domains.
- Use DNS-SD service instances and metadata to discover named services. Resolve instances to reachable endpoints using platform APIs.
- Show unavailable, lost, resolving, and unsupported service states; do not silently redirect to an unrelated internet destination.
- Ordinary HTTP(S) navigation continues through the browser networking stack when a reachable destination exists.
- VCF references are a separate target type handled by the native VCF adapter, not treated as HTTP URLs.

## Android implementation boundary

The current app is Kotlin Android and uses Android System WebView for HTML rendering. It does not launch the Chrome browser app. System WebView is still a system-provided rendering component and may share Chromium technology with Chrome. Accurate current statement: **Chrome app is not a dependency; Android System WebView is currently the renderer dependency.**

For discovery, evaluate Android NSD (NsdManager) before writing a custom mDNS stack. The adapter should browse only declared service types, expose bounded service metadata, handle resolve/loss/network changes, and provide user-visible start/stop/refresh controls. Avoid broad network scanning or probing arbitrary hosts.

Android multicast behavior may require WifiManager.MulticastLock. Acquire it only while discovery is active and release it on stop, lifecycle exit, or error. Never hold it permanently.

## Platform-neutral service model

- serviceId: stable-within-discovery instance key, not a user identity;
- instanceName and serviceType;
- host and port;
- bounded TXT metadata;
- lastSeen;
- availability: resolving, available, unavailable, or unsupported.

The Android NSD adapter owns platform callbacks. The browser UI consumes this model and does not depend directly on NsdManager. A service name, IP address, TXT record, VCF subject hash, or successful resolution is not authentication or permission.

## Runtime and renderer options

- **Now:** keep the existing Android app and WebView renderer while implementing local discovery and native navigation. This is not a Chrome-app dependency.
- **Later:** if a requirement explicitly excludes the Android System WebView runtime, evaluate GeckoView or another embeddable engine as a separate decision. Do not switch engines merely to satisfy the phrase not Chrome.
- **Linux field kit:** select a supported native runtime and embedded engine independently; do not make Luakit or a desktop browser a dependency of Android.

## Implementation sequence

### L0 — Architecture and contracts
- Adopt this product boundary and define the discovery result model.
- Keep VCF and ordinary web traffic separate.

### L1 — Android local discovery
- Add an NSD adapter with explicit start/stop.
- Surface discovered services and lifecycle states in Canoe.
- Test with two devices and a controlled LAN service advertisement.
- Test with WAN disconnected while Wi-Fi LAN remains active.

### L2 — Native local home and navigation
- Add a local home screen with discovered services, saved pages, and clear empty/offline states.
- Open supported local HTTP(S) services in the existing renderer.
- Route VCF references to the native VCF adapter; do not silently send them to a search engine.

### L3 — Venice.local landing integration
- Define and implement the local landing/catalogue service separately.
- Make venice.local available only when the LAN's DNS/mDNS setup actually supports it.
- Provide a direct Canoe local-home fallback if no landing service exists.

### L4 — Device integration (opt-in)
- Document user-controlled default-link handling where supported.
- Offer user-approved shortcuts or launch workflows.
- Do not silently change defaults, auto-launch on arbitrary networks, or take over captive-portal behavior.

### L5 — Field validation
- Test discovery, service loss, network switching, WAN-off operation, unsupported types, and stale entries.
- Record actual device/OS versions and distinguish CI from physical-device validation.

## Explicit non-goals

- Requiring Chrome to browse Venice.local.
- Replacing Android System WebView in the first discovery milestone.
- Turning Canoe into a general-purpose DNS server or network scanner.
- Automatically installing Canoe, changing defaults, or launching without consent.
- Treating mDNS/DNS-SD as secure identity.
- Carrying ordinary HTTP(S) traffic over VCF UDP.
- Adding encryption, TLS/DTLS, key exchange, or cryptographic enrollment to the current VCF V1 path.

## Current status

This document records intended architecture only. The repository has not yet implemented the NSD discovery adapter, local-service catalogue UI, or a venice.local landing service. Those remain implementation milestones.