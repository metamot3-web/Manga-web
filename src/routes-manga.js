const express = require("express");
const router = express.Router();
const comick = require("./comick");

const MD_API = "https://api.mangadex.org";
const UA = "KomikuNesia-Hybrid/6.0 (https://github.com/metamot3-web/Manga-web)";

const cache = new Map();
const CACHE_TTL = 6 * 60 * 1000;
function getCache(k) {
  const i = cache.get(k);
  if (!i) return null;
  if (Date.now() - i.t > CACHE_TTL) { cache.delete(k); return null; }
  return i.v;
}
function setCache(k, v) {
  if (cache.size > 150) cache.clear();
  cache.set(k, { v, t: Date.now() });
}
async function mdFetch(url) {
  const r = await fetch(url, { headers: { "User-Agent": UA, "Accept": "application/json" } });
  if (!r.ok) throw new Error("MangaDex HTTP " + r.status);
  return r.json();
}
function pickTitle(t = {}) { return t.id || t.en || t["ja-ro"] || Object.values(t)[0] || "Tanpa Judul"; }
function pickDesc(d = {}) { return d.id || d.en || Object.values(d)[0] || ""; }
function mapOrigin(o) {
  if (o === "ja") return "ja";
  if (o === "ko") return "ko";
  if (o === "zh" || o === "zh-hk" || o === "zh-cn") return "zh";
  if (o === "id") return "id";
  return "other";
}
function shapeManga(item) {
  const rels = item.relationships || [];
  const coverRel = rels.find(r => r.type === "cover_art");
  const authorRel = rels.find(r => r.type === "author");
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
    origin: mapOrigin(item.attributes && item.attributes.originalLanguage),
    tags: ((item.attributes && item.attributes.tags) || []).map(t => ({
      id: t.id,
      name: (t.attributes && t.attributes.name && (t.attributes.name.en || Object.values(t.attributes.name)[0])) || ""
    })),
    source: "mangadex"
  };
}
function getAllTitles(item) {
  const t = (item.attributes && item.attributes.title) || {};
  const alt = (item.attributes && item.attributes.altTitles) || [];
  const list = Object.values(t);
  for (const a of alt) list.push(...Object.values(a || {}));
  return Array.from(new Set(list.filter(Boolean)));
}
function chapterNumKey(ch) {
  const n = parseFloat(ch.chapter);
  return isNaN(n) ? String(ch.chapter).trim() : String(n);
}
function mergeChapterLists(mdList, ckList) {
  const map = new Map();
  for (const ch of mdList) map.set((ch.lang || "en") + "_" + chapterNumKey(ch), ch);
  for (const ch of ckList) {
    const k = (ch.lang || "en") + "_" + chapterNumKey(ch);
    const ex = map.get(k);
    if (!ex || !ex.readable) map.set(k, ch);
  }
  return Array.from(map.values()).sort((a, b) => {
    const na = parseFloat(a.chapter), nb = parseFloat(b.chapter);
    if (!isNaN(na) && !isNaN(nb) && na !== nb) return nb - na;
    return String(b.publishAt).localeCompare(String(a.publishAt));
  });
}
function buildComplete(idList, enList) {
  const map = new Map();
  for (const ch of enList) map.set(chapterNumKey(ch), ch);
  for (const ch of idList) map.set(chapterNumKey(ch), ch);
  return Array.from(map.values()).sort((a, b) => {
    const na = parseFloat(a.chapter), nb = parseFloat(b.chapter);
    if (!isNaN(na) && !isNaN(nb) && na !== nb) return nb - na;
    return String(b.publishAt).localeCompare(String(a.publishAt));
  });
}

router.get("/api/health", (req, res) => {
  res.json({ status: true, version: "6.0-hybrid", sources: ["mangadex", "comick"], ads: false });
});

