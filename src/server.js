const express = require("express");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;
const MD_API = "https://api.mangadex.org";
const UA = "KomikuNesia/5.0 (https://github.com/metamot3-web/Manga-web)";

const DATA_DIR = path.join(__dirname, "..", "data");
const DB_FILE = path.join(DATA_DIR, "db.json");

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(DB_FILE)) {
  fs.writeFileSync(DB_FILE, JSON.stringify({ users: [], sessions: {}, userData: {} }, null, 2));
}

function loadDb() {
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
  } catch {
    return { users: [], sessions: {}, userData: {} };
  }
}

function saveDb(db) {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
  } catch (e) {
    console.error("Gagal simpan db:", e.message);
  }
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}

function createUser(db, { email, password, name, provider, providerId, avatar }) {
  const salt = crypto.randomBytes(16).toString("hex");
  const user = {
    id: crypto.randomBytes(12).toString("hex"),
    email: (email || "").toLowerCase().trim(),
    name: name || (email ? email.split("@")[0] : "User"),
    provider: provider || "email",
    providerId: providerId || "",
    avatar: avatar || "",
    salt,
    passwordHash: password ? hashPassword(password, salt) : "",
    createdAt: Date.now()
  };
  db.users.push(user);
  if (!db.userData[user.id]) db.userData[user.id] = { favs: [], hist: [] };
  return user;
}

function createSession(db, userId) {
  const token = crypto.randomBytes(32).toString("hex");
  db.sessions[token] = { userId, createdAt: Date.now() };
  return token;
}

function getUserFromReq(req, db) {
  const cookie = req.headers.cookie || "";
  const m = cookie.match(/(?:^|;\s*)session=([^;]+)/);
  if (!m) return null;
  const token = decodeURIComponent(m[1]);
  const sess = db.sessions[token];
  if (!sess) return null;
  const user = db.users.find((u) => u.id === sess.userId);
  return user || null;
}

function publicUser(u) {
  return { id: u.id, email: u.email, name: u.name, provider: u.provider, avatar: u.avatar };
}

app.use(express.json({ limit: "1mb" }));
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  next();
});

// ================= AUTH: EMAIL =================
app.post("/api/auth/register", (req, res) => {
  const db = loadDb();
  const { email, password, name } = req.body || {};
  if (!email || !password) return res.status(400).json({ status: false, message: "Email dan password wajib diisi" });
  if (password.length < 6) return res.status(400).json({ status: false, message: "Password minimal 6 karakter" });
  const exists = db.users.find((u) => u.email === email.toLowerCase().trim());
  if (exists) return res.status(400).json({ status: false, message: "Email sudah terdaftar" });

  const user = createUser(db, { email, password, name, provider: "email" });
  const token = createSession(db, user.id);
  saveDb(db);

  res.setHeader("Set-Cookie", "session=" + token + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000");
  res.json({ status: true, user: publicUser(user) });
});

app.post("/api/auth/login", (req, res) => {
  const db = loadDb();
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ status: false, message: "Email dan password wajib diisi" });

  const user = db.users.find((u) => u.email === email.toLowerCase().trim() && u.provider === "email");
  if (!user) return res.status(401).json({ status: false, message: "Email atau password salah" });

  const hash = hashPassword(password, user.salt);
  if (hash !== user.passwordHash) return res.status(401).json({ status: false, message: "Email atau password salah" });

  const token = createSession(db, user.id);
  saveDb(db);
  res.setHeader("Set-Cookie", "session=" + token + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000");
  res.json({ status: true, user: publicUser(user) });
});

app.post("/api/auth/logout", (req, res) => {
  const db = loadDb();
  const cookie = req.headers.cookie || "";
  const m = cookie.match(/(?:^|;\s*)session=([^;]+)/);
  if (m) {
    delete db.sessions[decodeURIComponent(m[1])];
    saveDb(db);
  }
  res.setHeader("Set-Cookie", "session=; Path=/; HttpOnly; Max-Age=0");
  res.json({ status: true });
});

