// Runs in the page's own context. Copies API responses the page itself
// requests - it never makes requests of its own.
(() => {
  if (window.__poeMdHook) return;
  window.__poeMdHook = true;

  const MAX_BINARY = 5 * 1024 * 1024;
  // poe.ninja API responses, plus passive tree data (for node names)
  const isApi = (url) => typeof url === "string" &&
    (url.indexOf("/api/") !== -1 || /passive-?tree|skilltree|\/tree\b|PassiveTree/i.test(url));
  const post = (entry) => {
    entry.capturedAt = new Date().toISOString();
    // Sent as a string: Firefox wraps page objects, a string arrives as a plain value.
    window.postMessage({ source: "poe-md-hook", json: JSON.stringify(entry) }, "*");
  };

  const toB64 = (buf) => {
    const bytes = new Uint8Array(buf);
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(s);
  };

  const isText = (ct) => /json|text|javascript|xml/i.test(ct || "");

  // fetch
  const origFetch = window.fetch;
  window.fetch = async function (...args) {
    const res = await origFetch.apply(this, args);
    try {
      const req = args[0];
      const url = res.url || (req && req.url) || String(req);
      if (isApi(url)) {
        const ct = res.headers.get("content-type") || "";
        const clone = res.clone();
        if (isText(ct)) {
          clone.text().then((t) => post({ via: "fetch", url, status: res.status, contentType: ct, body: t })).catch(() => {});
        } else {
          clone.arrayBuffer().then((b) => post({
            via: "fetch", url, status: res.status, contentType: ct, body: null,
            bytes: b.byteLength, base64: b.byteLength <= MAX_BINARY ? toB64(b) : null
          })).catch(() => {});
        }
      }
    } catch (e) { /* never break the page */ }
    return res;
  };

  // XMLHttpRequest
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__poeMdUrl = url;
    return origOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (...a) {
    this.addEventListener("load", () => {
      try {
        const url = this.responseURL || String(this.__poeMdUrl);
        if (!isApi(url)) return;
        const ct = this.getResponseHeader("content-type") || "";
        const entry = { via: "xhr", url, status: this.status, contentType: ct, body: null };
        if (this.responseType === "" || this.responseType === "text") {
          entry.body = this.responseText;
        } else if (this.responseType === "json") {
          entry.body = JSON.stringify(this.response);
        } else if (this.response instanceof ArrayBuffer) {
          entry.bytes = this.response.byteLength;
          entry.base64 = entry.bytes <= MAX_BINARY ? toB64(this.response) : null;
        }
        post(entry);
      } catch (e) { /* ignore */ }
    });
    return origSend.apply(this, a);
  };
})();
