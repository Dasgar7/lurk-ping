// Stable proxy for GNX Smith.
// The Smith model server on Colab moves to a new tunnel URL often.
// This proxy always answers on one fixed address and forwards every
// request to whatever URL is in serve/url.json on Hugging Face.
import http from "node:http";

const PORT = process.env.PORT || 10000;
const HF_TOKEN = process.env.HF_TOKEN || "";
const URL_JSON =
  "https://huggingface.co/genex-zen/gnx-smith-3b/resolve/main/serve/url.json";
const CACHE_MS = 20000;

let cached = { url: null, at: 0 };

async function smithUrl() {
  const now = Date.now();
  if (cached.url && now - cached.at < CACHE_MS) return cached.url;
  const res = await fetch(`${URL_JSON}?t=${now}`, {
    headers: HF_TOKEN ? { Authorization: `Bearer ${HF_TOKEN}` } : {},
  });
  if (!res.ok) throw new Error(`url.json ${res.status}`);
  const body = await res.json();
  if (!body || !body.url) throw new Error("url.json has no url");
  cached = { url: String(body.url).replace(/\/$/, ""), at: now };
  return cached.url;
}

function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/proxy-status") {
    try {
      const url = await smithUrl();
      return send(res, 200, { ok: true, target: url, cachedAt: cached.at });
    } catch (err) {
      return send(res, 503, { ok: false, error: String(err.message) });
    }
  }

  let target;
  try {
    target = await smithUrl();
  } catch (err) {
    return send(res, 502, { error: `smith url unavailable: ${err.message}` });
  }

  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) {
    if (["host", "connection", "content-length"].includes(k)) continue;
    headers[k] = v;
  }

  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;

  try {
    let upstream;
    try {
      upstream = await fetch(target + req.url, {
        method: req.method,
        headers,
        body,
      });
    } catch (err) {
      // The tunnel moved under us: drop the cache and try the new address once.
      cached = { url: null, at: 0 };
      target = await smithUrl();
      upstream = await fetch(target + req.url, {
        method: req.method,
        headers,
        body,
      });
    }
    const out = {};
    upstream.headers.forEach((v, k) => {
      if (["content-encoding", "transfer-encoding", "connection"].includes(k))
        return;
      out[k] = v;
    });
    res.writeHead(upstream.status, out);
    if (!upstream.body) return res.end();
    const reader = upstream.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(Buffer.from(value));
    }
    res.end();
  } catch (err) {
    if (!res.headersSent) return send(res, 502, { error: String(err.message) });
    res.end();
  }
});

server.listen(PORT, () => {
  console.log(`smith proxy on ${PORT}`);
});
