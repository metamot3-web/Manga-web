const UA = "KomikuNesia-Hybrid/6.0 (https://github.com/metamot3-web/Manga-web)";
const BASE = "https://api.comick.io";
let failures = 0;
let openUntil = 0;
const TIMEOUT = 4500;

async function fetchJson(url, ms = TIMEOUT) {
  if (Date.now() < openUntil) throw new Error("Comick circuit open");
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        "User-Agent": UA,
        "Accept": "application/json",
        "Referer": "https://comick.io/",
        "Origin": "https://comick.io"
      }
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const json = await res.json();
    failures = 0;
    return json;
  } catch (e) {
    failures++;
    if (failures >= 3) {
      openUntil = Date.now() + 10 * 60 * 1000;
      failures = 0;
    }
    throw e;
  } finally {
    clearTimeout(t);
  }
}

function mapCountry(country) {
  const c = String(country || "").toUpperCase();
  if (c === "JP") return "ja";
  if (c === "KR") return "ko";
  if (c === "CN" || c === "HK" || c === "TW") return "zh";
  if (c === "ID") return "id";
  return "other";
}

function coverUrl(b2key) {
  if (!b2key) return "";
  if (String(b2key).startsWith("http")) return b2key;
  return "https://meo.comick.pictures/" + b2key;
}

async function search(q, page = 1, limit = 20) {
  const url = BASE + "/v1.0/search?q=" + encodeURIComponent(q) + "&limit=" + limit + "&page=" + page;
  const json = await fetchJson(url);
  const arr = Array.isArray(json) ? json : (json.data || []);
  return arr.map(item => ({
    id: "ck:" + (item.hid || item.slug),
    hid: item.hid,
    title: item.title || item.slug || "Tanpa Judul",
    description: item.desc || "",
    status: item.status || "unknown",
    year: item.year || null,
    author: item.author || "",
    cover: coverUrl(item.md_covers && item.md_covers[0] ? item.md_covers[0].b2key : ""),
    origin: mapCountry(item.country),
    tags: (item.genres || []).map(g => ({ id: g.id || g.name, name: g.name || g })),
    source: "comick"
  }));
}

async function getComic(hid) {
  const url = BASE + "/comic/" + encodeURIComponent(hid);
  const json = await fetchJson(url);
  const c = json.comic || json;
  return {
    id: "ck:" + (c.hid || hid),
    hid: c.hid || hid,
    title: c.title || c.slug || "Tanpa Judul",
    description: c.desc || "",
    status: c.status || "unknown",
    year: c.year || null,
    author: c.author || "",
    cover: coverUrl(c.md_covers && c.md_covers[0] ? c.md_covers[0].b2key : ""),
    origin: mapCountry(c.country),
    tags: (c.genres || []).map(g => ({ id: g.id || g.name, name: g.name || g })),
    source: "comick"
  };
}

async function getChapters(hid, lang) {
  const out = [];
  for (let page = 1; page <= 5; page++) {
    const url = BASE + "/comic/" + encodeURIComponent(hid) + "/chapters?lang=" + encodeURIComponent(lang) + "&limit=100&page=" + page;
    const json = await fetchJson(url);
    const arr = Array.isArray(json) ? json : (json.chapters || json.data || []);
    if (!arr.length) break;
    for (const ch of arr) {
      out.push({
        id: "ck:" + (ch.hid || ch.id),
        chapter: ch.chap !== undefined && ch.chap !== null ? String(ch.chap) : "-",
        title: ch.title || "",
        lang: ch.lang || lang,
        pages: ch.pages || 0,
        group: ch.group_name || "Comick",
        publishAt: ch.created_at || "",
        source: "comick",
        externalUrl: "",
        readable: true
      });
    }
    if (arr.length < 100) break;
  }
  return out;
}

async function getChapterPages(hid) {
  const url = BASE + "/chapter/" + encodeURIComponent(hid);
  const json = await fetchJson(url);
  const ch = json.chapter || json;
  const imgs = ch.md_images || json.md_images || [];
  if (!imgs.length) throw new Error("No images");
  return imgs.map(img => {
    const key = img.b2key || img.url || "";
    const u = key.startsWith("http") ? key : ("https://meo.comick.pictures/" + key);
    return { normal: u, saver: u };
  });
}

module.exports = { search, getComic, getChapters, getChapterPages, mapCountry };