app.get("/api/auth/me", (req, res) => {
  const db = loadDb();
  const user = getUserFromReq(req, db);
  if (!user) return res.json({ status: true, user: null });
  res.json({ status: true, user: publicUser(user) });
});

// ================= AUTH: GOOGLE =================
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || "";
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || "";
const BASE_URL = process.env.BASE_URL || "";

function baseUrlFromReq(req) {
  if (BASE_URL) return BASE_URL.replace(/\/$/, "");
  const proto = req.headers["x-forwarded-proto"] || "http";
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  return proto + "://" + host;
}

app.get("/api/auth/google", (req, res) => {
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
    return res.status(400).json({ status: false, message: "Login Google belum dikonfigurasi (GOOGLE_CLIENT_ID/SECRET kosong)" });
  }
  const redirectUri = baseUrlFromReq(req) + "/api/auth/google/callback";
  const url = "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    prompt: "select_account"
  }).toString();
  res.redirect(url);
});

app.get("/api/auth/google/callback", async (req, res) => {
  try {
    if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) return res.redirect("/#login?err=google_not_config");
    const code = req.query.code;
    if (!code) return res.redirect("/#login?err=no_code");
    const redirectUri = baseUrlFromReq(req) + "/api/auth/google/callback";

    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: GOOGLE_CLIENT_ID,
        client_secret: GOOGLE_CLIENT_SECRET,
        redirect_uri: redirectUri,
        grant_type: "authorization_code"
      }).toString()
    });
    const tokenJson = await tokenRes.json();
    if (!tokenJson.access_token) return res.redirect("/#login?err=google_token");

    const profRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: "Bearer " + tokenJson.access_token }
    });
    const prof = await profRes.json();
    if (!prof.email) return res.redirect("/#login?err=google_profile");

    const db = loadDb();
    let user = db.users.find((u) => u.provider === "google" && u.providerId === prof.id);
    if (!user) {
      user = db.users.find((u) => u.email === prof.email.toLowerCase().trim());
      if (user) {
        user.provider = "google";
        user.providerId = prof.id;
        if (prof.picture) user.avatar = prof.picture;
      } else {
        user = createUser(db, {
          email: prof.email,
          name: prof.name || prof.email.split("@")[0],
          provider: "google",
          providerId: prof.id,
          avatar: prof.picture || ""
        });
      }
    }
    const token = createSession(db, user.id);
    saveDb(db);
    res.setHeader("Set-Cookie", "session=" + token + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000");
    res.redirect("/#profile");
  } catch (e) {
    res.redirect("/#login?err=google_fail");
  }
});

// ================= AUTH: GITHUB =================
const GITHUB_CLIENT_ID = process.env.GITHUB_CLIENT_ID || "";
const GITHUB_CLIENT_SECRET = process.env.GITHUB_CLIENT_SECRET || "";

app.get("/api/auth/github", (req, res) => {
  if (!GITHUB_CLIENT_ID || !GITHUB_CLIENT_SECRET) {
    return res.status(400).json({ status: false, message: "Login GitHub belum dikonfigurasi (GITHUB_CLIENT_ID/SECRET kosong)" });
  }
  const redirectUri = baseUrlFromReq(req) + "/api/auth/github/callback";
  const url = "https://github.com/login/oauth/authorize?" + new URLSearchParams({
    client_id: GITHUB_CLIENT_ID,
    redirect_uri: redirectUri,
    scope: "read:user user:email"
  }).toString();
  res.redirect(url);
});

