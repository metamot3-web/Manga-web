const express = require("express");
const path = require("path");
const agg = require("./aggregator");

const app = express();
const PORT = process.env.PORT || 3000;
const UA = "KomikuNesia-Aggregator/4.0 (https://github.com/metamot3-web/Manga-web)";

const cache = new Map();
const CACHE_TTL = 8 * 60 * 1000;

function getCache(key) {
  const item = cache.get(key);
  if (!item) return null;
  if (Date.now() - item.t > CACHE_TTL) { cache.delete(key); return null; }
  return item.v;
}

function setCache(key, val) {
  if (cache.size > 150) cache.clear();
  cache.set(key, { v: val, t: Date.now() });
}

function pickTitle(titles = {}) {
  return titles.id || titles.en || titles["ja-ro"] || Object.values(titles)[0] || "Tanpa Judul";
}

function pickDesc(descs = {}) {
  return descs.id || descs.en || Object.values(descs)[0] || "";
}

function getAllTitles(item) {
  const t = (item.attributes && item.attributes.title) || {};
  const alt = (item.attributes && item.attributes.altTitles) || [];
  const list = Object.values(t);
  for (const a of alt) list.push(...Object.values(a || {}));
  return list.filter(Boolean);
}

function shapeManga(item) {
  const rels = item.relationships || [];
  const coverRel = rels.find((r) => r.type === "cover_art");
  const authorRel = rels.find((r) => r.type === "author");
  const fileName = coverRel && coverRel.attributes ? coverRel.attributes.fileName : "";
  const cover = fileName ? "https://uploads.mangadex.org/covers/" + item.id + "/" + fileName + ".512.jpg" : "";

  return {
    id: item.id,
    title: pickTitle(item.attributes && item.attributes.title),
    description: pickDesc(item.attributes && item.attributes.description),
    status: (item.attributes && item.attributes.status) || "unknown",
    year: (item.attributes && item.attributes.year) || null,
    author: (authorRel && authorRel.attributes && authorRel.attributes.name) || "",
    cover,
    tags: ((item.attributes && item.attributes.tags) || []).map((t) => ({
      id: t.id,
      name: (t.attributes && t.attributes.name && (t.attributes.name.en || Object.values(t.attributes.name)[0])) || ""
    }))
  };
}

app.use(express.json());

app.get("/api/health", (req, res) => {
  res.json({ status: true, sources: ["mangadex", "comick", "mangasee"], ads: false });
});

// Home
app.get("/api/home", async (req, res) => {
  try {
    const mode = ["latest", "rating"].includes(req.query.mode) ? req.query.mode : "popular";
    const page = Math.max(0, parseInt(req.query.page || "0", 10));
    const cKey = "home:" + mode + ":" + page;
    const cached = getCache(cKey);
    if (cached) return res.json({ status: true, data: cached });

    const limit = 20;
    const params = new URLSearchParams();
    params.set("limit", String(limit));
    params.set("offset", String(page * limit));
    params.append("includes[]", "cover_art");
    params.append("includes[]", "author");
    params.append("contentRating[]", "safe");
    params.append("contentRating[]", "suggestive");
    params.append("contentRating[]", "erotica");

    if (mode === "popular") params.set("order[followedCount]", "desc");
    else if (mode === "rating") params.set("order[rating]", "desc");
    else params.set("order[latestUploadedChapter]", "desc");

    const r = await fetch("https://api.mangadex.org/manga?" + params.toString(), {
      headers: { "User-Agent": UA, "Accept": "application/json" }
    });
    if (!r.ok) throw new Error("MangaDex HTTP " + r.status);
    const json = await r.json();
    const data = (json.data || []).map(shapeManga);
    setCache(cKey, data);
    res.json({ status: true, data });
  } catch (err) {
    res.status(502).json({ status: false, message: "Gagal ambil data: " + err.message });
  }
});