router.get("/api/home", async (req, res) => {
  try {
    const mode = ["latest", "rating"].includes(req.query.mode) ? req.query.mode : "popular";
    const origin = req.query.origin || "";
    const adult = req.query.adult === "1";
    const limit = 20;
    let offset = req.query.offset !== undefined ? Math.max(0, parseInt(req.query.offset || "0", 10)) : null;
    if (offset === null) offset = (req.query.random === "1" ? Math.floor(Math.random() * 50) : 0) * limit;
    const cKey = "home:" + mode + ":" + origin + ":" + adult + ":" + offset;
    const cached = getCache(cKey);
    if (cached) return res.json({ status: true, ...cached });

    const params = new URLSearchParams();
    params.set("limit", String(limit));
    params.set("offset", String(offset));
    params.append("includes[]", "cover_art");
    params.append("includes[]", "author");
    params.append("contentRating[]", "safe");
    params.append("contentRating[]", "suggestive");
    params.append("contentRating[]", "erotica");
    if (adult) params.append("contentRating[]", "pornographic");
    if (["ja", "ko", "zh", "id"].includes(origin)) params.append("originalLanguage[]", origin);
    if (mode === "popular") params.set("order[followedCount]", "desc");
    else if (mode === "rating") params.set("order[rating]", "desc");
    else params.set("order[latestUploadedChapter]", "desc");

    let json = await mdFetch(MD_API + "/manga?" + params.toString());
    let items = json.data || [];
    if (!items.length && offset > 0) {
      params.set("offset", "0");
      json = await mdFetch(MD_API + "/manga?" + params.toString());
      items = json.data || [];
      offset = 0;
    }
    const data = items.map(shapeManga);
    const nextOffset = items.length === limit ? offset + limit : null;
    const payload = { data, nextOffset };
    setCache(cKey, payload);
    res.json({ status: true, ...payload });
  } catch (e) {
    res.status(502).json({ status: false, message: "Gagal ambil data: " + e.message });
  }
});

router.get("/api/tags", async (req, res) => {
  try {
    const cached = getCache("tags");
    if (cached) return res.json({ status: true, data: cached });
    const json = await mdFetch(MD_API + "/manga/tag");
    const data = (json.data || [])
      .filter(t => t.attributes && t.attributes.group !== "content")
      .map(t => ({
        id: t.id,
        name: (t.attributes.name && (t.attributes.name.en || Object.values(t.attributes.name)[0])) || "",
        group: t.attributes.group || "other"
      }))
      .filter(t => t.name)
      .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
    setCache("tags", data);
    res.json({ status: true, data });
  } catch (e) {
    res.status(502).json({ status: false, message: "Gagal ambil genre: " + e.message });
  }
});

router.get("/api/search", async (req, res) => {
  try {
    const q = (req.query.q || "").trim();
    const lang = (req.query.lang || "").trim();
    const origin = (req.query.origin || "").trim();
    const adult = req.query.adult === "1";
    const page = Math.max(0, parseInt(req.query.page || "0", 10));
    const limit = 20;

    let tagList = [];
    const rawTags = req.query.tags;
    if (Array.isArray(rawTags)) tagList = rawTags;
    else if (typeof rawTags === "string" && rawTags.trim()) tagList = rawTags.split(",");
    if (req.query.tag) tagList.push(req.query.tag);
    tagList = Array.from(new Set(tagList.map(x => String(x).trim()).filter(Boolean)));

    const params = new URLSearchParams();
    params.set("limit", String(limit));
    params.set("offset", String(page * limit));
    params.append("includes[]", "cover_art");
    params.append("includes[]", "author");
    params.append("contentRating[]", "safe");
    params.append("contentRating[]", "suggestive");
    params.append("contentRating[]", "erotica");
    if (adult) params.append("contentRating[]", "pornographic");
    if (q) params.set("title", q);
    for (const t of tagList) params.append("includedTags[]", t);
    if (tagList.length > 1) params.set("includedTagsMode", "OR");
    if (lang === "id" || lang === "en") params.append("availableTranslatedLanguage[]", lang);

    if (origin === "zh") {
      params.append("originalLanguage[]", "zh");
      params.append("originalLanguage[]", "zh-hk");
    } else if (["ja", "ko", "id"].includes(origin)) {
      params.append("originalLanguage[]", origin);
    }

    const mdJson = await mdFetch(MD_API + "/manga?" + params.toString());
    let results = (mdJson.data || []).map(shapeManga);

    if (origin) {
      results = results.filter(r => r.origin === origin);
    }
    const seen = new Set(results.map(r => r.title.toLowerCase().trim()));

    if (q && tagList.length === 0) {
      try {
        const ck = await comick.search(q, page + 1, 20);
        for (const item of ck) {
          if (origin && item.origin !== origin) continue;
          const key = item.title.toLowerCase().trim();
          if (seen.has(key)) continue;
          seen.add(key);
          results.push(item);
        }
      } catch {}
    }

    res.json({ status: true, data: results, total: results.length, origin });
  } catch (e) {
    res.status(502).json({ status: false, message: "Pencarian gagal: " + e.message });
  }
});

