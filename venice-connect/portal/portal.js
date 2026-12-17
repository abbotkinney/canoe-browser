import { projectDirectory } from "./core/stateless.js";
import { createNetworkAtlas } from "./atlas/atlas.js";
import { createAndroidAdapter } from "./adapters/android.js";
import { createPasspointAdapter } from "./adapters/passpoint.js";
import { createOpenRoamingAdapter } from "./adapters/openroaming.js";
import { connectLWebTopology } from "./adapters/lweb-topology.js";

const $ = selector => document.querySelector(selector);
const atlas = createNetworkAtlas();
const android = createAndroidAdapter();
const passpoint = createPasspointAdapter(android);
const openroaming = createOpenRoamingAdapter();
let lwebConnection = null;

const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({
  "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
}[c]));

function renderAtlas() {
  const result = projectDirectory(atlas.observations, Date.now());
  const entries = result.entries.filter(item => item.state !== "expired" && item.state !== "invalid");
  $("#feed-status").textContent = atlas.observations.length
    ? `${entries.length} current / ${atlas.observations.length} observations · imported claims unverified`
    : "No feed loaded";
  if (!entries.length) {
    $("#network-list").innerHTML = '<div class="empty"><strong>No current network claims.</strong><span>Import a network feed. The Atlas will not invent nearby networks or mistake sample data for live coverage.</span></div>';
    return;
  }
  $("#network-list").innerHTML = entries.map(item => {
    const original = atlas.observations.find(x => x.network_id === item.network_id && x.source === item.source);
    const label = item.state.replaceAll("_", " ");
    const operator = original?.attributes?.operator ?? "Operator not specified";
    const detail = original?.attributes?.description ?? "No additional operator information.";
    return `<article class="network-card"><header><div><h3>${esc(operator)}</h3><p>${esc(detail)}</p></div><span class="state">${esc(label)}</span></header><div class="meta"><span>${esc(item.transport)}</span><span>Source: ${esc(item.source)}</span><span>Expires: ${esc(new Date(item.expires_at).toLocaleString())}</span><span>Imported claim · unverified</span></div></article>`;
  }).join("");
}

function renderLWeb(snapshot) {
  const summary = $("#lweb-summary");
  summary.textContent = "Host revision " + (snapshot.revision ?? 0) + " · " + snapshot.nodes.length + " nodes · " + snapshot.links.length + " relationships · read-only";
  const target = $("#lweb-node-list");
  target.replaceChildren();
  if (!snapshot.nodes.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    const strong = document.createElement("strong");
    strong.textContent = "Host connected; no node observations yet.";
    const span = document.createElement("span");
    span.textContent = "No synthetic nodes are inserted. This panel updates when the RP13 host admits real observations.";
    empty.append(strong, span);
    target.append(empty);
  } else {
    for (const node of snapshot.nodes.slice(0, 40)) {
      const card = document.createElement("article");
      card.className = "network-card";
      const heading = document.createElement("h3");
      heading.textContent = node.label || node.id;
      const detail = document.createElement("p");
      detail.textContent = [
        node.kind || "node",
        node.membership || "membership unknown",
        node.delivery_mode || node.deliveryMode || "delivery unknown",
        node.authorization || "authorization unknown"
      ].join(" · ");
      const source = document.createElement("div");
      source.className = "meta";
      source.textContent = "Source: " + (node.source || "unknown") + " · " + ((node.transports || []).join(", ") || "transport not reported");
      card.append(heading, detail, source);
      target.append(card);
    }
  }

  const linksTarget = $("#lweb-link-list");
  linksTarget.replaceChildren();
  if (!snapshot.links.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    const strong = document.createElement("strong");
    strong.textContent = "No topology relationships yet.";
    const span = document.createElement("span");
    span.textContent = "The host will add verified, discovered or deferred relationships as evidence arrives.";
    empty.append(strong, span);
    linksTarget.append(empty);
    return;
  }
  const labels = new Map(snapshot.nodes.map(node => [node.id, node.label || node.id]));
  for (const link of snapshot.links.slice(0, 60)) {
    const card = document.createElement("article");
    card.className = "network-card";
    const heading = document.createElement("h3");
    heading.textContent = (labels.get(link.from) || link.from) + " ↔ " + (labels.get(link.to) || link.to);
    const detail = document.createElement("p");
    detail.textContent = [
      link.kind || "relationship",
      link.state || "state unknown",
      link.transport || "transport unknown",
      link.evidence || "evidence not supplied"
    ].join(" · ");
    const source = document.createElement("div");
    source.className = "meta";
    source.textContent = "Source: " + (link.source || "unknown") + " · " + (link.provenance || "provenance not supplied");
    card.append(heading, detail, source);
    linksTarget.append(card);
  }
}
function showLWebStatus(state) {
  const status = $("#lweb-status");
  if (state.state === "connected") {
    status.textContent = state.nodeCount == null
      ? "LWeb host connected"
      : `LWeb host connected · ${state.nodeCount} nodes`;
  } else if (state.state === "connecting") status.textContent = "Connecting to LWeb host…";
  else if (state.state === "disconnected") status.textContent = "LWeb host disconnected";
  else status.textContent = state.message || "LWeb host unavailable";
}

