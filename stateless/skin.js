// Canoe skins: the same three as the Android app (Sunlight, LWeb, Quiet).
// Presentation only: no frame, codec or protocol byte changes. Load it early in <head>
// as a classic script so the page paints in the chosen skin with no flash.
(function () {
  const SKINS = {
    sunlight: { label: "Sunlight", scheme: "light", bg: "#F8EBC3", panel: "#F2D98F", line: "#D5B96E", ink: "#443719", muted: "#6E5626", accent: "#8A6A22", good: "#2F6E3E", warn: "#8A4E00", bad: "#A3332B", frame: "#F4DA91" },
    lweb:     { label: "LWeb",     scheme: "dark",  bg: "#101827", panel: "#1C2B40", line: "#344760", ink: "#F4F7FB", muted: "#AEC3C5", accent: "#79D8D0", good: "#7EE0A8", warn: "#FFC56B", bad: "#FF8F8F", frame: "#131F2B" },
    quiet:    { label: "Quiet",    scheme: "light", bg: "#E8EBDD", panel: "#F1F2E8", line: "#C6CCB6", ink: "#3D4738", muted: "#5E6653", accent: "#5F7155", good: "#3F7A4A", warn: "#8A5D1A", bad: "#A3402F", frame: "#DEE1CF" },
  };
  const KEY = "canoe.skin.v2"; // v2: Sunlight (boat yellow) is the default; earlier picks reset once
  const current = () => { try { const k = localStorage.getItem(KEY); return SKINS[k] ? k : "sunlight"; } catch { return "sunlight"; } };

  function apply(key) {
    const s = SKINS[key] || SKINS.sunlight, r = document.documentElement.style;
    for (const v of ["bg", "panel", "line", "ink", "muted", "accent", "good", "warn", "bad"]) r.setProperty("--" + v, s[v]);
    r.setProperty("color-scheme", s.scheme);
    r.setProperty("--chip", `color-mix(in srgb, ${s.accent} 18%, ${s.panel})`);
    r.setProperty("--dock", `color-mix(in srgb, ${s.frame} 94%, transparent)`);
    document.documentElement.dataset.skin = key;
    let m = document.querySelector('meta[name="theme-color"]');
    if (!m) { m = document.createElement("meta"); m.name = "theme-color"; document.head.appendChild(m); }
    m.content = s.frame;
  }

  function set(key) { if (!SKINS[key]) return; try { localStorage.setItem(KEY, key); } catch {} apply(key); }

  function picker() {
    let sheet = document.getElementById("canoe-skin-sheet");
    if (sheet) { sheet.remove(); return; }
    sheet = document.createElement("div"); sheet.id = "canoe-skin-sheet"; sheet.setAttribute("role", "dialog"); sheet.setAttribute("aria-label", "Skin");
    sheet.style.cssText = "position:fixed;inset:0;z-index:1000;background:rgba(0,0,0,.35);display:flex;align-items:flex-end;justify-content:center";
    const card = document.createElement("div");
    card.style.cssText = "width:100%;max-width:520px;background:var(--panel);color:var(--ink);border:1px solid var(--line);border-radius:20px 20px 0 0;padding:16px 16px calc(16px + env(safe-area-inset-bottom));font:16px system-ui";
    const h = document.createElement("div"); h.textContent = "Skin"; h.style.cssText = "font-weight:700;margin-bottom:10px"; card.appendChild(h);
    for (const [key, s] of Object.entries(SKINS)) {
      const b = document.createElement("button"); b.type = "button";
      b.style.cssText = `display:flex;align-items:center;gap:12px;width:100%;min-height:56px;margin:6px 0;padding:10px 12px;border-radius:14px;border:2px solid ${key === current() ? s.accent : s.line};background:${s.bg};color:${s.ink};font:600 1rem system-ui;text-align:left`;
      const sw = document.createElement("span"); sw.style.cssText = `width:28px;height:28px;border-radius:50%;background:${s.accent};box-shadow:inset 0 0 0 6px ${s.panel}`;
      const t = document.createElement("span"); t.textContent = s.label + (key === current() ? "  ✓" : "");
      b.append(sw, t); b.onclick = () => { set(key); sheet.remove(); };
      card.appendChild(b);
    }
    sheet.appendChild(card);
    sheet.addEventListener("click", e => { if (e.target === sheet) sheet.remove(); });
    document.body.appendChild(sheet);
  }

  // Pages without their own skin control get a small round button, top right.
  function floatingButton() {
    if (document.querySelector("[data-skin-button]")) return;
    const b = document.createElement("button"); b.type = "button"; b.setAttribute("aria-label", "Skin"); b.textContent = "◐";
    b.style.cssText = "position:fixed;top:calc(10px + env(safe-area-inset-top));right:10px;z-index:900;width:44px;height:44px;min-height:44px;padding:0;border-radius:50%;border:1px solid var(--line);background:var(--panel);color:var(--ink);font-size:1.2rem;line-height:1";
    b.onclick = picker; document.body.appendChild(b);
  }

  apply(current());
  window.CanoeSkin = { skins: SKINS, current, set, picker };
  window.addEventListener("storage", e => { if (e.key === KEY) apply(current()); });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", floatingButton); else floatingButton();
})();
