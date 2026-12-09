# Publish a sample Venice.local catalogue

This is a minimal reference publisher for a trusted local LAN. It serves the sample `index.json` over HTTP and advertises it through Avahi/mDNS. It does not provide authentication, encryption, user accounts, or media streaming.

## 1. Start the HTTP server

From this directory on a Linux host with Python 3:

```sh
python3 -m http.server 8080 --bind 0.0.0.0
```

Keep the process running. The catalogue will be at `http://<host-address>:8080/index.json`.

## 2. Advertise it with Avahi

Copy `venice-catalog.service` into `/etc/avahi/services/` and restart Avahi:

```sh
sudo cp venice-catalog.service /etc/avahi/services/venice-catalog.service
sudo systemctl restart avahi-daemon
```

The service file advertises `_http._tcp` with TXT values `venice=1` and `catalog=/index.json`. Canoe's **FIND LOCAL WEB SERVICES** should show it as a VENICE CATALOGUE. Tap it to open the catalogue JSON.

## 3. Network notes

- The phone and publisher must be on the same LAN, and client isolation must be disabled.
- Allow inbound TCP 8080 and mDNS UDP 5353 on the local interface.
- The HTTP feed is plaintext. Use only on a network you trust.
- This sample is a static file server, not a production community platform. Do not expose it to the public internet.
- To customize, edit `index.json` and restart neither service nor browser; reload the page in Canoe.
