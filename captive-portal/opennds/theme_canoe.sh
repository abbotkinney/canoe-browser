#!/bin/sh
# Canoe ThemeSpec for openNDS.
# SPDX-License-Identifier: GPL-2.0-or-later
#
# Install on an openNDS gateway and select login_option_enabled=3.
# openNDS supplies the client/session variables and calls this ThemeSpec
# through libopennds.sh. Only auth_log() in the gateway library authorizes
# the client; this page never attempts to change firewall state itself.

title="Canoe Venice Network"

generate_splash_sequence() {
  if [ "$continue" = "clicked" ]; then
    thankyou_page
  else
    continue_form
  fi
}

header() {
  cat <<'HTML'
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta http-equiv="Cache-Control" content="no-store">
<title>Canoe · Venice Network</title>
<style>
:root{color-scheme:dark;--bg:#102b2b;--panel:#183a37;--ink:#f4f5e9;--muted:#c0d0c6;--lime:#c5e86c}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif}
main{max-width:560px;margin:auto;padding:28px 20px 44px}.brand{font-size:13px;letter-spacing:.16em;color:var(--lime);font-weight:800}
h1{font-size:clamp(42px,11vw,64px);line-height:.98;margin:34px 0 16px}h1 em{color:var(--lime);font-style:normal}
p{color:var(--muted)}.card{margin-top:28px;padding:24px;border:1px solid #45615a;border-radius:22px;background:var(--panel)}
label{display:flex;gap:12px;align-items:flex-start;margin:22px 0;color:var(--muted)}
input[type=checkbox]{width:22px;height:22px;accent-color:var(--lime);flex:none}
button{width:100%;padding:16px;border:0;border-radius:14px;background:var(--lime);color:#142b24;font-size:17px;font-weight:800}
a{color:var(--lime)}.small{font-size:13px}.status{border-left:3px solid var(--lime);padding:8px 12px;margin-top:22px}
</style>
</head><body><main><div class="brand">CANOE · VENICE NETWORK</div>
HTML
}

footer() {
  cat <<'HTML'
<p class="small">Local network access and internet access are controlled by this gateway.</p>
</main></body></html>
HTML
  exit 0
}

continue_form() {
  header
  cat <<HTML
<h1>Welcome to<br><em>Venice.</em></h1>
<p>A neighborhood network for people, devices, and local services.</p>
<section class="card">
<div class="brand">NETWORK ACCESS</div>
<h2>Continue to Venice</h2>
<p>Accept the network terms to request access. The gateway will authorize this device if the session is valid.</p>
<form action="/opennds_preauth/" method="get">
<input type="hidden" name="fas" value="$fas">
<label><input type="checkbox" required><span>I agree to use this network responsibly and respect other people and devices.</span></label>
<button type="submit" name="continue" value="clicked">Continue to Venice →</button>
</form>
<p class="small"><a href="/opennds_preauth/?fas=$fas&amp;terms=yes">Read terms of service</a></p>
</section>
HTML
  footer
}

thankyou_page() {
  header
  cat <<HTML
<h1>One more<br><em>step.</em></h1>
<p>Your request has been received by the Venice gateway.</p>
<section class="card">
<p>Tap below to complete gateway authorization and open the network.</p>
<form action="/opennds_preauth/" method="get">
<input type="hidden" name="fas" value="$fas">
<input type="hidden" name="continue" value="clicked">
<input type="hidden" name="landing" value="yes">
<button type="submit">Authorize this device →</button>
</form>
</section>
HTML
  footer
}

landing_page() {
  # This is the sole authorization point: openNDS validates and applies
  # its own firewall/session policy through its supported library.
  if [ "$continue" = "clicked" ]; then
    auth_log
  fi

  header
  if [ "$ndsstatus" = "authenticated" ]; then
    cat <<'HTML'
<h1>You're<br><em>connected.</em></h1>
<section class="card"><p>The Venice gateway confirmed this session. You can now continue into Canoe and use the network services allowed by this hotspot.</p></section>
HTML
  else
    cat <<'HTML'
<h1>Not yet<br><em>connected.</em></h1>
<section class="card"><p>The gateway did not authorize this session. Please reconnect to the hotspot and try again.</p></section>
HTML
  fi
  footer
}

display_terms() {
  header
  cat <<'HTML'
<h1>Network<br><em>terms.</em></h1>
<section class="card">
<p>Use this network lawfully and responsibly. Do not interfere with other users, attempt unauthorized access, distribute malicious traffic, or use the service in a way that disrupts the network.</p>
<p>The gateway processes the network identifiers and connection information required to provide and protect access. Canoe does not request a name, email address, or phone number for basic access.</p>
<p>Internet availability, session duration, and permitted traffic are controlled by the network operator.</p>
<p><a href="javascript:history.back()">Return to the access page</a></p>
</section>
HTML
  footer
}

