const express = require("express");
const router = express.Router();
const dbm = require("./db");

router.post("/api/auth/register", (req, res) => {
  const db = dbm.loadDb();
  const { email, password, name } = req.body || {};
  if (!email || !password) return res.status(400).json({ status: false, message: "Email dan password wajib diisi" });
  if (password.length < 6) return res.status(400).json({ status: false, message: "Password minimal 6 karakter" });
  if (db.users.find(u => u.email === email.toLowerCase().trim())) return res.status(400).json({ status: false, message: "Email sudah terdaftar" });
  const user = dbm.createUser(db, { email, password, name, provider: "email" });
  const token = dbm.createSession(db, user.id);
  dbm.saveDb(db);
  res.setHeader("Set-Cookie", "session=" + token + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000");
  res.json({ status: true, user: dbm.publicUser(user) });
});

router.post("/api/auth/login", (req, res) => {
  const db = dbm.loadDb();
  const { email, password } = req.body || {};
  const user = db.users.find(u => u.email === (email || "").toLowerCase().trim() && u.provider === "email");
  if (!user || dbm.hashPassword(password || "", user.salt) !== user.passwordHash) {
    return res.status(401).json({ status: false, message: "Email atau password salah" });
  }
  const token = dbm.createSession(db, user.id);
  dbm.saveDb(db);
  res.setHeader("Set-Cookie", "session=" + token + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000");
  res.json({ status: true, user: dbm.publicUser(user) });
});

router.post("/api/auth/logout", (req, res) => {
  const db = dbm.loadDb();
  const m = (req.headers.cookie || "").match(/(?:^|;\s*)session=([^;]+)/);
  if (m) { delete db.sessions[decodeURIComponent(m[1])]; dbm.saveDb(db); }
  res.setHeader("Set-Cookie", "session=; Path=/; HttpOnly; Max-Age=0");
  res.json({ status: true });
});

router.get("/api/auth/me", (req, res) => {
  const db = dbm.loadDb();
  const user = dbm.getUserFromReq(req, db);
  res.json({ status: true, user: user ? dbm.publicUser(user) : null });
});

router.patch("/api/auth/profile", (req, res) => {
  const db = dbm.loadDb();
  const user = dbm.getUserFromReq(req, db);
  if (!user) return res.status(401).json({ status: false, message: "Belum login" });
  const b = req.body || {};
  if (typeof b.name === "string" && b.name.trim()) user.name = b.name.trim().slice(0, 60);
  if (typeof b.avatar === "string") {
    if (b.avatar === "") user.avatar = "";
    else if (b.avatar.startsWith("data:image/") && b.avatar.length < 200 * 1024) user.avatar = b.avatar;
    else return res.status(400).json({ status: false, message: "Avatar harus gambar base64 < 200KB" });
  }
  dbm.saveDb(db);
  res.json({ status: true, user: dbm.publicUser(user) });
});

router.post("/api/auth/change-password", (req, res) => {
  const db = dbm.loadDb();
  const user = dbm.getUserFromReq(req, db);
  if (!user) return res.status(401).json({ status: false, message: "Belum login" });
  if (user.provider !== "email") return res.status(400).json({ status: false, message: "Akun OAuth tidak bisa ganti password" });
  const { oldPassword, newPassword } = req.body || {};
  if (!oldPassword || !newPassword) return res.status(400).json({ status: false, message: "Lengkapi password" });
  if (newPassword.length < 6) return res.status(400).json({ status: false, message: "Password baru minimal 6 karakter" });
  if (dbm.hashPassword(oldPassword, user.salt) !== user.passwordHash) return res.status(400).json({ status: false, message: "Password lama salah" });
  const salt = require("crypto").randomBytes(16).toString("hex");
  user.salt = salt;
  user.passwordHash = dbm.hashPassword(newPassword, salt);
  dbm.saveDb(db);
  res.json({ status: true });
});

router.delete("/api/auth/account", (req, res) => {
  const db = dbm.loadDb();
  const user = dbm.getUserFromReq(req, db);
  if (!user) return res.status(401).json({ status: false, message: "Belum login" });
  db.users = db.users.filter(u => u.id !== user.id);
  delete db.userData[user.id];
  for (const t of Object.keys(db.sessions)) if (db.sessions[t].userId === user.id) delete db.sessions[t];
  dbm.saveDb(db);
  res.setHeader("Set-Cookie", "session=; Path=/; HttpOnly; Max-Age=0");
  res.json({ status: true });
});

router.get("/api/user/data", (req, res) => {
  const db = dbm.loadDb();
  const user = dbm.getUserFromReq(req, db);
  if (!user) return res.status(401).json({ status: false, message: "Belum login" });
  const d = dbm.ensureUserData(db, user.id);
  dbm.resetWeeklyIfNeeded(d);
  dbm.saveDb(db);
  res.json({ status: true, data: { favs: d.favs, hist: d.hist, streak: d.streak } });
});

router.post("/api/user/data", (req, res) => {
  const db = dbm.loadDb();
  const user = dbm.getUserFromReq(req, db);
  if (!user) return res.status(401).json({ status: false, message: "Belum login" });
  const d = dbm.ensureUserData(db, user.id);
  const b = req.body || {};
  if (Array.isArray(b.favs)) d.favs = b.favs.slice(0, 200);
  if (Array.isArray(b.hist)) d.hist = b.hist.slice(0, 200);
  if (b.streak && typeof b.streak === "object") {
    d.streak = { count: Number(b.streak.count) || 0, lastReadAt: Number(b.streak.lastReadAt) || 0 };
  }
  dbm.saveDb(db);
  res.json({ status: true });
});

router.get("/api/user/stats", (req, res) => {
  const db = dbm.loadDb();
  const user = dbm.getUserFromReq(req, db);
  if (!user) return res.status(401).json({ status: false, message: "Belum login" });
  const d = dbm.ensureUserData(db, user.id);
  dbm.resetWeeklyIfNeeded(d);
  dbm.saveDb(db);
  res.json({ status: true, stats: {
    readTotal: d.readTotal, readWeekly: d.readWeekly,
    chessElo: d.chess.elo, chessGames: d.chess.games, chessWins: d.chess.wins, chessWeeklyWins: d.chess.weeklyWins,
    reversiWins: d.reversi.wins, reversiWeeklyWins: d.reversi.weeklyWins,
    best2048: d.best2048, best2048Weekly: d.best2048Weekly
  }});
});

module.exports = router;