app.get("/api/auth/github/callback", async (req, res) => {
  try {
    if (!GITHUB_CLIENT_ID || !GITHUB_CLIENT_SECRET) return res.redirect("/#login?err=github_not_config");
    const code = req.query.code;
    if (!code) return res.redirect("/#login?err=no_code");
    const redirectUri = baseUrlFromReq(req) + "/api/auth/github/callback";

    const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({
        client_id: GITHUB_CLIENT_ID,
        client_secret: GITHUB_CLIENT_SECRET,
        code,
        redirect_uri: redirectUri
      })
    });
    const tokenJson = await tokenRes.json();
    if (!tokenJson.access_token) return res.redirect("/#login?err=github_token");

    const userRes = await fetch("https://api.github.com/user", {
      headers: { Authorization: "Bearer " + tokenJson.access_token, "User-Agent": UA }
    });
    const prof = await userRes.json();

    let email = prof.email;
    if (!email) {
      const emailRes = await fetch("https://api.github.com/user/emails", {
        headers: { Authorization: "Bearer " + tokenJson.access_token, "User-Agent": UA }
      });
      const emails = await emailRes.json().catch(() => []);
      const primary = Array.isArray(emails) ? (emails.find((e) => e.primary) || emails[0]) : null;
      email = primary ? primary.email : (prof.login + "@users.noreply.github.com");
    }

    const db = loadDb();
    let user = db.users.find((u) => u.provider === "github" && u.providerId === String(prof.id));
    if (!user) {
      user = db.users.find((u) => u.email === String(email).toLowerCase().trim());
      if (user) {
        user.provider = "github";
        user.providerId = String(prof.id);
        if (prof.avatar_url) user.avatar = prof.avatar_url;
      } else {
        user = createUser(db, {
          email,
          name: prof.name || prof.login || "GitHub User",
          provider: "github",
          providerId: String(prof.id),
          avatar: prof.avatar_url || ""
        });
      }
    }
    const token = createSession(db, user.id);
    saveDb(db);
    res.setHeader("Set-Cookie", "session=" + token + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000");
    res.redirect("/#profile");
  } catch (e) {
    res.redirect("/#login?err=github_fail");
  }
});

// ================= USER DATA SYNC =================
app.get("/api/user/data", (req, res) => {
  const db = loadDb();
  const user = getUserFromReq(req, db);
  if (!user) return res.status(401).json({ status: false, message: "Belum login" });
  const d = db.userData[user.id] || { favs: [], hist: [] };
  res.json({ status: true, data: d });
});

app.post("/api/user/data", (req, res) => {
  const db = loadDb();
  const user = getUserFromReq(req, db);
  if (!user) return res.status(401).json({ status: false, message: "Belum login" });
  const { favs, hist, streak } = req.body || {};
  db.userData[user.id] = {
    favs: Array.isArray(favs) ? favs.slice(0, 200) : [],
    hist: Array.isArray(hist) ? hist.slice(0, 200) : [],
    streak: streak && typeof streak === "object"
      ? { count: Number(streak.count) || 0, lastReadAt: Number(streak.lastReadAt) || 0 }
      : null
  };
  saveDb(db);
  res.json({ status: true });
});

// ================= MANGADEX API (1 SUMBER) =================
const cache = new Map();
const CACHE_TTL = 6 * 60 * 1000;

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

async function mdFetch(url) {
  const res = await fetch(url, {
    headers: { "User-Agent": UA, "Accept": "application/json" }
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
      name: (t.attributes && t.attributes.name && (t.attributes.name.en || Object.values(t.attributes.name)[0])) || ""
    }))
  };
}

app.get("/api/health", (req, res) => {
  res.json({ status: true, source: "mangadex", ads: false });
});

app.get("/api/home", async (req, res) => {
  try {
    const mode = ["latest", "rating"].includes(req.query.mode) ? req.query.mode : "popular";
    const limit = 20;
    let offset = req.query.offset !== undefined ? Math.max(0, parseInt(req.query.offset || "0", 10)) : null;
    const random = req.query.random === "1" || req.query.random === "true";
    if (offset === null) offset = random ? Math.floor(Math.random() * 50) * limit : 0;

    const cKey = "home2:" + mode + ":" + offset + ":" + limit;
    const cached = getCache(cKey);
    if (cached) return res.json({ status: true, data: cached.data, nextOffset: cached.nextOffset, total: cached.total });

    const params = new URLSearchParams();
    params.set("limit", String(limit));
    params.set("offset", String(offset));
    params.append("includes[]", "cover_art");
    params.append("includes[]", "author");
    params.append("contentRating[]", "safe");
    params.append("contentRating[]", "suggestive");
    params.append("contentRating[]", "erotica");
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
    const total = json.total || data.length;
    const nextOffset = items.length === limit ? offset + limit : null;
    setCache(cKey, { data, nextOffset, total });
    res.json({ status: true, data, nextOffset, total });
  } catch (err) {
    res.status(502).json({ status: false, message: "Gagal ambil data: " + err.message });
  }
});

