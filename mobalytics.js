// Content script for Mobalytics PoE2 character pages
// (https://mobalytics.gg/poe-2/profile/<account>/characters/<name>).
//
// Stopgap until GGG OAuth character import works. Strictly click-only and local:
// - Nothing runs until you click "Copy as Markdown" on a page you opened yourself.
// - It reads only this page: the data the page embedded when it loaded, and the item
//   tooltips the page draws when an item is hovered.
// - No requests to Mobalytics or anywhere else, no crawling, no background or scheduled work.
// - The result goes to your clipboard; nothing is stored.
// Mobalytics' terms restrict automated extraction: this is for manual, personal use only.
// To remove the feature: delete this file and its content_scripts entry in manifest.json.
var PoeMoba = (function () {
  "use strict";

  const STATE_PREFIX = "window.__PRELOADED_STATE__=";

  // "/poe-2/profile/<account>/characters/<name>" -> { account, name }
  function pageCharacter(pathname) {
    const m = /^\/poe-2\/profile\/([^/]+)\/characters\/([^/?#]+)/.exec(pathname || "");
    if (!m) return null;
    return { account: decodeURIComponent(m[1]), name: decodeURIComponent(m[2]) };
  }

  // The page's inline <script> text -> state object, or null.
  function parseStateText(text) {
    if (typeof text !== "string" || text.indexOf(STATE_PREFIX) !== 0) return null;
    let t = text.slice(STATE_PREFIX.length).trim();
    if (t.endsWith(";")) t = t.slice(0, -1);
    try { return JSON.parse(t); } catch (e) { return null; }
  }

  // Finds the character query for this account + name in the embedded state.
  // Returns { character, history } or null (for example after in-page navigation).
  function findCharacter(state, want) {
    const queries = (((state || {}).poe2State || {}).apollo || {}).graphqlV2;
    const list = (queries && queries.queries) || [];
    for (const q of list) {
      const key = q && q.queryKey;
      if (!Array.isArray(key) || key[0] !== "poe-2-live-build-character") continue;
      if (want && String(key[2]).toLowerCase() !== want.name.toLowerCase()) continue;
      const data = q.state && q.state.data;
      const parts = Array.isArray(data) ? data : [data];
      for (const d of parts) {
        const p = d && d.poe2 && d.poe2.profiles && d.poe2.profiles.userProfile && d.poe2.profiles.userProfile.profile;
        const pd = p && p.data;
        if (pd && pd.character && pd.character.build) return { character: pd.character, history: pd.history || [] };
      }
    }
    return null;
  }

  // "magnified-area-ii" -> "Magnified Area II"
  const SMALL = { of: 1, the: 1, and: 1, on: 1, to: 1, in: 1, a: 1 };
  function titleFromSlug(slug) {
    return String(slug || "").split("-").filter(Boolean).map((w, i) => {
      if (/^(i|ii|iii|iv|v|vi)$/.test(w)) return w.toUpperCase();
      if (i > 0 && SMALL[w]) return w;
      return w.charAt(0).toUpperCase() + w.slice(1);
    }).join(" ");
  }

  // Slot names follow the poe.ninja export so the builder's import reads them the same way.
  const SLOTS = [
    ["mainHand.set1", "Weapon"], ["offHand.set1", "Offhand"],
    ["mainHand.set2", "Weapon2"], ["offHand.set2", "Offhand2"],
    ["mainHand.set3", "Weapon3"], ["offHand.set3", "Offhand3"],
    ["helmet", "Helm"], ["body", "BodyArmour"], ["gloves", "Gloves"], ["boots", "Boots"],
    ["belt", "Belt"], ["amulet", "Amulet"], ["leftRing", "Ring"], ["rightRing", "Ring2"], ["extraRing", "Ring3"]
  ];
  const FLASKS = [["flask1", "Flask"], ["flask2", "Flask2"], ["charm1", "Charm"], ["charm2", "Charm2"], ["charm3", "Charm3"]];

  function pick(obj, path) {
    return path.split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : null), obj);
  }

  // Equipment entries in export order: [{ key, slot, entry }]
  function equipmentList(eq) {
    const out = [];
    SLOTS.concat(FLASKS).forEach(([path, slot]) => {
      const entry = pick(eq || {}, path);
      if (entry && entry.commonItem) out.push({ key: path, slot: slot, entry: entry, flask: FLASKS.some((f) => f[0] === path) });
    });
    return out;
  }

  // Trade search values the page carries for an item: { implicit: [n], explicit: [n] }.
  // The minimum of each stat filter is the item's own roll.
  function tradeValues(ci) {
    const out = { implicit: [], explicit: [] };
    let q = null;
    try { q = JSON.parse((ci.poe2TradeRequest && ci.poe2TradeRequest.query) || "null"); } catch (e) { q = null; }
    const groups = (q && q.query && q.query.stats) || [];
    groups.forEach((g) => (g.filters || []).forEach((f) => {
      const kind = String(f.id || "").split(".")[0];
      const v = f.value && typeof f.value.min === "number" ? f.value.min : null;
      if (v != null && out[kind]) out[kind].push(v);
    }));
    return out;
  }

  // "(21-26)% increased maximum Energy Shield" + roll 24 -> "24% increased maximum Energy Shield".
  // Only lines with a single range are filled. A roll is placed when it is the only unused one
  // that fits a line; repeated, so a line that fits one roll frees up the choice for the others.
  // Lines that stay ambiguous keep their range.
  const RANGE = /\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g;
  function rangeOf(line) {
    const ranges = line.match(RANGE) || [];
    if (ranges.length !== 1) return null;
    const m = /\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/.exec(ranges[0]);
    return { text: ranges[0], lo: Math.min(+m[1], +m[2]), hi: Math.max(+m[1], +m[2]) };
  }
  function fillRolls(lines, values) {
    const out = lines.slice();
    const used = {};
    const open = lines.map((l, i) => (rangeOf(l) ? i : -1)).filter((i) => i >= 0);
    let progress = true;
    while (progress) {
      progress = false;
      for (const li of open.slice()) {
        const r = rangeOf(lines[li]);
        const fits = [];
        values.forEach((v, i) => { if (!used[i] && v >= r.lo && v <= r.hi) fits.push(i); });
        const distinct = fits.map((i) => values[i]).filter((v, j, a) => a.indexOf(v) === j);
        if (distinct.length !== 1) continue;
        used[fits[0]] = true;
        out[li] = lines[li].replace(r.text, String(values[fits[0]]));
        open.splice(open.indexOf(li), 1);
        progress = true;
      }
    }
    return out;
  }

  function countFits(tip, tv) {
    if (!tip) return -1;
    let n = 0;
    ["implicit", "explicit"].forEach((k) => (tip[k] || []).forEach((l) => {
      const r = rangeOf(l.text);
      if (r && tv[k].some((v) => v >= r.lo && v <= r.hi)) n++;
    }));
    return n;
  }

  // Item -> the shape PoeCore.normalize makes from poe.ninja items.
  // tip: { implicit: [{text, tier}], explicit: [{text, tier}] } read from the page's tooltip, or null.
  function toItem(e, tip) {
    const ci = e.entry.commonItem;
    const nAffix = (ci.prefixes || []).length + (ci.suffixes || []).length;
    const rarity = ci.isUnique ? "Unique" : nAffix > 2 ? "Rare" : nAffix > 0 ? "Magic" : "Normal";
    const mods = {};
    const tv = tradeValues(ci);
    if (tip) {
      ["implicit", "explicit"].forEach((k) => {
        // Mobalytics repeats some implicit lines (charms) in the explicit list: drop those copies.
        const src = k === "explicit" ? (tip.explicit || []).filter((l) => !(tip.implicit || []).some((i) => i.text === l.text)) : tip[k] || [];
        const filled = fillRolls(src.map((l) => l.text), tv[k]);
        const lines = src.map((l, i) => filled[i] + (l.tier ? " (" + l.tier + ")" : ""));
        if (lines.length) mods[k] = lines;
      });
    } else {
      // No tooltip on screen (for example weapon set 2 not shown): keep Mobalytics' mod ids.
      const ids = (ci.prefixes || []).concat(ci.suffixes || []).map((a) => a && a.slug).filter(Boolean);
      if (ids.length) mods.explicit = ["Mod ids (text not shown on the page): " + ids.join(", ")];
    }
    const runeNames = (e.entry.runes || []).map((r) => r && r.slug).filter(Boolean).map(titleFromSlug);
    const runeLines = tip && tip.rune ? tip.rune.map((l) => l.text) : [];
    if (runeLines.length || runeNames.length) mods.rune = runeLines.length ? runeLines : runeNames;
    if (e.entry.anointment) {
      const a = e.entry.anointment;
      mods.enchant = [typeof a === "string" ? a : a.name || titleFromSlug(a.slug)];
    }
    const stat = (name) => ((ci.stats || []).find((s) => s && s.name === name) || {}).value;
    return {
      slot: e.slot,
      name: ci.isUnique ? ci.name : "",
      base: ci.isUnique ? (tip && tip.base) || titleFromSlug(ci.itemClassSlug) : ci.name,
      rarity: rarity,
      corrupted: false,
      ilvl: Number(stat("Item Level")) || null,
      properties: [],
      mods: mods
    };
  }

  function nodeIds(tree) {
    return ((tree && tree.selectedSlugs) || []).map((s) => String(s).replace(/^node-/, "")).filter((s) => /^\d+$/.test(s));
  }

  // Keystone names from the bundled tree data (PoeTree), if loaded.
  function keystonesOf(ids) {
    const all = typeof PoeTree !== "undefined" ? PoeTree : null;
    if (!all) return [];
    const vers = Object.keys(all).sort();
    const t = all[vers[vers.length - 1]] || {};
    return ids.map((id) => t[id]).filter((n) => n && n[1] === "K").map((n) => n[0]);
  }

  // Embedded character + tooltips -> the v2 character object PoeCore.characterMarkdown renders.
  function toCharacter(found, want, tips, pageUrl) {
    const ch = found.character;
    const b = ch.build || {};
    const pt = b.passiveTree || {};
    const main = nodeIds(pt.mainTree), set1 = nodeIds(pt.set1Tree), set2 = nodeIds(pt.set2Tree), asc = nodeIds(pt.ascendancyTree);
    const ids = main.concat(set1, set2, asc).filter((v, i, a) => a.indexOf(v) === i);
    const gems = ((b.skillGems || {}).gems || []).map((g) => ({
      actives: [{ name: (g.activeSkill && g.activeSkill.name) || titleFromSlug(g.activeSkill && g.activeSkill.gemSlug), level: (g.activeSkill && g.activeSkill.level) || 0, quality: 0 }],
      supports: (g.subSkills || []).filter((s) => s && s.gemType === "SUPPORT").map((s) => titleFromSlug(s.gemSlug)),
      dps: []
    }));
    const eq = equipmentList(b.equipment);
    const items = eq.map((e) => toItem(e, tips ? tips[e.key] : null));
    const cls = ch.class || {};
    const last = (found.history || [])[0];
    const nul = { value: null, over: null, max: null };
    return {
      v: 2,
      source: "Mobalytics",
      name: want.name,
      account: want.account,
      league: ch.league || null,
      class: cls.ascendancy || cls.name || null,
      level: ch.level || null,
      updated: last && last.date ? last.date : null,
      pageUrl: pageUrl || null,
      capturedAt: new Date().toISOString(),
      mainDps: null,
      stats: {
        ehp: null, life: null, energyShield: null, mana: null, spirit: null, ward: null, armour: null, evasion: null,
        physReduction: null, movementSpeed: null, blockChance: null, str: null, dex: null, int: null,
        res: { fire: nul, cold: nul, lightning: nul, chaos: nul },
        maxHit: { physical: null, fire: null, cold: null, lightning: null, chaos: null },
        esRecharge: null, manaRegen: null, charges: {}, itemRarity: null
      },
      skills: gems,
      items: items.filter((it, i) => !eq[i].flask),
      flasks: items.filter((it, i) => eq[i].flask),
      jewels: [],
      keystones: keystonesOf(ids),
      passives: { ids: ids, named: null, counts: { passives: main.length + set1.length + set2.length, ascendancy: asc.length }, tree: "Mobalytics (tree version not given)" }
    };
  }

  return { pageCharacter, parseStateText, findCharacter, titleFromSlug, equipmentList, tradeValues, fillRolls, countFits, toItem, toCharacter };
})();

