(() => {
  "use strict";

  const SHELL_CACHE = "game-deck-shell-v18";
  const MEDIA_CACHE = "game-deck-media-v2";
  const FONT_CACHE = "game-deck-fonts-v1";

  const SHELL_ASSETS = [
    "./",
    "./index.html",
    "./styles.css?v=18",
    "./tracks.js?v=18",
    "./app.js?v=18"
  ];

  self.addEventListener("install", (event) => {
    event.waitUntil(
      caches
        .open(SHELL_CACHE)
        .then((cache) => cache.addAll(SHELL_ASSETS))
        .then(() => self.skipWaiting())
    );
  });

  self.addEventListener("activate", (event) => {
    const keep = new Set([SHELL_CACHE, MEDIA_CACHE, FONT_CACHE]);
    event.waitUntil(
      caches
        .keys()
        .then((keys) =>
          Promise.all(keys.filter((k) => !keep.has(k)).map((k) => caches.delete(k)))
        )
        .then(() => self.clients.claim())
    );
  });

  function buildPartialResponse(fullBuffer, rangeHeader, contentType) {
    const total = fullBuffer.byteLength;
    const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if (!match) {
      return new Response(fullBuffer, {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Content-Length": String(total),
          "Accept-Ranges": "bytes"
        }
      });
    }

    let start = match[1] === "" ? 0 : Number(match[1]);
    let end = match[2] === "" ? total - 1 : Number(match[2]);

    if (match[1] === "" && match[2] !== "") {
      // Suffix byte range: bytes=-500
      const suffix = Number(match[2]);
      start = Math.max(0, total - suffix);
      end = total - 1;
    }

    start = Math.max(0, Math.min(start, total - 1));
    end = Math.max(start, Math.min(end, total - 1));
    const sliced = fullBuffer.slice(start, end + 1);

    return new Response(sliced, {
      status: 206,
      statusText: "Partial Content",
      headers: {
        "Content-Type": contentType,
        "Content-Range": `bytes ${start}-${end}/${total}`,
        "Content-Length": String(sliced.byteLength),
        "Accept-Ranges": "bytes"
      }
    });
  }

  function fetchWithTimeout(request, timeoutMs) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("timeout")), timeoutMs);
      fetch(request)
        .then((res) => {
          clearTimeout(timer);
          resolve(res);
        })
        .catch((err) => {
          clearTimeout(timer);
          reject(err);
        });
    });
  }

  self.addEventListener("fetch", (event) => {
    const req = event.request;
    if (req.method !== "GET") return;

    const url = new URL(req.url);
    if (url.protocol !== "http:" && url.protocol !== "https:") return;

    // Font CSS & font files (stale-while-revalidate)
    if (
      url.hostname === "fonts.googleapis.com" ||
      url.hostname === "fonts.gstatic.com"
    ) {
      event.respondWith(
        caches.open(FONT_CACHE).then(async (cache) => {
          const cached = await cache.match(req);
          const networkPromise = fetch(req)
            .then((res) => {
              if (res && res.ok) cache.put(req, res.clone());
              return res;
            })
            .catch(() => null);
          return cached || (await networkPromise) || new Response("", { status: 504 });
        })
      );
      return;
    }

    if (url.origin !== self.location.origin) return;

    // Audio & Covers: serve cached instantly (with proper 206 Range support for seeking)
    if (
      url.pathname.includes("/Full_Audio/") ||
      url.pathname.includes("/covers/")
    ) {
      const rangeHeader = req.headers.get("range");
      if (rangeHeader) {
        event.respondWith(
          caches.open(MEDIA_CACHE).then(async (cache) => {
            const cached =
              (await cache.match(url.href)) ||
              (await cache.match(url.pathname, { ignoreSearch: true }));
            if (cached) {
              const buf = await cached.arrayBuffer();
              const type =
                cached.headers.get("Content-Type") ||
                (url.pathname.endsWith(".mp3") ? "audio/mpeg" : "image/jpeg");
              return buildPartialResponse(buf, rangeHeader, type);
            }
            return fetch(req);
          })
        );
        return;
      }

      event.respondWith(
        caches.open(MEDIA_CACHE).then(async (cache) => {
          const cached =
            (await cache.match(req)) || (await cache.match(url.href));
          if (cached) return cached;
          const res = await fetch(req);
          if (res && res.ok && res.status === 200) {
            cache.put(req, res.clone());
          }
          return res;
        })
      );
      return;
    }

    // Document navigations: try fast network (1.8s timeout), fallback cleanly to cached app shell
    if (
      req.mode === "navigate" ||
      url.pathname === "/" ||
      url.pathname.endsWith("/index.html")
    ) {
      event.respondWith(
        (async () => {
          try {
            const netRes = await fetchWithTimeout(req, 1800);
            if (netRes && netRes.ok) {
              const cache = await caches.open(SHELL_CACHE);
              cache.put("./index.html", netRes.clone());
            }
            return netRes;
          } catch {
            const cache = await caches.open(SHELL_CACHE);
            return (
              (await cache.match("./index.html")) ||
              (await cache.match("./")) ||
              new Response("Offline", { status: 503 })
            );
          }
        })()
      );
      return;
    }

    // Core shell assets (cache-first, then network)
    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const res = await fetch(req);
        if (res && res.ok && res.status === 200) {
          cache.put(req, res.clone());
        }
        return res;
      })
    );
  });
})();

