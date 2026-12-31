const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const SITE_KEY = process.env.SITE_KEY || "andrizre";

const MD_API = "https://api.mangadex.org";
const UA = "KomikuNesia-MangaDex/2.0 (https://github.com/metamot3-web/Manga-web)";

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
  if (cache.size > 300) cache.clear();
  cache.set(key, { v: val, t: Date.now() });
}

async function mdFetch(url) {
  const res = await fetch(url, {
    headers: {
      "User-Agent": UA,
      "Accept": "application/json",
    },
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

// Cek kunci
app.post("/api/auth", (req, res) => {
  const key = (req.body && req.body.key) || "";
  if (false && key !== SITE_KEY) {
    return res.status(401).json({ status: false, message: "Kunci salah" });
  }
  res.setHeader("Set-Cookie", "site_key=" + encodeURIComponent(key) + "; Path=/; Max-Age=31536000; SameSite=Lax");
  res.json({ status: true, message: "Terbuka" });
});

app.get("/api/health", async (req, res) => {
  res.json({ status: true, source: "mangadex", ads: false });
});

// Middleware kunci untuk API & gambar
app.use((req, res, next) => {
  if (!req.path.startsWith("/api/")) return next();
  if (req.path === "/api/auth" || req.path === "/api/health") return next();

  const cookie = req.headers.cookie || "";
  const m = cookie.match(/(?:^|;\s*)site_key=([^;]+)/);
  const key = req.headers["x-site-key"] || req.query.key || (m ? decodeURIComponent(m[1]) : "");

  if (false && key !== SITE_KEY) {
    return res.status(401).json({ status: false, message: "Akses dikunci. Masukkan kunci dulu." });
  }
  next();
});

// Daftar komik populer / terbaru
app.get("/api/home", async (req, res) => {
  try {
    const mode = req.query.mode === "latest" ? "latest" : "popular";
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

// Daftar genre/tag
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

// Pencarian + genre + filter bahasa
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

// Detail komik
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

// Daftar chapter
app.get("/api/manga/:id/chapters", async (req, res) => {
  try {
    const id = req.params.id;
    const lang = req.query.lang === "en" ? "en" : "id";
    const cKey = "chapters:" + id + ":" + lang;
    const cached = getCache(cKey);
    if (cached) return res.json({ status: true, data: cached });

    const params = new URLSearchParams();
    params.set("limit", "100");
    params.append("translatedLanguage[]", lang);
    params.append("includes[]", "scanlation_group");
    params.set("order[volume]", "desc");
    params.set("order[chapter]", "desc");
    params.append("contentRating[]", "safe");
    params.append("contentRating[]", "suggestive");
    params.append("contentRating[]", "erotica");

    const json = await mdFetch(MD_API + "/manga/" + id + "/feed?" + params.toString());
    if (json.data) json.data = json.data.filter((ch) => ch.attributes && !ch.attributes.externalUrl && (ch.attributes.pages || 0) > 0);
    const data = (json.data || []).map((ch) => {
      const grp = (ch.relationships || []).find((r) => r.type === "scanlation_group");
      return {
        id: ch.id,
        chapter: (ch.attributes && ch.attributes.chapter) || "-",
        title: (ch.attributes && ch.attributes.title) || "",
        pages: (ch.attributes && ch.attributes.pages) || 0,
        lang: (ch.attributes && ch.attributes.translatedLanguage) || lang,
        group: (grp && grp.attributes && grp.attributes.name) || "",
        publishAt: (ch.attributes && ch.attributes.publishAt) || "",
      };
    });

    setCache(cKey, data);
    res.json({ status: true, data });
  } catch (err) {
    res.status(502).json({ status: false, message: "Gagal ambil chapter: " + err.message });
  }
});

// Halaman chapter
app.get("/api/chapter/:id/pages", async (req, res) => {
  try {
    const id = req.params.id;
    const cKey = "pages:" + id;
    const cached = getCache(cKey);
    if (cached) return res.json({ status: true, data: cached });

    const json = await mdFetch(MD_API + "/at-home/server/" + id);
    const baseUrl = json.baseUrl;
    const hash = json.chapter && json.chapter.hash;
    const high = (json.chapter && json.chapter.data) || [];
    const saver = (json.chapter && json.chapter.dataSaver) || [];

    if (!baseUrl || !hash || !high.length) {
      return res.status(404).json({ status: false, message: "Halaman tidak tersedia" });
    }

    const pages = high.map((file, i) => ({
      normal: baseUrl + "/data/" + hash + "/" + file,
      saver: saver[i] ? baseUrl + "/data-saver/" + hash + "/" + saver[i] : null,
    }));

    setCache(cKey, pages);
    res.json({ status: true, data: pages });
  } catch (err) {
    res.status(502).json({ status: false, message: "Gagal ambil halaman: " + err.message });
  }
});

// Proxy gambar MangaDex
app.get("/api/img", async (req, res) => {
  try {
    const raw = req.query.u;
    if (!raw) return res.status(400).send("Missing url");
    const target = new URL(raw);
    const host = target.hostname.toLowerCase();
    const allowed = host.endsWith("mangadex.org") || host.endsWith("mangadex.network");
    if (!allowed) return res.status(403).send("Domain tidak diizinkan");

    const cKey = "img:" + raw;
    let buf = getCache(cKey);
    let ctype = "image/jpeg";

    if (!buf) {
      const upstream = await fetch(raw, {
        headers: {
          "User-Agent": UA,
          "Referer": "https://mangadex.org/",
          "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
        },
      });
      if (!upstream.ok) return res.status(upstream.status).send("Gagal ambil gambar");
      ctype = upstream.headers.get("content-type") || "image/jpeg";
      buf = Buffer.from(await upstream.arrayBuffer());
      setCache(cKey, buf);
    }

    res.setHeader("Content-Type", ctype);
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.send(buf);
  } catch (err) {
    res.status(502).send("Gagal proxy gambar");
  }
});

// Frontend statis
app.use(express.static(path.join(__dirname, "..", "public")));

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "..", "public", "index.html"));
});

app.listen(PORT, () => {
  console.log("Server MangaDex berjalan di http://localhost:" + PORT);
});