// Tags
app.get("/api/tags", async (req, res) => {
  try {
    const cached = getCache("tags");
    if (cached) return res.json({ status: true, data: cached });
    const r = await fetch("https://api.mangadex.org/manga/tag", {
      headers: { "User-Agent": UA, "Accept": "application/json" }
    });
    const json = await r.json();
    const data = (json.data || []).map((t) => ({
      id: t.id,
      name: (t.attributes && t.attributes.name && (t.attributes.name.en || Object.values(t.attributes.name)[0])) || ""
    }));
    setCache("tags", data);
    res.json({ status: true, data });
  } catch (err) {
    res.status(502).json({ status: false, message: "Gagal ambil genre: " + err.message });
  }
});

// Search
app.get("/api/search", async (req, res) => {
  try {
    const q = (req.query.q || "").trim();
    const tag = (req.query.tag || "").trim();
    const lang = (req.query.lang || "").trim();
    const page = Math.max(0, parseInt(req.query.page || "0", 10));
    const limit = 20;

    const params = new URLSearchParams();
    params.set("limit", String(limit));
    params.set("offset", String(page * limit));
    params.append("includes[]", "cover_art");
    params.append("includes[]", "author");
    params.append("contentRating[]", "safe");
    params.append("contentRating[]", "suggestive");
    params.append("contentRating[]", "erotica");
    if (q) params.set("title", q);
    if (tag) params.append("includedTags[]", tag);
    if (lang === "id" || lang === "en") params.append("availableTranslatedLanguage[]", lang);

    const r = await fetch("https://api.mangadex.org/manga?" + params.toString(), {
      headers: { "User-Agent": UA, "Accept": "application/json" }
    });
    const json = await r.json();
    const data = (json.data || []).map(shapeManga);
    res.json({ status: true, data, total: json.total || data.length });
  } catch (err) {
    res.status(502).json({ status: false, message: "Pencarian gagal: " + err.message });
  }
});

// Detail
app.get("/api/manga/:id", async (req, res) => {
  try {
    const id = req.params.id;
    const cKey = "manga:" + id;
    const cached = getCache(cKey);
    if (cached) return res.json({ status: true, data: cached });
    const item = await agg.mdGetManga(id);
    if (!item) return res.status(404).json({ status: false, message: "Komik tidak ditemukan" });
    const data = shapeManga(item);
    setCache(cKey, data);
    res.json({ status: true, data });
  } catch (err) {
    res.status(502).json({ status: false, message: "Gagal ambil detail: " + err.message });
  }
});

// Daftar chapter gabungan dari 3 API (tanpa duplikat)
app.get("/api/manga/:id/chapters", async (req, res) => {
  try {
    const id = req.params.id;
    const cKey = "chapters3:" + id;
    const cached = getCache(cKey);
    if (cached) return res.json({ status: true, data: cached });

    const item = await agg.mdGetManga(id).catch(() => null);
    const mdRaw = await agg.mdGetChapters(id).catch(() => []);

    let titles = [];
    if (item) {
      titles = getAllTitles(item);
      titles.unshift(pickTitle(item.attributes && item.attributes.title));
    }
    titles = Array.from(new Set(titles.filter(Boolean)));

    let ckChapters = [];
    let msChapters = [];
    let ckHit = null, msHit = null;

    for (const t of titles.slice(0, 8)) {
      if (!ckHit) ckHit = await agg.ckSearch(t).catch(() => null);
      if (!msHit) msHit = await agg.msSearch(t).catch(() => null);
      if (ckHit && msHit) break;
    }

    const tasks = [];
    if (ckHit && ckHit.hid) tasks.push(agg.ckGetChapters(ckHit.hid).then((x) => { ckChapters = x; }).catch(() => {}));
    if (msHit && msHit.slug) tasks.push(agg.msGetChapters(msHit.slug).then((x) => { msChapters = x; }).catch(() => {}));
    await Promise.all(tasks);

    const merged = agg.mergeChapters([mdRaw, ckChapters, msChapters]);
    const isReadable = (c) => c && !c.externalUrl && c.readable !== false;
    const readableAll = merged.filter(isReadable);
    const externalOnly = merged.filter((c) => c && !isReadable(c));
    const finalChapters = readableAll.length ? readableAll : externalOnly;

    const idOnly = finalChapters.filter((c) => c.lang === "id");
    const enOnly = finalChapters.filter((c) => c.lang === "en");
    const complete = agg.buildCompleteView(idOnly, enOnly);

    const payload = {
      chapters: complete,
      idChapters: idOnly,
      enChapters: enOnly,
      sources: {
        mangadex: mdRaw.filter(isReadable).length,
        comick: ckChapters.filter(isReadable).length,
        mangasee: msChapters.filter(isReadable).length
      },
      ckTitle: ckHit ? ckHit.title : null,
      msTitle: msHit ? msHit.title : null
    };

    setCache(cKey, payload);
    res.json({ status: true, data: payload });
  } catch (err) {
    res.status(502).json({ status: false, message: "Gagal ambil chapter: " + err.message });
  }
});

