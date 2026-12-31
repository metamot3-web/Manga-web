const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const MD_API = "https://api.mangadex.org";
const UA = "KomikuNesia-MangaDex/3.0 (https://github.com/metamot3-web/Manga-web)";

const cache = new Map();
const CACHE_TTL = 5 * 60 * 1000;

function getCache(key) {
  const item = cache.get(key);
  if (!item) return null;
  if (Date.now() - item.t > CACHE_TTL) {
    cache.delete(key);
    return null;
  }
  return item.v;
}

function setCache(key, val) {
  if (cache.size > 200) cache.clear();
  cache.set(key, { v: val, t: Date.now() });
}

async function mdFetch(url) {
  const res = await fetch(url, {
    headers: { "User-Agent": UA, "Accept": "application/json" },
  });
  if (!res.ok) throw new Error("MangaDex HTTP " + res.status);
  return res.json();
}

function pickTitle(titles = {}) {
  return titles.id || titles.en || titles["ja-ro"] || Object.values(titles)[0] || "Tanpa Judul";
}

function pickDesc(descs = {}) {
  return descs.id || descs.en || Object.values(descs)[0] || "";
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
      name: (t.attributes && t.attributes.name && (t.attributes.name.en || Object.values(t.attributes.name)[0])) || "",
    })),
  };
}

app.use(express.json());

app.get("/api/health", (req, res) => {
  res.json({ status: true, source: "mangadex", ads: false });
});

// Home: populer / latest / rating
app.get("/api/home", async (req, res) => {
  try {
    const mode = ["latest", "rating"].includes(req.query.mode) ? req.query.mode : "popular";
    const page = Math.max(0, parseInt(req.query.page || "0", 10));
    const cKey = "home:" + mode + ":" + page;
    const cached = getCache(cKey);
    if (cached) return res.json({ status: true, data: cached });

    const limit = 20;
    const offset = page * limit;
    const params = new URLSearchParams();
    params.set("limit", String(limit));
    params.set("offset", String(offset));
    params.append("includes[]", "cover_art");
    params.append("includes[]", "author");
    params.append("contentRating[]", "safe");
    params.append("contentRating[]", "suggestive");
    params.append("contentRating[]", "erotica");

    if (mode === "popular") {
      params.set("order[followedCount]", "desc");
    } else if (mode === "rating") {
      params.set("order[rating]", "desc");
    } else {
      params.set("order[latestUploadedChapter]", "desc");
    }

    const json = await mdFetch(MD_API + "/manga?" + params.toString());
    const data = (json.data || []).map(shapeManga);
    setCache(cKey, data);
    res.json({ status: true, data });
  } catch (err) {
    res.status(502).json({ status: false, message: "Gagal ambil data MangaDex: " + err.message });
  }
});