app.get("/api/tags", async (req, res) => {
  try {
    const cached = getCache("tags3");
    if (cached) return res.json({ status: true, data: cached });
    const json = await mdFetch(MD_API + "/manga/tag");
    const data = (json.data || [])
      .filter((t) => t && t.attributes && t.attributes.group !== "content")
      .map((t) => ({
        id: t.id,
        name: (t.attributes.name && (t.attributes.name.en || Object.values(t.attributes.name)[0])) || "",
        group: t.attributes.group || "other"
      }))
      .filter((t) => t.name)
      .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
    setCache("tags3", data);
    res.json({ status: true, data });
  } catch (err) {
    res.status(502).json({ status: false, message: "Gagal ambil genre: " + err.message });
  }
});

app.get("/api/search", async (req, res) => {
  try {
    const q = (req.query.q || "").trim();
    const lang = (req.query.lang || "").trim();
    const page = Math.max(0, parseInt(req.query.page || "0", 10));
    const limit = 20;

    let tagList = [];
    const rawTags = req.query.tags;
    if (Array.isArray(rawTags)) tagList = rawTags;
    else if (typeof rawTags === "string" && rawTags.trim()) tagList = rawTags.split(",");
    if (req.query.tag) tagList.push(req.query.tag);
    tagList = Array.from(new Set(tagList.map((s) => String(s).trim()).filter(Boolean)));

    const params = new URLSearchParams();
    params.set("limit", String(limit));
    params.set("offset", String(page * limit));
    params.append("includes[]", "cover_art");
    params.append("includes[]", "author");
    params.append("contentRating[]", "safe");
    params.append("contentRating[]", "suggestive");
    params.append("contentRating[]", "erotica");
    if (q) params.set("title", q);
    for (const t of tagList) params.append("includedTags[]", t);
    if (tagList.length > 1) params.set("includedTagsMode", "OR");
    if (lang === "id" || lang === "en") params.append("availableTranslatedLanguage[]", lang);

    const json = await mdFetch(MD_API + "/manga?" + params.toString());
    const data = (json.data || []).map(shapeManga);
    res.json({ status: true, data, total: json.total || data.length });
  } catch (err) {
    res.status(502).json({ status: false, message: "Pencarian gagal: " + err.message });
  }
});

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

app.get("/api/manga/:id/chapters", async (req, res) => {
  try {
    const id = req.params.id;
    const cKey = "chapters2:" + id;
    const cached = getCache(cKey);
    if (cached) return res.json({ status: true, data: cached });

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
      const json = await mdFetch(MD_API + "/manga/" + id + "/feed?" + params.toString());
      const pageData = json.data || [];
      all = all.concat(pageData);
      if (typeof json.total === "number") total = json.total;
      if (pageData.length < limit) break;
      offset += limit;
    }

    const mapped = all.map((ch) => {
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
        readable: !ext.trim()
      };
    });

    const idOnly = mapped.filter((c) => c.lang === "id");
    const enOnly = mapped.filter((c) => c.lang === "en");

    const map = new Map();
    for (const ch of enOnly) {
      const n = parseFloat(ch.chapter);
      map.set(isNaN(n) ? ch.chapter : String(n), ch);
    }
    for (const ch of idOnly) {
      const n = parseFloat(ch.chapter);
      map.set(isNaN(n) ? ch.chapter : String(n), ch);
    }
    const complete = Array.from(map.values()).sort((a, b) => {
      const na = parseFloat(a.chapter), nb = parseFloat(b.chapter);
      if (!isNaN(na) && !isNaN(nb) && na !== nb) return nb - na;
      return String(b.publishAt).localeCompare(String(a.publishAt));
    });

    const payload = {
      chapters: complete,
      idChapters: idOnly,
      enChapters: enOnly,
      sources: { mangadex: mapped.length, comick: 0, mangasee: 0 },
      rawTotal: mapped.length
    };
    setCache(cKey, payload);
    res.json({ status: true, data: payload });
  } catch (err) {
    res.status(502).json({ status: false, message: "Gagal ambil chapter: " + err.message });
  }
});

