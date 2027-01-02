const express = require("express");
const router = express.Router();
const dbm = require("./db");

const UA = "KomikuNesia-Hybrid/6.0 (https://github.com/metamot3-web/Manga-web)";
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || "";
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || "";
const GITHUB_CLIENT_ID = process.env.GITHUB_CLIENT_ID || "";
const GITHUB_CLIENT_SECRET = process.env.GITHUB_CLIENT_SECRET || "";
const BASE_URL = process.env.BASE_URL || "";

function baseUrlFromReq(req) {
  if (BASE_URL) return BASE_URL.replace(/\/$/, "");
  const proto = req.headers["x-forwarded-proto"] || "http";
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  return proto + "://" + host;
}

router.get("/api/auth/google", (req, res) => {
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
    return res.status(400).json({ status: false, message: "Login Google belum dikonfigurasi" });
  }
  const redirectUri = baseUrlFromReq(req) + "/api/auth/google/callback";
  res.redirect("https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    prompt: "select_account"
  }).toString());
});

router.get("/api/auth/google/callback", async (req, res) => {
  try {
    if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) return res.redirect("/#profile");
    const redirectUri = baseUrlFromReq(req) + "/api/auth/google/callback";
    const tr = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code: req.query.code || "",
        client_id: GOOGLE_CLIENT_ID,
        client_secret: GOOGLE_CLIENT_SECRET,
        redirect_uri: redirectUri,
        grant_type: "authorization_code"
      }).toString()
    });
    const tj = await tr.json();
    if (!tj.access_token) return res.redirect("/#profile");
    const pr = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: "Bearer " + tj.access_token }
    });
    const prof = await pr.json();
    if (!prof.email) return res.redirect("/#profile");

    const db = dbm.loadDb();
    let user = db.users.find(u => u.provider === "google" && u.providerId === String(prof.id)) ||
               db.users.find(u => u.email === prof.email.toLowerCase().trim());
    if (!user) {
      user = dbm.createUser(db, {
        email: prof.email,
        name: prof.name || prof.email.split("@")[0],
        provider: "google",
        providerId: String(prof.id),
        avatar: prof.picture || ""
      });
    } else {
      user.provider = "google";
      user.providerId = String(prof.id);
      if (prof.picture) user.avatar = prof.picture;
    }
    const token = dbm.createSession(db, user.id);
    dbm.saveDb(db);
    res.setHeader("Set-Cookie", "session=" + token + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000");
    res.redirect("/#profile");
  } catch {
    res.redirect("/#profile");
  }
});

router.get("/api/auth/github", (req, res) => {
  if (!GITHUB_CLIENT_ID || !GITHUB_CLIENT_SECRET) {
    return res.status(400).json({ status: false, message: "Login GitHub belum dikonfigurasi" });
  }
  const redirectUri = baseUrlFromReq(req) + "/api/auth/github/callback";
  res.redirect("https://github.com/login/oauth/authorize?" + new URLSearchParams({
    client_id: GITHUB_CLIENT_ID,
    redirect_uri: redirectUri,
    scope: "read:user user:email"
  }).toString());
});

router.get("/api/auth/github/callback", async (req, res) => {
  try {
    if (!GITHUB_CLIENT_ID || !GITHUB_CLIENT_SECRET) return res.redirect("/#profile");
    const redirectUri = baseUrlFromReq(req) + "/api/auth/github/callback";
    const tr = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({
        client_id: GITHUB_CLIENT_ID,
        client_secret: GITHUB_CLIENT_SECRET,
        code: req.query.code || "",
        redirect_uri: redirectUri
      })
    });
    const tj = await tr.json();
    if (!tj.access_token) return res.redirect("/#profile");
    const ur = await fetch("https://api.github.com/user", {
      headers: { Authorization: "Bearer " + tj.access_token, "User-Agent": UA }
    });
    const prof = await ur.json();
    let email = prof.email;
    if (!email) {
      const er = await fetch("https://api.github.com/user/emails", {
        headers: { Authorization: "Bearer " + tj.access_token, "User-Agent": UA }
      });
      const em = await er.json().catch(() => []);
      const p = Array.isArray(em) ? (em.find(e => e.primary) || em[0]) : null;
      email = p ? p.email : (prof.login + "@users.noreply.github.com");
    }
    const db = dbm.loadDb();
    let user = db.users.find(u => u.provider === "github" && u.providerId === String(prof.id)) ||
               db.users.find(u => u.email === String(email).toLowerCase().trim());
    if (!user) {
      user = dbm.createUser(db, {
        email,
        name: prof.name || prof.login || "GitHub User",
        provider: "github",
        providerId: String(prof.id),
        avatar: prof.avatar_url || ""
      });
    } else {
      user.provider = "github";
      user.providerId = String(prof.id);
      if (prof.avatar_url) user.avatar = prof.avatar_url;
    }
    const token = dbm.createSession(db, user.id);
    dbm.saveDb(db);
    res.setHeader("Set-Cookie", "session=" + token + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000");
    res.redirect("/#profile");
  } catch {
    res.redirect("/#profile");
  }
});

module.exports = router;
