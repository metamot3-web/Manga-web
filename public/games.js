(function () {
  let stopFn = null;
  window.stopCurrentGame = function () {
    if (typeof stopFn === "function") {
      try { stopFn(); } catch (e) {}
      stopFn = null;
    }
  };

  async function submitGameResult(payload) {
    try {
      const res = await fetch("/api/leaderboard/game", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (res.status === 401) return { ok: false, login: false };
      const json = await res.json().catch(() => ({}));
      return { ok: res.ok, login: true, ...json };
    } catch {
      return { ok: false, login: false };
    }
  }

  // ============ 2048 ============
  function start2048(mount) {
    let grid = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    let score = 0;
    let best = Number(localStorage.getItem("game2048_best") || "0") || 0;
    let over = false;

    mount.innerHTML =
      '<div class="board-wrap">' +
        '<div class="meta">Skor: <strong id="s2048">0</strong> - Terbaik: <strong id="b2048">' + best + '</strong></div>' +
        '<div class="grid-2048" id="grid2048"></div>' +
        '<div id="msg2048" class="meta"></div>' +
        '<div class="chips" style="justify-content:center">' +
          '<button class="btn secondary" id="up2048">Atas</button>' +
          '<button class="btn secondary" id="down2048">Bawah</button>' +
          '<button class="btn secondary" id="left2048">Kiri</button>' +
          '<button class="btn secondary" id="right2048">Kanan</button>' +
        '</div>' +
        '<button class="btn" id="reset2048">Main Ulang</button>' +
      '</div>';

    const gridEl = document.getElementById("grid2048");
    const scoreEl = document.getElementById("s2048");
    const bestEl = document.getElementById("b2048");
    const msgEl = document.getElementById("msg2048");

    function emptyCells() {
      const out = [];
      for (let i = 0; i < 16; i++) if (grid[i] === 0) out.push(i);
      return out;
    }
    function spawn() {
      const cells = emptyCells();
      if (!cells.length) return;
      const idx = cells[Math.floor(Math.random() * cells.length)];
      grid[idx] = Math.random() < 0.9 ? 2 : 4;
    }
    function render() {
      gridEl.innerHTML = grid.map((v) => {
        const colors = { 0: "#26303b", 2: "#3b4a5c", 4: "#4b5d73", 8: "#e08e45", 16: "#e06d3b", 32: "#e0533b", 64: "#d93829", 128: "#eab308", 256: "#ca8a04", 512: "#a16207", 1024: "#7c3aed", 2048: "#dc2626" };
        const bg = colors[v] || "#111827";
        return '<div class="cell-2048" style="background:' + bg + '">' + (v || "") + "</div>";
      }).join("");
      scoreEl.textContent = score;
      bestEl.textContent = best;
    }
    function slideRow(row) {
      let arr = row.filter((x) => x !== 0);
      for (let i = 0; i < arr.length - 1; i++) {
        if (arr[i] === arr[i + 1]) {
          arr[i] *= 2;
          score += arr[i];
          arr.splice(i + 1, 1);
        }
      }
      while (arr.length < 4) arr.push(0);
      return arr;
    }
    function move(dir) {
      if (over) return;
      const before = grid.slice().join(",");
      if (dir === "left" || dir === "right") {
        for (let r = 0; r < 4; r++) {
          let row = [grid[r * 4], grid[r * 4 + 1], grid[r * 4 + 2], grid[r * 4 + 3]];
          if (dir === "right") row.reverse();
          row = slideRow(row);
          if (dir === "right") row.reverse();
          for (let c = 0; c < 4; c++) grid[r * 4 + c] = row[c];
        }
      } else {
        for (let c = 0; c < 4; c++) {
          let col = [grid[c], grid[4 + c], grid[8 + c], grid[12 + c]];
          if (dir === "down") col.reverse();
          col = slideRow(col);
          if (dir === "down") col.reverse();
          for (let r = 0; r < 4; r++) grid[r * 4 + c] = col[r];
        }
      }
      if (grid.join(",") !== before) {
        spawn();
        if (score > best) {
          best = score;
          localStorage.setItem("game2048_best", String(best));
        }
      }
      if (!emptyCells().length && !canMove()) {
        over = true;
        msgEl.textContent = "Game selesai. Skor akhir: " + score;
        submitGameResult({ game: "2048", score: score }).then((r) => {
          if (!r.login) msgEl.textContent += " (login untuk masuk peringkat)";
        });
      }
      render();
    }
    function canMove() {
      for (let i = 0; i < 16; i++) {
        if (grid[i] === 0) return true;
        if (i % 4 !== 3 && grid[i] === grid[i + 1]) return true;
        if (i < 12 && grid[i] === grid[i + 4]) return true;
      }
      return false;
    }
    function reset() {
      grid = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      score = 0;
      over = false;
      msgEl.textContent = "";
      spawn();
      spawn();
      render();
    }

    document.getElementById("up2048").onclick = () => move("up");
    document.getElementById("down2048").onclick = () => move("down");
    document.getElementById("left2048").onclick = () => move("left");
    document.getElementById("right2048").onclick = () => move("right");
    document.getElementById("reset2048").onclick = reset;

    function onKey(e) {
      if (e.key === "ArrowUp") { e.preventDefault(); move("up"); }
      else if (e.key === "ArrowDown") { e.preventDefault(); move("down"); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); move("left"); }
      else if (e.key === "ArrowRight") { e.preventDefault(); move("right"); }
    }
    window.addEventListener("keydown", onKey);
    stopFn = () => window.removeEventListener("keydown", onKey);

    reset();
  }

  // ============ REVERSI / OTHELLO ============
  function startReversi(mount) {
    const SIZE = 8;
    let board = Array.from({ length: SIZE }, () => Array(SIZE).fill(""));
    let turn = "B";
    let finished = false;

    board[3][3] = "W";
    board[4][4] = "W";
    board[3][4] = "B";
    board[4][3] = "B";

    const dirs = [
      [-1, -1], [-1, 0], [-1, 1],
      [0, -1],           [0, 1],
      [1, -1],  [1, 0],  [1, 1]
    ];

    mount.innerHTML =
      '<div class="board-wrap">' +
        '<div class="meta" id="revInfo">Giliran: Hitam (Kamu)</div>' +
        '<div class="reversi-board" id="revBoard"></div>' +
        '<div class="meta" id="revScore">Hitam: 2 - Putih: 2</div>' +
        '<div class="chips" style="justify-content:center">' +
          '<button class="btn secondary" id="revReset">Main Ulang</button>' +
        '</div>' +
        '<div class="meta" id="revMsg"></div>' +
      '</div>';

    const boardEl = document.getElementById("revBoard");
    const infoEl = document.getElementById("revInfo");
    const scoreEl = document.getElementById("revScore");
    const msgEl = document.getElementById("revMsg");

    function inside(r, c) {
      return r >= 0 && r < SIZE && c >= 0 && c < SIZE;
    }

    function getFlips(r, c, player) {
      if (board[r][c] !== "") return [];
      const opp = player === "B" ? "W" : "B";
      const flips = [];
      for (const [dr, dc] of dirs) {
        let rr = r + dr, cc = c + dc;
        const line = [];
        while (inside(rr, cc) && board[rr][cc] === opp) {
          line.push([rr, cc]);
          rr += dr; cc += dc;
        }
        if (inside(rr, cc) && board[rr][cc] === player && line.length) {
          flips.push(...line);
        }
      }
      return flips;
    }

    function legalMoves(player) {
      const out = [];
      for (let r = 0; r < SIZE; r++) {
        for (let c = 0; c < SIZE; c++) {
          if (getFlips(r, c, player).length) out.push([r, c]);
        }
      }
      return out;
    }

    function applyMove(r, c, player) {
      const flips = getFlips(r, c, player);
      if (!flips.length) return false;
      board[r][c] = player;
      for (const [fr, fc] of flips) board[fr][fc] = player;
      return true;
    }

    function countStones() {
      let b = 0, w = 0;
      for (let r = 0; r < SIZE; r++) {
        for (let c = 0; c < SIZE; c++) {
          if (board[r][c] === "B") b++;
          else if (board[r][c] === "W") w++;
        }
      }
      return { b, w };
    }

    function render() {
      const legal = turn === "B" ? legalMoves("B") : [];
      boardEl.innerHTML = "";
      for (let r = 0; r < SIZE; r++) {
        for (let c = 0; c < SIZE; c++) {
          const cell = document.createElement("div");
          cell.className = "reversi-cell";
          const v = board[r][c];
          if (v === "B") cell.innerHTML = '<div class="reversi-stone b"></div>';
          else if (v === "W") cell.innerHTML = '<div class="reversi-stone w"></div>';
          else if (legal.some(([lr, lc]) => lr === r && lc === c)) {
            cell.style.outline = "2px solid rgba(255,107,53,0.7)";
            cell.style.outlineOffset = "-2px";
          }
          cell.onclick = () => {
            if (finished || turn !== "B") return;
            if (applyMove(r, c, "B")) {
              afterMove("W");
            }
          };
          boardEl.appendChild(cell);
        }
      }
      const { b, w } = countStones();
      scoreEl.textContent = "Hitam: " + b + " - Putih: " + w;
    }

    function afterMove(nextTurn) {
      const { b, w } = countStones();
      const bMoves = legalMoves("B");
      const wMoves = legalMoves("W");
      if (!bMoves.length && !wMoves.length) {
        finished = true;
        render();
        let resultText = "Seri";
        if (b > w) {
          resultText = "Kamu menang";
          submitGameResult({ game: "reversi", result: "win" }).then((r) => {
            if (!r.login) msgEl.textContent += " (login untuk masuk peringkat)";
          });
        } else if (w > b) {
          resultText = "Kamu kalah";
        }
        msgEl.textContent = "Permainan selesai: " + resultText + " (" + b + "-" + w + ")";
        infoEl.textContent = "Selesai";
        return;
      }
      if (nextTurn === "W" && wMoves.length) {
        turn = "W";
        infoEl.textContent = "Giliran: Putih (Bot)";
        render();
        setTimeout(botMove, 350);
      } else {
        turn = "B";
        infoEl.textContent = bMoves.length ? "Giliran: Hitam (Kamu)" : "Putih tidak punya langkah, giliranmu lagi";
        render();
      }
    }

    function botMove() {
      if (finished) return;
      const moves = legalMoves("W");
      if (!moves.length) {
        afterMove("B");
        return;
      }
      let best = moves[0];
      let bestScore = -1;
      for (const [r, c] of moves) {
        const flips = getFlips(r, c, "W").length;
        const corner = (r === 0 || r === 7) && (c === 0 || c === 7);
        const edge = r === 0 || r === 7 || c === 0 || c === 7;
        const sc = flips + (corner ? 6 : edge ? 2 : 0);
        if (sc > bestScore) { bestScore = sc; best = [r, c]; }
      }
      applyMove(best[0], best[1], "W");
      afterMove("B");
    }

    document.getElementById("revReset").onclick = () => {
      board = Array.from({ length: SIZE }, () => Array(SIZE).fill(""));
      board[3][3] = "W";
      board[4][4] = "W";
      board[3][4] = "B";
      board[4][3] = "B";
      turn = "B";
      finished = false;
      msgEl.textContent = "";
      infoEl.textContent = "Giliran: Hitam (Kamu)";
      render();
    };

    render();
  }

  // ============ CATUR (lokal, bidak huruf, tanpa emoji) ============
  function startChess(mount) {
    const INIT = [
      ["bR","bN","bB","bQ","bK","bB","bN","bR"],
      ["bP","bP","bP","bP","bP","bP","bP","bP"],
      ["","","","","","","",""],
      ["","","","","","","",""],
      ["","","","","","","",""],
      ["","","","","","","",""],
      ["wP","wP","wP","wP","wP","wP","wP","wP"],
      ["wR","wN","wB","wQ","wK","wB","wN","wR"]
    ];
    let board = INIT.map(r => r.slice());
    let turn = "w";
    let selected = null;
    let finished = false;
    let mode = "bot";
    let botLevel = 1;

    const BOT_ELO = [800, 1200, 1600];
    const BOT_LABEL = ["Mudah (800)", "Sedang (1200)", "Sulit (1600)"];

    mount.innerHTML =
      '<div class="board-wrap">' +
        '<div class="chips" id="chessMode" style="margin-top:0">' +
          '<button class="chip active" data-mode="bot">Vs Bot</button>' +
          '<button class="chip" data-mode="local">2 Pemain</button>' +
        '</div>' +
        '<div class="chips" id="chessLevel">' +
          '<button class="chip active" data-level="0">Mudah</button>' +
          '<button class="chip" data-level="1">Sedang</button>' +
          '<button class="chip" data-level="2">Sulit</button>' +
        '</div>' +
        '<div class="meta" id="chessInfo">Giliran: Putih</div>' +
        '<div class="chess-board" id="chessBoard"></div>' +
        '<button class="btn secondary" id="chessReset">Main Ulang</button>' +
        '<div class="meta" id="chessMsg"></div>' +
      '</div>';

    const boardEl = document.getElementById("chessBoard");
    const infoEl = document.getElementById("chessInfo");
    const msgEl = document.getElementById("chessMsg");
    const levelWrap = document.getElementById("chessLevel");

    function inside(r, c) { return r >= 0 && r < 8 && c >= 0 && c < 8; }
    function colorOf(p) { return p ? p[0] : ""; }
    function typeOf(p) { return p ? p[1] : ""; }

    function getMoves(r, c, brd) {
      const p = brd[r][c];
      if (!p) return [];
      const col = colorOf(p);
      const t = typeOf(p);
      const out = [];
      const add = (rr, cc) => {
        if (!inside(rr, cc)) return false;
        const target = brd[rr][cc];
        if (!target) { out.push([rr, cc]); return true; }
        if (colorOf(target) !== col) out.push([rr, cc]);
        return false;
      };
      if (t === "P") {
        const dir = col === "w" ? -1 : 1;
        const startRow = col === "w" ? 6 : 1;
        if (inside(r + dir, c) && !brd[r + dir][c]) {
          out.push([r + dir, c]);
          if (r === startRow && inside(r + 2 * dir, c) && !brd[r + 2 * dir][c]) out.push([r + 2 * dir, c]);
        }
        for (const dc of [-1, 1]) {
          if (inside(r + dir, c + dc)) {
            const target = brd[r + dir][c + dc];
            if (target && colorOf(target) !== col) out.push([r + dir, c + dc]);
          }
        }
      } else if (t === "N") {
        for (const [dr, dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) {
          if (inside(r + dr, c + dc)) {
            const target = brd[r + dr][c + dc];
            if (!target || colorOf(target) !== col) out.push([r + dr, c + dc]);
          }
        }
      } else if (t === "B" || t === "R" || t === "Q") {
        const dirs = [];
        if (t === "B" || t === "Q") dirs.push([-1,-1],[-1,1],[1,-1],[1,1]);
        if (t === "R" || t === "Q") dirs.push([-1,0],[1,0],[0,-1],[0,1]);
        for (const [dr, dc] of dirs) {
          let rr = r + dr, cc = c + dc;
          while (add(rr, cc)) { rr += dr; cc += dc; }
        }
      } else if (t === "K") {
        for (const [dr, dc] of [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]]) {
          if (inside(r + dr, c + dc)) {
            const target = brd[r + dr][c + dc];
            if (!target || colorOf(target) !== col) out.push([r + dr, c + dc]);
          }
        }
      }
      return out;
    }

    function cloneBoard(brd) {
      return brd.map(r => r.slice());
    }

    function findKing(brd, col) {
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          if (brd[r][c] === col + "K") return [r, c];
        }
      }
      return null;
    }

    function isAttacked(brd, r, c, byCol) {
      for (let rr = 0; rr < 8; rr++) {
        for (let cc = 0; cc < 8; cc++) {
          const p = brd[rr][cc];
          if (!p || colorOf(p) !== byCol) continue;
          const moves = getMoves(rr, cc, brd);
          if (moves.some(([mr, mc]) => mr === r && mc === c)) return true;
        }
      }
      return false;
    }

    function inCheck(brd, col) {
      const k = findKing(brd, col);
      if (!k) return false;
      return isAttacked(brd, k[0], k[1], col === "w" ? "b" : "w");
    }

    function safeMovesFrom(r, c, brd) {
      const p = brd[r][c];
      if (!p) return [];
      const col = colorOf(p);
      const raw = getMoves(r, c, brd);
      return raw.filter(([tr, tc]) => {
        const nb = cloneBoard(brd);
        nb[tr][tc] = nb[r][c];
        nb[r][c] = "";
        return !inCheck(nb, col);
      });
    }

    function allLegalMoves(brd, col) {
      const out = [];
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          if (colorOf(brd[r][c]) !== col) continue;
          for (const mv of safeMovesFrom(r, c, brd)) out.push({ from: [r, c], to: mv });
        }
      }
      return out;
    }

    function pieceLabel(p) {
      const t = typeOf(p);
      if (!t) return "";
      return colorOf(p) === "w" ? t : t.toLowerCase();
    }

    function render() {
      boardEl.innerHTML = "";
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const cell = document.createElement("div");
          const light = (r + c) % 2 === 0;
          cell.className = "chess-cell " + (light ? "light" : "dark");
          const p = board[r][c];
          if (p) {
            cell.textContent = pieceLabel(p);
            cell.style.color = colorOf(p) === "w" ? "#ffffff" : "#0f172a";
            cell.style.textShadow = colorOf(p) === "w" ? "0 0 3px #000, 0 0 2px #000" : "0 0 2px rgba(255,255,255,0.6)";
          }
          if (selected && selected[0] === r && selected[1] === c) {
            cell.classList.add("sel");
          }
          cell.onclick = () => onCellClick(r, c);
          boardEl.appendChild(cell);
        }
      }
      infoEl.textContent = "Giliran: " + (turn === "w" ? "Putih" : "Hitam") + (mode === "bot" ? " (Bot " + BOT_LABEL[botLevel] + ")" : " (2 Pemain)");
    }

    function finishGame(resultText, resultForWhite, resultForBlack) {
      finished = true;
      msgEl.textContent = resultText;
      if (mode === "bot") {
        const playerCol = "w";
        let result = "draw";
        if (resultForWhite === "win") result = "win";
        else if (resultForBlack === "win") result = "lose";
        if (result !== "draw") {
          submitGameResult({
            game: "chess",
            result: result,
            opponentElo: BOT_ELO[botLevel]
          }).then((r) => {
            if (r.ok && r.change !== undefined) {
              msgEl.textContent = resultText + " - Elo " + (r.change >= 0 ? "+" : "") + r.change + " (total " + r.elo + ")";
            } else if (!r.login) {
              msgEl.textContent = resultText + " (login untuk mencatat Elo)";
            }
          });
        }
      }
    }

    function afterMove() {
      const opp = turn === "w" ? "b" : "w";
      const legalOpp = allLegalMoves(board, opp);
      if (!legalOpp.length) {
        if (inCheck(board, opp)) {
          if (turn === "w") finishGame("Skakmat! Putih menang.", "win", "lose");
          else finishGame("Skakmat! Hitam menang.", "lose", "win");
        } else {
          finishGame("Remis (stalemate).", "draw", "draw");
        }
        render();
        return;
      }
      turn = opp;
      render();
      if (mode === "bot" && turn === "b" && !finished) {
        setTimeout(botMoveChess, 300);
      }
    }

    function makeMove(fr, fc, tr, tc) {
      const p = board[fr][fc];
      board[tr][tc] = p;
      board[fr][fc] = "";
      if (typeOf(p) === "P" && (tr === 0 || tr === 7)) {
        board[tr][tc] = colorOf(p) + "Q";
      }
    }

    function onCellClick(r, c) {
      if (finished) return;
      if (mode === "bot" && turn !== "w") return;
      const p = board[r][c];
      if (selected) {
        const [sr, sc] = selected;
        const moves = safeMovesFrom(sr, sc, board);
        if (moves.some(([mr, mc]) => mr === r && mc === c)) {
          makeMove(sr, sc, r, c);
          selected = null;
          afterMove();
          return;
        }
      }
      if (p && colorOf(p) === turn) {
        selected = [r, c];
      } else {
        selected = null;
      }
      render();
    }

    function scoreBoardForBlack() {
      const val = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 100 };
      let sc = 0;
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = board[r][c];
          if (!p) continue;
          const v = val[typeOf(p)] || 0;
          sc += colorOf(p) === "b" ? v : -v;
        }
      }
      return sc;
    }

    function botMoveChess() {
      if (finished) return;
      const moves = allLegalMoves(board, "b");
      if (!moves.length) { afterMove(); return; }
      const depth = botLevel === 0 ? 1 : (botLevel === 1 ? 2 : 3);

      function evalBoard(brd) {
        const val = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 100 };
        let sc = 0;
        for (let r = 0; r < 8; r++) {
          for (let c = 0; c < 8; c++) {
            const p = brd[r][c];
            if (!p) continue;
            const v = val[typeOf(p)] || 0;
            sc += colorOf(p) === "b" ? v : -v;
          }
        }
        return sc;
      }

      function minimax(brd, curTurn, d) {
        if (d === 0) return evalBoard(brd);
        const ms = allLegalMoves(brd, curTurn);
        if (!ms.length) return evalBoard(brd);
        let best = curTurn === "b" ? -9999 : 9999;
        for (const mv of ms) {
          const nb = cloneBoard(brd);
          nb[mv.to[0]][mv.to[1]] = nb[mv.from[0]][mv.from[1]];
          nb[mv.from[0]][mv.from[1]] = "";
          const sc = minimax(nb, curTurn === "b" ? "w" : "b", d - 1);
          if (curTurn === "b") best = Math.max(best, sc);
          else best = Math.min(best, sc);
        }
        return best;
      }

      let chosen = moves[0];
      let bestScore = -9999;
      for (const mv of moves) {
        const nb = cloneBoard(board);
        nb[mv.to[0]][mv.to[1]] = nb[mv.from[0]][mv.from[1]];
        nb[mv.from[0]][mv.from[1]] = "";
        const sc = minimax(nb, "w", depth - 1) + (Math.random() * 0.1);
        if (sc > bestScore) { bestScore = sc; chosen = mv; }
      }
      makeMove(chosen.from[0], chosen.from[1], chosen.to[0], chosen.to[1]);
      afterMove();
    }

    document.getElementById("chessReset").onclick = () => {
      board = INIT.map(r => r.slice());
      turn = "w";
      selected = null;
      finished = false;
      msgEl.textContent = "";
      render();
    };

    document.querySelectorAll("#chessMode .chip").forEach((btn) => {
      btn.onclick = () => {
        document.querySelectorAll("#chessMode .chip").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        mode = btn.dataset.mode;
        levelWrap.style.display = mode === "bot" ? "flex" : "none";
        document.getElementById("chessReset").click();
      };
    });

    document.querySelectorAll("#chessLevel .chip").forEach((btn) => {
      btn.onclick = () => {
        document.querySelectorAll("#chessLevel .chip").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        botLevel = Number(btn.dataset.level) || 0;
        document.getElementById("chessReset").click();
      };
    });

    render();
  }

  window.startGame = function (game, mount) {
    stopCurrentGame();
    if (game === "2048") start2048(mount);
    else if (game === "reversi") startReversi(mount);
    else if (game === "chess") startChess(mount);
  };
})();