if (typeof module !== "undefined" && module.exports) module.exports = PoeMoba;

// ---------- page part: panel, tooltips, clipboard ----------
(() => {
  if (typeof document === "undefined" || typeof location === "undefined") return;
  const api = globalThis.browser || globalThis.chrome;
  const VERSION = "v" + ((api && api.runtime && api.runtime.getManifest && api.runtime.getManifest().version) || "");
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function readState() {
    const s = Array.from(document.scripts).find((x) => (x.textContent || "").indexOf("window.__PRELOADED_STATE__=") === 0);
    return s ? PoeMoba.parseStateText(s.textContent) : null;
  }

  function hover(el, on) {
    const names = on ? ["pointerover", "pointerenter", "mouseover", "mouseenter", "mousemove"] : ["pointerout", "pointerleave", "mouseout", "mouseleave"];
    names.forEach((n) => el.dispatchEvent(new MouseEvent(n, { bubbles: true, view: window })));
  }

  // Tooltip root: the box that shows the item name and is not inside the equipment grid.
  function findTooltip(name, img) {
    const ps = Array.from(document.querySelectorAll("p")).filter((p) => p.textContent.trim() === name);
    for (const p of ps) {
      let el = p;
      for (let i = 0; i < 8 && el && el !== document.body; i++) {
        el = el.parentElement;
        if (el && el.contains(p) && !el.contains(img) && /Find on PoE2 Trade/.test(el.textContent)) return el;
      }
    }
    return null;
  }

  // Mod lines from a tooltip: spans whose own text is the line, with an optional tier tag (P5, S3).
  // Each line sits in its own row; rows are grouped by their parent. Rows with an icon are rune
  // effects. Of the other groups, with two or more the first is the implicit one.
  function readTooltip(root) {
    const groups = [];
    root.querySelectorAll("span").forEach((sp) => {
      const own = Array.from(sp.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim();
      if (!own || sp.closest("p, button, a")) return;
      if (/^[PS]\d+$/.test(own)) return;
      const tagEl = Array.from(sp.children).find((c) => /^[PS]\d+$/.test(c.textContent.trim()));
      const row = sp.closest("div");
      const box = row && row.parentElement;
      const rune = !!(row && row.querySelector("img"));
      let g = groups.find((x) => x.box === box);
      if (!g) { g = { box: box, rune: rune, lines: [] }; groups.push(g); }
      g.lines.push({ text: own, tier: tagEl ? tagEl.textContent.trim() : null });
    });
    const heads = Array.from(root.querySelectorAll("p")).slice(0, 2).map((p) => p.textContent.trim());
    const runes = groups.filter((g) => g.rune).reduce((a, g) => a.concat(g.lines), []);
    const rest = groups.filter((g) => !g.rune);
    if (!runes.length && !rest.length) return null;
    return {
      base: heads[1] || null,
      rune: runes,
      implicit: rest.length > 1 ? rest[0].lines : [],
      explicit: (rest.length > 1 ? rest.slice(1) : rest).reduce((a, g) => a.concat(g.lines), [])
    };
  }

  async function tooltipFor(img, name) {
    hover(img, true);
    let tip = null;
    for (let i = 0; i < 12 && !tip; i++) {
      await sleep(100);
      const root = findTooltip(name, img);
      if (root) tip = readTooltip(root);
    }
    hover(img, false);
    await sleep(60);
    return tip;
  }

  // Hovers each item shown on the page once and reads its tooltip. Items that share an icon
  // (two of the same ring base) are matched to the tooltip whose ranges fit their rolls best.
  async function readTooltips(found) {
    const eq = PoeMoba.equipmentList((found.character.build || {}).equipment);
    const tips = {};
    const byIcon = {};
    eq.forEach((e) => { const u = e.entry.commonItem.iconURL; (byIcon[u] = byIcon[u] || []).push(e); });
    for (const url of Object.keys(byIcon)) {
      const imgs = Array.from(document.querySelectorAll("img")).filter((i) => i.getAttribute("src") === url);
      const entries = byIcon[url];
      const read = [];
      for (const img of imgs.slice(0, 4)) read.push(await tooltipFor(img, entries[0].entry.commonItem.name));
      const taken = {};
      entries.forEach((e) => {
        const tv = PoeMoba.tradeValues(e.entry.commonItem);
        let best = -1, bestScore = -1;
        read.forEach((t, i) => {
          if (taken[i] || !t) return;
          const sc = PoeMoba.countFits(t, tv);
          if (sc > bestScore) { best = i; bestScore = sc; }
        });
        if (best >= 0) { taken[best] = true; tips[e.key] = read[best]; }
      });
    }
    return tips;
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    }
  }

  // ---------- panel ----------
  let panel = null;
  let msgTimer = null;
  let busy = false;

  function flash(text, keep) {
    if (!panel) return;
    const el = panel.querySelector(".poe-md-msg");
    el.textContent = text;
    el.style.display = "block";
    clearTimeout(msgTimer);
    if (!keep) msgTimer = setTimeout(() => { el.style.display = "none"; }, 5000);
  }

  function refresh() {
    if (!panel) return;
    const want = PoeMoba.pageCharacter(location.pathname);
    panel.style.display = want ? "" : "none";
    panel.querySelector(".poe-md-char").textContent = want ? want.name : "";
    panel.querySelector('button[data-act="copy"]').disabled = !want || busy;
  }

  async function copy() {
    const want = PoeMoba.pageCharacter(location.pathname);
    if (!want || busy) return;
    const found = PoeMoba.findCharacter(readState(), want);
    if (!found) return flash("This character's data is not on the page. Reload the page (F5) and click again.");
    busy = true;
    refresh();
    flash("Reading item tooltips…", true);
    try {
      const tips = await readTooltips(found);
      const c = PoeMoba.toCharacter(found, want, tips, location.href);
      const ok = await copyText(PoeCore.characterMarkdown(c));
      const missing = PoeMoba.equipmentList(found.character.build.equipment).filter((e) => !tips[e.key]).length;
      flash(ok ? "Markdown copied" + (missing ? " (" + missing + " items without mod text: show weapon set 2 and copy again)" : "") : "Copy failed");
    } catch (err) {
      flash("Copy failed: " + String(err));
    } finally {
      busy = false;
      refresh();
    }
  }

  function buildPanel() {
    if (document.getElementById("poe-md-panel")) return;
    panel = document.createElement("div");
    panel.id = "poe-md-panel";
    const el = (tag, cls, text) => {
      const n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text != null) n.textContent = text;
      return n;
    };
    const btn = (act, text, cls, title) => {
      const b = el("button", cls, text);
      b.type = "button";
      b.setAttribute("data-act", act);
      if (title) b.title = title;
      return b;
    };
    const head = el("div", "poe-md-head");
    head.append(el("span", "poe-md-title", "Build Compare " + VERSION), btn("toggle", "–", "poe-md-min", "Minimize"));
    const body = el("div", "poe-md-body");
    body.append(
      el("div", "poe-md-char"),
      btn("copy", "Copy as Markdown", "", "Reads this page only, when you click, and copies the character for the builder's import"),
      el("div", "poe-md-msg"),
      el("div", "poe-md-status", "Manual personal use only. Reads this page when you click; sends nothing.")
    );
    panel.append(head, body);
    panel.addEventListener("click", (ev) => {
      const b = ev.target.closest && ev.target.closest("button");
      if (!b) return;
      const a = b.getAttribute("data-act");
      if (a === "toggle") { panel.classList.toggle("poe-md-collapsed"); return; }
      if (a === "copy") copy();
    });
    document.body.appendChild(panel);
    refresh();
  }

  PoeMoba.page = { readState: readState, readTooltips: readTooltips }; // for testing in the console

  // Mobalytics is a single-page app: show or hide the panel when the URL changes.
  let lastUrl = location.href;
  setInterval(() => { if (location.href !== lastUrl) { lastUrl = location.href; refresh(); } }, 800);

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", buildPanel);
  else buildPanel();
})();
