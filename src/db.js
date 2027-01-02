const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const DATA_DIR = path.join(__dirname, "..", "data");
const DB_FILE = path.join(DATA_DIR, "db.json");
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(DB_FILE)) fs.writeFileSync(DB_FILE, JSON.stringify({ users: [], sessions: {}, userData: {} }, null, 2));

function defaultUserData() {
  return {
    favs: [], hist: [], streak: null,
    readTotal: 0, readWeekly: 0,
    chess: { elo: 1000, games: 0, wins: 0, weeklyWins: 0 },
    reversi: { wins: 0, weeklyWins: 0 },
    best2048: 0, best2048Weekly: 0,
    weekStart: 0
  };
}
function ensureUserData(db, userId) {
  const d = db.userData[userId] || defaultUserData();
  d.favs = d.favs || [];
  d.hist = d.hist || [];
  d.chess = d.chess || { elo: 1000, games: 0, wins: 0, weeklyWins: 0 };
  d.reversi = d.reversi || { wins: 0, weeklyWins: 0 };
  d.readTotal = d.readTotal || 0;
  d.readWeekly = d.readWeekly || 0;
  d.best2048 = d.best2048 || 0;
  d.best2048Weekly = d.best2048Weekly || 0;
  d.weekStart = d.weekStart || 0;
  db.userData[userId] = d;
  return d;
}
function loadDb() {
  try {
    const db = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
    db.users = db.users || [];
    db.sessions = db.sessions || {};
    db.userData = db.userData || {};
    for (const u of db.users) ensureUserData(db, u.id);
    return db;
  } catch {
    return { users: [], sessions: {}, userData: {} };
  }
}
function saveDb(db) {
  try { fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2)); } catch (e) { console.error(e.message); }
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
  ensureUserData(db, user.id);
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
  return db.users.find(u => u.id === sess.userId) || null;
}
function publicUser(u) {
  return { id: u.id, email: u.email, name: u.name, provider: u.provider, avatar: u.avatar };
}
function weekStartWIB() {
  const now = new Date();
  const wib = new Date(now.getTime() + 7 * 3600 * 1000);
  const day = wib.getUTCDay();
  const diff = (day === 0 ? 7 : day) - 1;
  const mondayWib = Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth(), wib.getUTCDate() - diff, 0, 0, 0);
  return mondayWib - 7 * 3600 * 1000;
}
function resetWeeklyIfNeeded(d) {
  const ws = weekStartWIB();
  if (d.weekStart !== ws) {
    d.weekStart = ws;
    d.readWeekly = 0;
    d.chess.weeklyWins = 0;
    d.reversi.weeklyWins = 0;
    d.best2048Weekly = 0;
  }
}
module.exports = {
  loadDb, saveDb, ensureUserData, hashPassword, createUser, createSession,
  getUserFromReq, publicUser, weekStartWIB, resetWeeklyIfNeeded
};