router.get("/api/manga/:id", async (req, res) => {
  try {
    const id = req.params.id;
    if (id.startsWith("ck:")) {
      const c = await comick.getComic(id.slice(3));
      return res.json({ status: true, data: c });
    }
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
  } catch (e) {
    res.status(502).json({ status: false, message: "Gagal ambil detail: " + e.message });
  }
});

router.get("/api/search", async (req, res) => {
  try {
    const q = (req.query.q || "").trim();
    const lang = (req.query.lang || "").trim();
    const origin = req.query.origin || "";
    const adult = req.query.adult === "1";
    const page = Math.max(0, parseInt(req.query.page || "0", 10));
    const limit = 20;

    let tagList = [];
    const rawTags = req.query.tags;
    if (Array.isArray(rawTags)) tagList = rawTags;
    else if (typeof rawTags === "string" && rawTags.trim()) tagList = rawTags.split(",");
    if (req.query.tag) tagList.push(req.query.tag);
    tagList = Array.from(new Set(tagList.map(s => String(s).trim()).filter(Boolean)));

    const params = new URLSearchParams();
    params.set("limit", String(limit));
    params.set("offset", String(page * limit));
    params.append("includes[]", "cover_art");
    params.append("includes[]", "author");
    params.append("contentRating[]", "safe");
    params.append("contentRating[]", "suggestive");
    params.append("contentRating[]", "erotica");
    if (adult) params.append("contentRating[]", "pornographic");
    if (q) params.set("title", q);
    for (const t of tagList) params.append("includedTags[]", t);
    if (tagList.length > 1) params.set("includedTagsMode", "OR");
    if (lang === "id" || lang === "en") params.append("availableTranslatedLanguage[]", lang);
    if (["ja", "ko", "zh", "id"].includes(origin)) params.append("originalLanguage[]", origin);

    const mdJson = await mdFetch(MD_API + "/manga?" + params.toString());
    let results = (mdJson.data || []).map(shapeManga); if (origin) results = results.filter(r => r.origin === origin);
    const seen = new Set(results.map(r => r.title.toLowerCase().trim()));

    if (q && tagList.length === 0) {
      try {
        const ck = await comick.search(q, page + 1, 20);
        for (const item of ck) {
          if (origin && origin !== "other" && item.origin !== origin) continue;
          const key = item.title.toLowerCase().trim();
          if (seen.has(key)) continue;
          seen.add(key);
          results.push(item);
        }
      } catch {}
    }
    res.json({ status: true, data: results, total: results.length });
  } catch (e) {
    res.status(502).json({ status: false, message: "Pencarian gagal: " + e.message });
  }
});

router.get("/api/manga/:id", async (req, res) => {
  try {
    const id = req.params.id;
    if (id.startsWith("ck:")) {
      const c = await comick.getComic(id.slice(3));
      return res.json({ status: true, data: c });
    }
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
  } catch (e) {
    res.status(502).json({ status: false, message: "Gagal ambil detail: " + e.message });
  }
});