// Halaman gambar chapter (deteksi sumber: md:..., ck:..., ms:...)
app.get("/api/chapter/:id/pages", async (req, res) => {
  try {
    const raw = decodeURIComponent(req.params.id);
    const cKey = "pages:" + raw;
    const cached = getCache(cKey);
    if (cached) return res.json({ status: true, data: cached });

    let pages;
    if (raw.startsWith("ck:")) {
      pages = await agg.ckGetPages(raw.slice(3));
    } else if (raw.startsWith("ms:")) {
      pages = await agg.msGetPages(raw.slice(3));
    } else {
      const mdId = raw.startsWith("md:") ? raw.slice(3) : raw;
      pages = await agg.mdGetPages(mdId);
    }

    if (!pages || !pages.length) throw new Error("Chapter tidak memiliki halaman gambar.");
    setCache(cKey, pages);
    res.json({ status: true, data: pages });
  } catch (err) {
    res.status(404).json({ status: false, message: "Gagal ambil halaman: " + err.message });
  }
});

// Proxy gambar multi-sumber
app.get("/api/img", async (req, res) => {
  try {
    const raw = req.query.u;
    if (!raw) return res.status(400).send("Missing url");
    const target = new URL(raw);
    const host = target.hostname.toLowerCase();

    const allowed =
      host.endsWith("mangadex.org") ||
      host.endsWith("mangadex.network") ||
      host.endsWith("comick.pictures") ||
      host.endsWith("comick.io") ||
      host.endsWith("comick.fun") ||
      host.endsWith("manga4life.com") ||
      host.endsWith("compsci88.com");

    if (!allowed) return res.status(403).send("Domain tidak diizinkan");

    let referer = "https://mangadex.org/";
    if (host.includes("comick")) referer = "https://comick.io/";
    if (host.includes("manga4life") || host.includes("compsci88")) referer = "https://manga4life.com/";

    const upstream = await fetch(raw, {
      headers: {
        "User-Agent": UA,
        "Referer": referer,
        "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8"
      }
    });
    if (!upstream.ok) return res.status(upstream.status).send("Gagal ambil gambar");
    const ctype = upstream.headers.get("content-type") || "image/jpeg";
    const buf = Buffer.from(await upstream.arrayBuffer());

    res.setHeader("Content-Type", ctype);
    res.setHeader("Cache-Control", "public, max-age=604800, immutable");
    res.send(buf);
  } catch (err) {
    res.status(502).send("Gagal proxy gambar");
  }
});

app.use(express.static(path.join(__dirname, "..", "public")));
app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "..", "public", "index.html"));
});

app.listen(PORT, () => {
  console.log("Server Multi-API (MangaDex+Comick+MangaSee) berjalan di http://localhost:" + PORT);
});