// Genre/tag
app.get("/api/tags", async (req, res) => {
  try {
    const cached = getCache("tags");
    if (cached) return res.json({ status: true, data: cached });

    const json = await mdFetch(MD_API + "/manga/tag");
    const data = (json.data || []).map((t) => ({
      id: t.id,
      name: (t.attributes && t.attributes.name && (t.attributes.name.en || Object.values(t.attributes.name)[0])) || "",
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
    const offset = page * limit;

    const params = new URLSearchParams();
    params.set("limit", String(limit));
    params.set("offset", String(offset));
    params.append("includes[]", "cover_art");
    params.append("includes[]", "author");
    params.append("contentRating[]", "safe");
    params.append("contentRating[]", "suggestive");
    params.append("contentRating[]", "erotica");

    if (q) params.set("title", q);
    if (tag) params.append("includedTags[]", tag);
    if (lang === "id" || lang === "en") params.append("availableTranslatedLanguage[]", lang);

    const json = await mdFetch(MD_API + "/manga?" + params.toString());
    const data = (json.data || []).map(shapeManga);
    res.json({ status: true, data, total: json.total || data.length });
  } catch (err) {
    res.status(502).json({ status: false, message: "Pencarian gagal: " + err.message });
  }
});

// Detail manga
app.get("/api/manga/:id", async (req, res) => {
  try {
    const id = req.params.id;
    const cKey = "manga:" + id;
    const cached = getCache(cKey);
    if (cached) return res.json({ status: true, data: cached });

    const params = new URLSearchParams();
    params.append("includes[]", "cover_art");
    params.append("includes[]", "author");
    params.append("includes[]", "artist");

    const json = await mdFetch(MD_API + "/manga/" + id + "?" + params.toString());
    if (!json.data) return res.status(404).json({ status: false, message: "Komik tidak ditemukan" });

    const data = shapeManga(json.data);
    setCache(cKey, data);
    res.json({ status: true, data });
  } catch (err) {
    res.status(502).json({ status: false, message: "Gagal ambil detail: " + err.message });
  }
});

// Daftar chapter lengkap (paginasi >100 chapter, urut angka chapter menurun)
app.get("/api/manga/:id/chapters", async (req, res) => {
  try {
    const id = req.params.id;
    const lang = req.query.lang === "en" ? "en" : "id";
    const cKey = "chapters:" + id + ":" + lang;
    const cached = getCache(cKey);
    if (cached) return res.json({ status: true, data: cached });

    const params = new URLSearchParams();
    params.append("translatedLanguage[]", lang);
    params.append("includes[]", "scanlation_group");
    params.set("order[chapter]", "desc");
    params.append("contentRating[]", "safe");
    params.append("contentRating[]", "suggestive");
    params.append("contentRating[]", "erotica");

    let allData = [];
    let offset = 0;
    const limit = 100;
    let total = Infinity;

    while (offset < total && offset < 1000) {
      params.set("limit", String(limit));
      params.set("offset", String(offset));
      const json = await mdFetch(MD_API + "/manga/" + id + "/feed?" + params.toString());
      const pageData = json.data || [];
      allData = allData.concat(pageData);
      if (typeof json.total === "number") total = json.total;
      if (pageData.length < limit) break;
      offset += limit;
      await new Promise((r) => setTimeout(r, 150));
    }

    const data = allData.map((ch) => {
      const grp = (ch.relationships || []).find((r) => r.type === "scanlation_group");
      return {
        id: ch.id,
        chapter: (ch.attributes && ch.attributes.chapter) || "-",
        title: (ch.attributes && ch.attributes.title) || "",
        pages: (ch.attributes && ch.attributes.pages) || 0,
        lang: (ch.attributes && ch.attributes.translatedLanguage) || lang,
        group: (grp && grp.attributes && grp.attributes.name) || "",
        publishAt: (ch.attributes && ch.attributes.publishAt) || "",
        externalUrl: (ch.attributes && ch.attributes.externalUrl) || "",
      };
    });

    // Urutkan menurun berdasarkan angka chapter
    data.sort((a, b) => {
      const na = parseFloat(a.chapter);
      const nb = parseFloat(b.chapter);
      if (!isNaN(na) && !isNaN(nb) && na !== nb) return nb - na;
      if (a.publishAt < b.publishAt) return 1;
      if (a.publishAt > b.publishAt) return -1;
      return 0;
    });

    setCache(cKey, data);
    res.json({ status: true, data, total: data.length });
  } catch (err) {
    res.status(502).json({ status: false, message: "Gagal ambil chapter: " + err.message });
  }
});

// Halaman gambar chapter
app.get("/api/chapter/:id/pages", async (req, res) => {
  try {
    const id = req.params.id;
    const cKey = "pages:" + id;
    const cached = getCache(cKey);
    if (cached) return res.json({ status: true, data: cached });

    const json = await mdFetch(MD_API + "/at-home/server/" + id + "?forcePort443=true");
    const baseUrl = json.baseUrl;
    const hash = json.chapter && json.chapter.hash;
    const high = (json.chapter && json.chapter.data) || [];
    const saver = (json.chapter && json.chapter.dataSaver) || [];

    if (!baseUrl || !hash || !high.length) {
      return res.status(404).json({ status: false, message: "Chapter ini tidak punya halaman gambar (kemungkinan chapter eksternal)." });
    }

    const pages = high.map((file, i) => ({
      normal: baseUrl + "/data/" + hash + "/" + file,
      saver: saver[i] ? baseUrl + "/data-saver/" + hash + "/" + saver[i] : null,
    }));

    setCache(cKey, pages);
    res.json({ status: true, data: pages });
  } catch (err) {
    res.status(404).json({ status: false, message: "Gagal ambil halaman: " + err.message });
  }
});

// Proxy gambar (tanpa cache Buffer di RAM biar tidak OOM)
app.get("/api/img", async (req, res) => {
  try {
    const raw = req.query.u;
    if (!raw) return res.status(400).send("Missing url");
    const target = new URL(raw);
    const host = target.hostname.toLowerCase();
    const allowed = host.endsWith("mangadex.org") || host.endsWith("mangadex.network");
    if (!allowed) return res.status(403).send("Domain tidak diizinkan");

    const upstream = await fetch(raw, {
      headers: {
        "User-Agent": UA,
        "Referer": "https://mangadex.org/",
        "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
      },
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
  console.log("Server MangaDex berjalan di http://localhost:" + PORT);
});