function showHandoff(selector, result) {
  const target = $(selector);
  target.textContent = result.message;
  if (result.url) {
    const link = document.createElement("a");
    link.href = result.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.className = "handoff-link";
    link.textContent = "Open provider page";
    target.append(document.createTextNode(" "), link);
  }
}

async function importFeedText(text) {
  const result = atlas.importText(text);
  if (!result.ok) throw new Error(result.error);
  renderAtlas();
}

$("#feed-file").addEventListener("change", async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    if (file.size > 1024 * 1024) throw new Error("Feed exceeds the 1 MiB import limit.");
    await importFeedText(await file.text());
  } catch (error) {
    $("#feed-status").textContent = error.message;
  }
  event.target.value = "";
});

$("#load-demo").addEventListener("click", async () => {
  try {
    const response = await fetch("./demo-feed.json", { cache: "no-store" });
    if (!response.ok) throw new Error("Demo feed could not be loaded from this location.");
    await importFeedText(await response.text());
    $("#feed-status").textContent = "Demonstration data · synthetic only · not live coverage";
  } catch (error) { $("#feed-status").textContent = error.message; }
});

$("#clear-atlas").addEventListener("click", () => { atlas.clear(); renderAtlas(); });

$("#lweb-connect").addEventListener("click", () => {
  try {
    lwebConnection?.close();
    const url = $("#lweb-host-url").value.trim();
    lwebConnection = connectLWebTopology({
      url,
      onSnapshot: renderLWeb,
      onStatus: showLWebStatus
    });
    $("#lweb-disconnect").disabled = false;
  } catch (error) {
    $("#lweb-status").textContent = error.message;
  }
});

$("#lweb-disconnect").addEventListener("click", () => {
  lwebConnection?.close();
  lwebConnection = null;
  $("#lweb-disconnect").disabled = true;
  $("#lweb-status").textContent = "LWeb host disconnected";
});

$("#wifi-settings").addEventListener("click", async () => {
  const result = await android.openWifiSettings();
  $("#android-status").textContent = result.message;
});

$("#passpoint-start").addEventListener("click", async () => {
  const url = $("#passpoint-url").value.trim();
  const result = await passpoint.beginEnrollment({ enrollmentUrl: url, userRequested: true });
  showHandoff("#passpoint-status", result);
});

$("#openroaming-start").addEventListener("click", async () => {
  const result = openroaming.beginProvisioning({
    portalUrl: $("#openroaming-url").value.trim(),
    userRequested: true
  });
  showHandoff("#openroaming-status", result);
});

let installPrompt = null;
window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  installPrompt = event;
  $("#install-app").hidden = false;
});
$("#install-app").addEventListener("click", async () => {
  if (!installPrompt) {
    $("#install-status").textContent = "Use your browser menu → Install app / Add to Home screen.";
    return;
  }
  installPrompt.prompt();
  const choice = await installPrompt.userChoice;
  $("#install-status").textContent = choice.outcome === "accepted"
    ? "Venice Connect installation accepted by Android."
    : "Installation was not accepted. You can still use the portal in this browser.";
  installPrompt = null;
  $("#install-app").hidden = true;
});
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  navigator.serviceWorker.register("./sw.js").catch(() => {
    $("#install-status").textContent = "Offline caching is unavailable in this browser session.";
  });
}

async function showHostCapabilities() {
  const result = await android.capabilities();
  $("#android-status").textContent = result.available
    ? `Canoe native host detected. Capabilities: ${result.capabilities.join(", ") || "none reported"}.`
    : result.message;
}
showHostCapabilities();
renderAtlas();