router.get("/api/manga/:id/chapters", async (req, res) => {
  try {
    const id = req.params.id;
    const cKey = "chapters:" + id;
    const cached = getCache(cKey);
    if (cached) return res.json({ status: true, data: cached });

    if (id.startsWith("ck:")) {
      const hid = id.slice(3);
      const [idCh, enCh] = await Promise.all([
        comick.getChapters(hid, "id").catch(() => []),
        comick.getChapters(hid, "en").catch(() => [])
      ]);
      const complete = buildComplete(idCh, enCh);
      const payload = {
        chapters: complete, idChapters: idCh, enChapters: enCh,
        sources: { mangadex: 0, comick: complete.length }
      };
      setCache(cKey, payload);
      return res.json({ status: true, data: payload });
    }

    const mdParams = new URLSearchParams();
    mdParams.append("translatedLanguage[]", "id");
    mdParams.append("translatedLanguage[]", "en");
    mdParams.append("includes[]", "scanlation_group");
    mdParams.set("order[chapter]", "desc");
    mdParams.append("contentRating[]", "safe");
    mdParams.append("contentRating[]", "suggestive");
    mdParams.append("contentRating[]", "erotica");

    let all = [], offset = 0, total = Infinity;
    while (offset < total && offset < 2000) {
      mdParams.set("limit", "100");
      mdParams.set("offset", String(offset));
      const j = await mdFetch(MD_API + "/manga/" + id + "/feed?" + mdParams.toString());
      const pd = j.data || [];
      all = all.concat(pd);
      if (typeof j.total === "number") total = j.total;
      if (pd.length < 100) break;
      offset += 100;
    }

    const mdChapters = all.map(ch => {
      const grp = (ch.relationships || []).find(r => r.type === "scanlation_group");
      const ext = (ch.attributes && ch.attributes.externalUrl) || "";
      const pages = (ch.attributes && ch.attributes.pages) || 0;
      return {
        id: "md:" + ch.id,
        chapter: (ch.attributes && ch.attributes.chapter) || "-",
        title: (ch.attributes && ch.attributes.title) || "",
        lang: (ch.attributes && ch.attributes.translatedLanguage) || "en",
        pages,
        group: (grp && grp.attributes && grp.attributes.name) || "MangaDex",
        publishAt: (ch.attributes && ch.attributes.publishAt) || "",
        source: ext || pages === 0 ? "mangadex-external" : "mangadex",
        externalUrl: ext,
        readable: !ext && pages > 0
      };
    });

    let ckChapters = [];
    try {
      const detail = await mdFetch(MD_API + "/manga/" + id + "?includes[]=cover_art");
      const titles = getAllTitles(detail.data || {});
      if (titles.length) {
        const hit = await comick.search(titles[0], 1, 5);
        if (hit && hit[0] && hit[0].hid) {
          const [cid, cen] = await Promise.all([
            comick.getChapters(hit[0].hid, "id").catch(() => []),
            comick.getChapters(hit[0].hid, "en").catch(() => [])
          ]);
          ckChapters = cid.concat(cen);
        }
      }
    } catch {}

    const merged = mergeChapterLists(mdChapters, ckChapters);
    const idChapters = merged.filter(c => c.lang === "id");
    const enChapters = merged.filter(c => c.lang === "en");
    const complete = buildComplete(idChapters, enChapters);
    const payload = {
      chapters: complete, idChapters, enChapters,
      sources: { mangadex: mdChapters.length, comick: ckChapters.length }
    };
    setCache(cKey, payload);
    res.json({ status: true, data: payload });
  } catch (e) {
    res.status(502).json({ status: false, message: "Gagal ambil chapter: " + e.message });
  }
});

router.get("/api/chapter/:id/pages", async (req, res) => {
  try {
    const raw = decodeURIComponent(req.params.id);
    const cKey = "pages:" + raw;
    const cached = getCache(cKey);
    if (cached) return res.json({ status: true, data: cached });

    let pages;
    if (raw.startsWith("ck:")) {
      pages = await comick.getChapterPages(raw.slice(3));
    } else {
      const mdId = raw.startsWith("md:") ? raw.slice(3) : raw;
      const json = await mdFetch(MD_API + "/at-home/server/" + mdId + "?forcePort443=true");
      const baseUrl = json.baseUrl;
      const hash = json.chapter && json.chapter.hash;
      const high = (json.chapter && json.chapter.data) || [];
      const saver = (json.chapter && json.chapter.dataSaver) || [];
      if (!baseUrl || !hash || !high.length) throw new Error("Halaman tidak tersedia");
      pages = high.map((file, i) => ({
        normal: baseUrl + "/data/" + hash + "/" + file,
        saver: saver[i] ? baseUrl + "/data-saver/" + hash + "/" + saver[i] : null
      }));
    }
    if (!pages || !pages.length) throw new Error("Chapter tidak punya gambar");
    setCache(cKey, pages);
    res.json({ status: true, data: pages });
  } catch (e) {
    res.status(404).json({ status: false, message: "Gagal ambil halaman: " + e.message });
  }
});

router.get("/api/img", async (req, res) => {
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
      host.endsWith("meo.comick.pictures");
    if (!allowed) return res.status(403).send("Domain tidak diizinkan");

    let referer = "https://mangadex.org/";
    if (host.includes("comick")) referer = "https://comick.io/";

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
  } catch (e) {
    res.status(502).send("Gagal proxy gambar");
  }
});

module.exports = router;
