const express = require("express");
const router = express.Router();
const dbm = require("./db");

router.post("/api/leaderboard/read", (req, res) => {
  const db = dbm.loadDb();
  const user = dbm.getUserFromReq(req, db);
  if (!user) return res.status(401).json({ status: false, message: "Belum login" });
  const d = dbm.ensureUserData(db, user.id);
  dbm.resetWeeklyIfNeeded(d);
  const sec = Math.max(0, Math.min(3600, Number((req.body || {}).seconds) || 0));
  d.readTotal += sec;
  d.readWeekly += sec;
  dbm.saveDb(db);
  res.json({ status: true, readTotal: d.readTotal, readWeekly: d.readWeekly });
});

router.post("/api/leaderboard/game", (req, res) => {
  const db = dbm.loadDb();
  const user = dbm.getUserFromReq(req, db);
  if (!user) return res.status(401).json({ status: false, message: "Belum login" });
  const d = dbm.ensureUserData(db, user.id);
  dbm.resetWeeklyIfNeeded(d);
  const b = req.body || {};
  const game = b.game;
  const result = b.result;

  if (game === "chess") {
    let change = 0;
    if (d.chess.games < 2) {
      if (result === "win") change = 100;
      else if (result === "lose") change = -90;
    } else {
      const opp = Number(b.opponentElo) || 1000;
      const exp = 1 / (1 + Math.pow(10, (opp - d.chess.elo) / 400));
      if (result === "win") change = Math.max(10, Math.min(64, Math.round(64 * (1 - exp))));
      else if (result === "lose") change = -90;
    }
    d.chess.elo = Math.max(100, d.chess.elo + change);
    d.chess.games += 1;
    if (result === "win") {
      d.chess.wins += 1;
      d.chess.weeklyWins += 1;
    }
    dbm.saveDb(db);
    return res.json({ status: true, elo: d.chess.elo, change, games: d.chess.games });
  }

  if (game === "reversi") {
    if (result === "win") {
      d.reversi.wins += 1;
      d.reversi.weeklyWins += 1;
      dbm.saveDb(db);
    }
    return res.json({ status: true, wins: d.reversi.wins });
  }

  if (game === "2048") {
    const score = Math.max(0, Math.floor(Number(b.score) || 0));
    if (score > d.best2048) d.best2048 = score;
    if (score > d.best2048Weekly) d.best2048Weekly = score;
    dbm.saveDb(db);
    return res.json({ status: true, best: d.best2048 });
  }

  res.status(400).json({ status: false, message: "Game tidak dikenal" });
});

router.get("/api/leaderboard", (req, res) => {
  const db = dbm.loadDb();
  const type = req.query.type || "read";
  const period = req.query.period === "weekly" ? "weekly" : "all";
  const ws = dbm.weekStartWIB();
  const entries = [];

  for (const u of db.users) {
    const d = dbm.ensureUserData(db, u.id);
    dbm.resetWeeklyIfNeeded(d);
    const weekly = d.weekStart === ws;
    let value = 0;
    if (type === "read") value = period === "weekly" ? (weekly ? d.readWeekly : 0) : d.readTotal;
    else if (type === "chess") value = period === "weekly" ? (weekly ? d.chess.weeklyWins : 0) : d.chess.elo;
    else if (type === "reversi") value = period === "weekly" ? (weekly ? d.reversi.weeklyWins : 0) : d.reversi.wins;
    else if (type === "2048") value = period === "weekly" ? (weekly ? d.best2048Weekly : 0) : d.best2048;
    if (value > 0) entries.push({ name: u.name, avatar: u.avatar, value, userId: u.id });
  }

  entries.sort((a, b) => b.value - a.value);
  res.json({ status: true, data: entries.slice(0, 50), type, period });
});

module.exports = router;