app.get("/api/chapter/:id/pages", async (req, res) => {
  try {
    const id = decodeURIComponent(req.params.id).replace(/^md:/, "");
    const cKey = "pages:" + id;
    const cached = getCache(cKey);
    if (cached) return res.json({ status: true, data: cached });

    const json = await mdFetch(MD_API + "/at-home/server/" + id + "?forcePort443=true");
    const baseUrl = json.baseUrl;
    const hash = json.chapter && json.chapter.hash;
    const high = (json.chapter && json.chapter.data) || [];
    const saver = (json.chapter && json.chapter.dataSaver) || [];
    if (!baseUrl || !hash || !high.length) {
      return res.status(404).json({ status: false, message: "Chapter eksternal / tidak punya gambar." });
    }
    const pages = high.map((file, i) => ({
      normal: baseUrl + "/data/" + hash + "/" + file,
      saver: saver[i] ? baseUrl + "/data-saver/" + hash + "/" + saver[i] : null
    }));
    setCache(cKey, pages);
    res.json({ status: true, data: pages });
  } catch (err) {
    res.status(404).json({ status: false, message: "Gagal ambil halaman: " + err.message });
  }
});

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

app.patch("/api/auth/profile", (req, res) => {
  const db = loadDb();
  const user = getUserFromReq(req, db);
  if (!user) return res.status(401).json({ status: false, message: "Belum login" });
  const body = req.body || {};
  if (typeof body.name === "string" && body.name.trim()) {
    user.name = body.name.trim().slice(0, 60);
  }
  if (typeof body.avatar === "string") {
    if (body.avatar === "") user.avatar = "";
    else if (body.avatar.startsWith("data:image/") && body.avatar.length < 200 * 1024) {
      user.avatar = body.avatar;
    } else {
      return res.status(400).json({ status: false, message: "Avatar harus gambar base64 < 200KB" });
    }
  }
  saveDb(db);
  res.json({ status: true, user: publicUser(user) });
});

app.post("/api/auth/change-password", (req, res) => {
  const db = loadDb();
  const user = getUserFromReq(req, db);
  if (!user) return res.status(401).json({ status: false, message: "Belum login" });
  if (user.provider !== "email") return res.status(400).json({ status: false, message: "Akun OAuth tidak bisa ganti password di sini" });
  const { oldPassword, newPassword } = req.body || {};
  if (!oldPassword || !newPassword) return res.status(400).json({ status: false, message: "Lengkapi password lama dan baru" });
  if (newPassword.length < 6) return res.status(400).json({ status: false, message: "Password baru minimal 6 karakter" });
  if (hashPassword(oldPassword, user.salt) !== user.passwordHash) {
    return res.status(400).json({ status: false, message: "Password lama salah" });
  }
  const newSalt = crypto.randomBytes(16).toString("hex");
  user.salt = newSalt;
  user.passwordHash = hashPassword(newPassword, newSalt);
  saveDb(db);
  res.json({ status: true });
});

app.delete("/api/auth/account", (req, res) => {
  const db = loadDb();
  const user = getUserFromReq(req, db);
  if (!user) return res.status(401).json({ status: false, message: "Belum login" });
  db.users = db.users.filter((u) => u.id !== user.id);
  delete db.userData[user.id];
  for (const token of Object.keys(db.sessions)) {
    if (db.sessions[token].userId === user.id) delete db.sessions[token];
  }
  saveDb(db);
  res.setHeader("Set-Cookie", "session=; Path=/; HttpOnly; Max-Age=0");
  res.json({ status: true });
});

app.use(express.static(path.join(__dirname, "..", "public")));
app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "..", "public", "index.html"));
});

app.listen(PORT, () => {
  console.log("Server MangaDex + Auth berjalan di http://localhost:" + PORT);
});
