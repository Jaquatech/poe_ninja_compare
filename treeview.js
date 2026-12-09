// Passive tree overlay for the compare page: both builds on one tree.
// Needs tree-*-layout.js (positions, edges) and tree-*.js (names, stats).
var TreeView = (function () {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";
  const R = { S: 38, T: 38, J: 70, N: 75, K: 110 };

  function pickVersion(c) {
    const m = String((c.passives && c.passives.tree) || "").match(/(\d+\.\d+)/);
    const want = m ? m[1] : null;
    if (want && PoeTreeLayout[want] && PoeTree[want]) return want;
    const v = Object.keys(PoeTreeLayout).filter((k) => PoeTree[k]).sort();
    return v[v.length - 1] || null;
  }

  // DOM helpers: everything is built with createElement(NS) + textContent,
  // never by assigning HTML strings (AMO "unsafe assignment to innerHTML").
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function svgEl(tag, attrs) {
    const n = document.createElementNS(NS, tag);
    Object.keys(attrs).forEach((k) => n.setAttribute(k, attrs[k]));
    return n;
  }

  function render(root, A, B) {
    root.replaceChildren();
    const ver = pickVersion(A);
    if (!ver) { root.textContent = "No tree layout data available."; return; }
    const L = PoeTreeLayout[ver], T = PoeTree[ver];
    const setA = new Set(A.passives.ids.map(String));
    const setB = new Set(B.passives.ids.map(String));
    const state = (id) => (setA.has(id) ? (setB.has(id) ? "both" : "mine") : setB.has(id) ? "theirs" : "none");

    // Toolbar + legend
    const bar = document.createElement("div");
    bar.className = "tv-bar";
    const count = { both: 0, mine: 0, theirs: 0 };
    Object.keys(L.pos).forEach((id) => { if (!L.asc[id]) { const s = state(id); if (count[s] != null) count[s]++; } });
    const check = (id, text) => {
      const lab = el("label");
      const cb = el("input");
      cb.type = "checkbox";
      cb.id = id;
      lab.append(cb, " " + text);
      return lab;
    };
    const fitBtn = el("button", "secondary", "Fit");
    fitBtn.type = "button";
    fitBtn.id = "tv-fit";
    bar.append(
      el("span", "tv-key tv-mine", "● Only mine (" + count.mine + ")"),
      el("span", "tv-key tv-theirs", "● Only theirs (" + count.theirs + ")"),
      el("span", "tv-key tv-both", "● Both (" + count.both + ")"),
      check("tv-diff", "Differences only"),
      check("tv-names", "Notable names"),
      fitBtn,
      el("span", "tv-hint", "Scroll to zoom, drag to move. Ascendancy is in the comparison text.")
    );
    root.appendChild(bar);

    const wrap = document.createElement("div");
    wrap.className = "tv-wrap";
    root.appendChild(wrap);
    const tip = document.createElement("div");
    tip.className = "tv-tip";
    wrap.appendChild(tip);

    // Build SVG nodes directly (~10k elements, appended once via groups)
    const svg = svgEl("svg", { class: "tv-svg" });
    const gEdges = svgEl("g", { class: "tv-edges" });
    const gNodes = svgEl("g", { class: "tv-nodes" });
    const gLabels = svgEl("g", { class: "tv-labels" });
    L.edges.forEach((e) => {
      const a = String(e[0]), b = String(e[1]);
      if (L.asc[a] || L.asc[b]) return;
      const pa = L.pos[a], pb = L.pos[b];
      const sa = state(a), sb = state(b);
      let cls = "none";
      if (sa !== "none" && sb !== "none") {
        if (sa === sb) cls = sa;
        else if (sa === "both" || sb === "both") cls = sa === "both" ? sb : sa;
        else cls = "none";
      }
      gEdges.appendChild(svgEl("line", { class: "e-" + cls, x1: pa[0], y1: pa[1], x2: pb[0], y2: pb[1] }));
    });
    Object.keys(L.pos).forEach((id) => {
      if (L.asc[id]) return;
      const p = L.pos[id];
      const info = T[id];
      const type = info ? info[1] : "S";
      const s = state(id);
      const r = (R[type] || 38) * (s === "none" ? 0.8 : 1.15);
      gNodes.appendChild(svgEl("circle", { class: "n-" + s + " t-" + type, "data-id": id, cx: p[0], cy: p[1], r: r }));
      if (info && (type === "N" || type === "K") && s !== "none") {
        const label = svgEl("text", { class: "l-" + s, x: p[0], y: p[1] - r - 30 });
        label.textContent = info[0];
        gLabels.appendChild(label);
      }
    });
    svg.append(gEdges, gNodes, gLabels);
    wrap.appendChild(svg);

    // ---- view box, zoom, pan ----
    let vb = [0, 0, 1, 1];
    const apply = () => svg.setAttribute("viewBox", vb.join(" "));
    function fit() {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      Object.keys(L.pos).forEach((id) => {
        if (L.asc[id] || state(id) === "none") return;
        const p = L.pos[id];
        x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]);
      });
      if (!isFinite(x0)) { x0 = -12000; y0 = -12000; x1 = 12000; y1 = 12000; }
      const pad = 900;
      let w = x1 - x0 + pad * 2, h = y1 - y0 + pad * 2;
      const rect = wrap.getBoundingClientRect();
      const aspect = rect.width / Math.max(rect.height, 1);
      if (w / h < aspect) { const nw = h * aspect; x0 -= (nw - w) / 2; w = nw; } else { const nh = w / aspect; y0 -= (nh - h) / 2; h = nh; }
      vb = [x0 - pad, y0 - pad, w, h];
      apply();
    }
    const toTree = (cx, cy) => {
      const r = svg.getBoundingClientRect();
      return [vb[0] + ((cx - r.left) / r.width) * vb[2], vb[1] + ((cy - r.top) / r.height) * vb[3]];
    };
    svg.addEventListener("wheel", (ev) => {
      ev.preventDefault();
      const f = ev.deltaY > 0 ? 1.15 : 1 / 1.15;
      const p = toTree(ev.clientX, ev.clientY);
      vb = [p[0] - (p[0] - vb[0]) * f, p[1] - (p[1] - vb[1]) * f, vb[2] * f, vb[3] * f];
      apply();
    }, { passive: false });
    let drag = null;
    svg.addEventListener("pointerdown", (ev) => { drag = { x: ev.clientX, y: ev.clientY, vb: vb.slice() }; svg.setPointerCapture(ev.pointerId); svg.classList.add("dragging"); });
    svg.addEventListener("pointermove", (ev) => {
      if (drag) {
        const r = svg.getBoundingClientRect();
        vb[0] = drag.vb[0] - ((ev.clientX - drag.x) / r.width) * vb[2];
        vb[1] = drag.vb[1] - ((ev.clientY - drag.y) / r.height) * vb[3];
        apply();
        return;
      }
      const t = ev.target;
      const id = t && t.getAttribute && t.getAttribute("data-id");
      if (!id) { tip.style.display = "none"; return; }
      const info = T[id];
      const s = state(id);
      const label = { both: "Both", mine: "Only mine", theirs: "Only theirs", none: "Not allocated" }[s];
      const typeName = { K: "Keystone", N: "Notable", J: "Jewel socket", T: "Attribute", S: "Small" }[info ? info[1] : "S"] || "";
      tip.replaceChildren(
        el("strong", "", info ? info[0] : "#" + id), " ",
        el("span", "tv-type", typeName),
        el("div", "tv-state tv-" + s, label)
      );
      if (info && info[2].length) {
        const ul = el("ul");
        info[2].forEach((x) => ul.appendChild(el("li", "", x)));
        tip.appendChild(ul);
      }
      const wr = wrap.getBoundingClientRect();
      let x = ev.clientX - wr.left + 14, y = ev.clientY - wr.top + 14;
      tip.style.display = "block";
      if (x + tip.offsetWidth > wr.width) x = ev.clientX - wr.left - tip.offsetWidth - 14;
      if (y + tip.offsetHeight > wr.height) y = ev.clientY - wr.top - tip.offsetHeight - 14;
      tip.style.left = x + "px";
      tip.style.top = y + "px";
    });
    const endDrag = () => { drag = null; svg.classList.remove("dragging"); };
    svg.addEventListener("pointerup", endDrag);
    svg.addEventListener("pointercancel", endDrag);
    svg.addEventListener("pointerleave", () => { tip.style.display = "none"; });

    bar.querySelector("#tv-fit").addEventListener("click", fit);
    bar.querySelector("#tv-diff").addEventListener("change", (ev) => svg.classList.toggle("diff-only", ev.target.checked));
    bar.querySelector("#tv-names").addEventListener("change", (ev) => svg.classList.toggle("show-names", ev.target.checked));

    fit();
    return { fit: fit };
  }

  return { render: render };
})();
