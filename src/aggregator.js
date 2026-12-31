const UA = "Mozilla/5.0 (Linux; Android 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Mobile Safari/537.36";

async function fetchWithTimeout(url, options = {}, ms = 7000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, Object.assign({}, options, { signal: ctrl.signal }));
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJson(url, headers = {}, ms = 7000) {
  const res = await fetchWithTimeout(url, {
    headers: Object.assign({ "User-Agent": UA, "Accept": "application/json, text/plain, */*" }, headers)
  }, ms);
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.json();
}

async function fetchText(url, headers = {}, ms = 7000) {
  const res = await fetchWithTimeout(url, {
    headers: Object.assign({ "User-Agent": UA, "Accept": "text/html,application/xhtml+xml" }, headers)
  }, ms);
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.text();
}

function normalizeTitle(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function titleScore(a, b) {
  const na = normalizeTitle(a);
  const nb = normalizeTitle(b);
  if (!na || !nb) return 0;
  if (na === nb) return 100;
  if (na.includes(nb) || nb.includes(na)) return 80;
  const sa = new Set(na.split(" "));
  const sb = new Set(nb.split(" "));
  let inter = 0;
  for (const w of sa) if (sb.has(w)) inter++;
  const union = new Set([...sa, ...sb]).size || 1;
  return Math.round((inter / union) * 100);
}

function parseChapterNumber(val) {
  if (val === null || val === undefined) return NaN;
  const s = String(val).replace(",", ".").trim();
  const m = s.match(/^(\d+(?:\.\d+)?)/);
  return m ? parseFloat(m[1]) : NaN;
}

// 1. MANGADEX
const MD_API = "https://api.mangadex.org";

async function mdGetManga(id) {
  const params = new URLSearchParams();
  params.append("includes[]", "cover_art");
  params.append("includes[]", "author");
  params.append("includes[]", "artist");
  const json = await fetchJson(MD_API + "/manga/" + id + "?" + params.toString());
  return json.data || null;
}

async function mdGetChapters(id) {
  const params = new URLSearchParams();
  params.append("translatedLanguage[]", "id");
  params.append("translatedLanguage[]", "en");
  params.append("includes[]", "scanlation_group");
  params.set("order[chapter]", "desc");
  params.append("contentRating[]", "safe");
  params.append("contentRating[]", "suggestive");
  params.append("contentRating[]", "erotica");

  let all = [];
  let offset = 0;
  const limit = 100;
  let total = Infinity;

  while (offset < total && offset < 2000) {
    params.set("limit", String(limit));
    params.set("offset", String(offset));
    const json = await fetchJson(MD_API + "/manga/" + id + "/feed?" + params.toString());
    const pageData = json.data || [];
    all = all.concat(pageData);
    if (typeof json.total === "number") total = json.total;
    if (pageData.length < limit) break;
    offset += limit;
  }

  return all.map((ch) => {
    const grp = (ch.relationships || []).find((r) => r.type === "scanlation_group");
    const ext = (ch.attributes && ch.attributes.externalUrl) || "";
    const pages = (ch.attributes && ch.attributes.pages) || 0;
    return {
      source: "mangadex",
      id: ch.id,
      chapter: (ch.attributes && ch.attributes.chapter) || "-",
      title: (ch.attributes && ch.attributes.title) || "",
      lang: (ch.attributes && ch.attributes.translatedLanguage) || "en",
      pages,
      group: (grp && grp.attributes && grp.attributes.name) || "MangaDex",
      publishAt: (ch.attributes && ch.attributes.publishAt) || "",
      externalUrl: ext,
      readable: !ext && pages > 0
    };
  });
}

async function mdGetPages(chapterId) {
  const json = await fetchJson(MD_API + "/at-home/server/" + chapterId + "?forcePort443=true");
  const baseUrl = json.baseUrl;
  const hash = json.chapter && json.chapter.hash;
  const high = (json.chapter && json.chapter.data) || [];
  const saver = (json.chapter && json.chapter.dataSaver) || [];
  if (!baseUrl || !hash || !high.length) throw new Error("Halaman MangaDex tidak tersedia");
  return high.map((file, i) => ({
    normal: baseUrl + "/data/" + hash + "/" + file,
    saver: saver[i] ? baseUrl + "/data-saver/" + hash + "/" + saver[i] : null
  }));
}

// 2. COMICK (multi-domain fallback)
const CK_HOSTS = ["https://api.comick.io", "https://api.comick.fun", "https://api.comick.app"];

async function ckFetch(path) {
  let lastErr;
  for (const host of CK_HOSTS) {
    try {
      return await fetchJson(host + path, {
        "Referer": "https://comick.io/",
        "Origin": "https://comick.io"
      }, 6000);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error("Comick gagal");
}

async function ckSearch(title) {
  try {
    const json = await ckFetch("/v1.0/search?q=" + encodeURIComponent(title) + "&limit=8");
    const arr = Array.isArray(json) ? json : (json.data || []);
    if (!arr.length) return null;
    let best = null;
    let bestScore = 0;
    for (const item of arr) {
      const t = item.title || item.slug || "";
      const sc = titleScore(title, t);
      if (sc > bestScore) { bestScore = sc; best = item; }
    }
    if (!best || bestScore < 20) return null;
    return { hid: best.hid, slug: best.slug, title: best.title || title };
  } catch {
    return null;
  }
}

async function ckGetChapters(hid) {
  if (!hid) return [];
  let all = [];
  for (const lang of ["id", "en"]) {
    for (let page = 1; page <= 6; page++) {
      try {
        const json = await ckFetch("/comic/" + hid + "/chapters?lang=" + lang + "&limit=100&page=" + page);
        const arr = Array.isArray(json) ? json : (json.chapters || json.data || []);
        if (!arr.length) break;
        all = all.concat(arr);
        if (arr.length < 100) break;
      } catch {
        break;
      }
    }
  }
  const seen = new Set();
  const out = [];
  for (const ch of all) {
    const cid = ch.hid || ch.id;
    if (!cid || seen.has(cid)) continue;
    seen.add(cid);
    out.push({
      source: "comick",
      id: cid,
      chapter: ch.chap !== undefined && ch.chap !== null ? String(ch.chap) : "-",
      title: ch.title || "",
      lang: ch.lang || "en",
      pages: 0,
      group: ch.group_name || "Comick",
      publishAt: ch.created_at || "",
      externalUrl: "",
      readable: true
    });
  }
  return out;
}

async function ckGetPages(chapterId) {
  const json = await ckFetch("/chapter/" + chapterId);
  const ch = json.chapter || json;
  const imgs = ch.md_images || json.md_images || [];
  if (!Array.isArray(imgs) || !imgs.length) throw new Error("Halaman Comick tidak tersedia");
  return imgs.map((img) => {
    const key = img.b2key || img.url || "";
    const url = key.startsWith("http") ? key : ("https://meo.comick.pictures/" + key);
    return { normal: url, saver: url };
  });
}

// 3. MANGASEE (manga4life + mangasee123 mirror)
const MS_HOSTS = ["https://manga4life.com", "https://mangasee123.com"];

async function msFetch(path, type = "json") {
  let lastErr;
  for (const host of MS_HOSTS) {
    try {
      const headers = { "Referer": host + "/" };
      if (type === "json") return await fetchJson(host + path, headers, 6000);
      return await fetchText(host + path, headers, 6000);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error("MangaSee gagal");
}

async function msSearch(title) {
  try {
    const json = await msFetch("/_search.php?q=" + encodeURIComponent(title), "json");
    const arr = Array.isArray(json) ? json : [];
    if (!arr.length) return null;
    let best = null;
    let bestScore = 0;
    for (const item of arr) {
      const t = item.s || "";
      const sc = titleScore(title, t);
      if (sc > bestScore) { bestScore = sc; best = item; }
    }
    if (!best || bestScore < 20) return null;
    return { slug: best.i, title: best.s || title };
  } catch {
    return null;
  }
}

async function msGetChapters(slug) {
  if (!slug) return [];
  try {
    const html = await msFetch("/manga/" + slug, "text");
    const m = html.match(/vm\.Chapters\s*=\s*(\[[\s\S]*?\]);/);
    if (!m) return [];
    const arr = JSON.parse(m[1]);
    return arr
      .filter((ch) => ch && ch.Type === "Chapter" && ch.Chapter)
      .map((ch) => ({
        source: "mangasee",
        id: slug + "|" + ch.Chapter,
        chapter: String(ch.Chapter),
        title: "",
        lang: "en",
        pages: 0,
        group: "MangaSee",
        publishAt: ch.Date || "",
        externalUrl: "",
        readable: true
      }));
  } catch {
    return [];
  }
}

async function msGetPages(compositeId) {
  const [slug, chStr] = String(compositeId).split("|");
  if (!slug || !chStr) throw new Error("ID MangaSee tidak valid");
  const html = await msFetch("/manga/" + slug + "/" + chStr, "text");
  const m = html.match(/vm\.CurChapter\s*=\s*\{([\s\S]*?)\};/);
  if (!m) throw new Error("Halaman MangaSee tidak ditemukan");
  const dirMatch = m[1].match(/Directory\s*:\s*["']([^"']+)["']/);
  const chMatch = m[1].match(/Chapter\s*:\s*["']([^"']+)["']/);
  const pageMatch = m[1].match(/Page\s*:\s*["']?(\d+)["']?/);
  if (!dirMatch || !chMatch || !pageMatch) throw new Error("Format MangaSee berubah");
  const directory = dirMatch[1];
  const chapter = chMatch[1];
  const totalPages = Math.min(parseInt(pageMatch[1], 10) || 0, 200);
  if (!totalPages) throw new Error("Jumlah halaman MangaSee kosong");
  const pages = [];
  for (let i = 1; i <= totalPages; i++) {
    const pad = String(i).padStart(3, "0");
    const url = "https://temp.compsci88.com/manga/" + directory + "/" + chapter + "-" + pad + ".png";
    pages.push({ normal: url, saver: url });
  }
  return pages;
}

function mergeChapters(lists) {
  const map = new Map();
  const rank = (ch) => {
    if (ch.source === "mangadex" && ch.readable) return 40;
    if (ch.source === "comick" && ch.readable) return 35;
    if (ch.source === "mangasee" && ch.readable) return 25;
    if (ch.source === "mangadex" && ch.externalUrl) return 10;
    return 5;
  };
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const ch of list) {
      const num = parseChapterNumber(ch.chapter);
      const numKey = isNaN(num) ? String(ch.chapter).trim() : String(num);
      const key = (ch.lang || "en") + "_" + numKey;
      const existing = map.get(key);
      if (!existing || rank(ch) > rank(existing)) {
        map.set(key, ch);
      }
    }
  }
  const out = Array.from(map.values());
  out.sort((a, b) => {
    const na = parseChapterNumber(a.chapter);
    const nb = parseChapterNumber(b.chapter);
    if (!isNaN(na) && !isNaN(nb) && na !== nb) return nb - na;
    return String(b.publishAt).localeCompare(String(a.publishAt));
  });
  return out;
}

function buildCompleteView(idList, enList) {
  const map = new Map();
  for (const ch of enList) {
    const num = parseChapterNumber(ch.chapter);
    const key = isNaN(num) ? String(ch.chapter) : String(num);
    map.set(key, ch);
  }
  for (const ch of idList) {
    const num = parseChapterNumber(ch.chapter);
    const key = isNaN(num) ? String(ch.chapter) : String(num);
    map.set(key, ch);
  }
  const out = Array.from(map.values());
  out.sort((a, b) => {
    const na = parseChapterNumber(a.chapter);
    const nb = parseChapterNumber(b.chapter);
    if (!isNaN(na) && !isNaN(nb) && na !== nb) return nb - na;
    return String(b.publishAt).localeCompare(String(a.publishAt));
  });
  return out;
}

module.exports = {
  normalizeTitle,
  mdGetManga,
  mdGetChapters,
  mdGetPages,
  ckSearch,
  ckGetChapters,
  ckGetPages,
  msSearch,
  msGetChapters,
  msGetPages,
  mergeChapters,
  buildCompleteView
};
