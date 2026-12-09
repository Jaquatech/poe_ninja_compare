(() => {
  const api = globalThis.browser || globalThis.chrome;
  let A = null, B = null, md = "";

  // Element helper: builds DOM nodes, never parses HTML strings
  // (AMO flags innerHTML assignments as unsafe).
  const el = (tag, cls) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    return n;
  };
  // Appends text to parent, turning **bold** into <strong>.
  function inline(parent, s) {
    String(s).split(/\*\*(.+?)\*\*/).forEach((part, i) => {
      if (!part) return;
      if (i % 2) { const b = el("strong"); b.textContent = part; parent.appendChild(b); }
      else parent.appendChild(document.createTextNode(part));
    });
    return parent;
  }

  // Small markdown renderer for the output of PoeCore (headings, lists, tables, bold).
  function render(text) {
    const lines = text.split("\n");
    const out = document.createDocumentFragment();
    let i = 0;
    let section = "";
    while (i < lines.length) {
      const l = lines[i];
      let m;
      if ((m = l.match(/^(#{1,3}) (.*)$/))) {
        out.appendChild(inline(el("h" + m[1].length), m[2]));
        i++; continue;
      }
      if (l.startsWith("|")) {
        const rows = [];
        while (i < lines.length && lines[i].startsWith("|")) { rows.push(lines[i]); i++; }
        const cells = (r) => r.replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
        const table = el("table");
        const thead = table.appendChild(el("thead")).appendChild(el("tr"));
        cells(rows[0]).forEach((c) => thead.appendChild(inline(el("th"), c)));
        const tbody = table.appendChild(el("tbody"));
        rows.slice(2).forEach((r) => {
          const tr = tbody.appendChild(el("tr"));
          cells(r).forEach((c) => {
            const cls = /^\+/.test(c) ? "pos" : /^-\d/.test(c) ? "neg" : "";
            tr.appendChild(inline(el("td", cls), c));
          });
        });
        out.appendChild(table);
        continue;
      }
      if (/^\s*- /.test(l)) {
        const top = el("ul");
        let cur = top;
        let lastLi = null;
        let depth = 0;
        while (i < lines.length && /^\s*- /.test(lines[i])) {
          const d = lines[i].match(/^\s*/)[0].length >= 2 ? 1 : 0;
          if (d > depth) { const sub = el("ul"); (lastLi || top).appendChild(sub); cur = sub; }
          if (d < depth) cur = top;
          depth = d;
          const t = lines[i].replace(/^\s*- /, "");
          if (d === 0) section = t;
          const cls = d === 1 && /only theirs|theirs has/i.test(section) ? "theirs"
            : d === 1 && /only mine|mine has/i.test(section) ? "mine"
            : /^.*only theirs/i.test(t) ? "theirs" : "";
          const li = inline(el("li", cls), t);
          cur.appendChild(li);
          if (d === 0) lastLi = li;
          i++;
        }
        out.appendChild(top);
        continue;
      }
      if (l.trim()) out.appendChild(inline(el("p"), l));
      i++;
    }
    return out;
  }

  function show() {
    const out = document.getElementById("out");
    if (!A || !B) {
      out.replaceChildren(inline(el("p"), "Set your own character with **Set as mine**, then open another character and click **Compare with mine**."));
      return;
    }
    md = PoeCore.compareMarkdown(A, B);
    document.getElementById("title").textContent = A.name + " vs " + B.name;
    document.title = A.name + " vs " + B.name;
    out.replaceChildren(render(md));
    treeDrawn = false;
    if (currentTab === "tree") drawTree();
  }

  // ---------- tabs ----------
  let currentTab = "text";
  let treeDrawn = false;
  function drawTree() {
    if (treeDrawn || !A || !B) return;
    TreeView.render(document.getElementById("tree"), A, B);
    treeDrawn = true;
  }
  document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => {
    currentTab = t.getAttribute("data-tab");
    document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("active", x === t));
    document.getElementById("out").hidden = currentTab !== "text";
    document.getElementById("tree").hidden = currentTab !== "tree";
    if (currentTab === "tree") drawTree();
  }));

  function msg(t) {
    const el = document.getElementById("msg");
    el.textContent = t;
    setTimeout(() => { el.textContent = ""; }, 3000);
  }

  document.getElementById("copy").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(md); msg("Copied"); } catch (e) { msg("Copy failed"); }
  });
  document.getElementById("download").addEventListener("click", () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([md], { type: "text/markdown" }));
    a.download = "compare-" + A.name + "-vs-" + B.name + ".md";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  document.getElementById("swap").addEventListener("click", () => { const t = A; A = B; B = t; show(); });

  api.storage.local.get(["mine", "theirs"]).then((s) => {
    A = s.mine || null;
    B = s.theirs || null;
    show();
  });
})();
