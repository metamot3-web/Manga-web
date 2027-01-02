const appEl = document.getElementById("app");
let currentUser = null;

function imgProxy(url) {
  if (!url) return "";
  return "/api/img?u=" + encodeURIComponent(url);
}

async function api(path, options) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  let res;
  try {
    res = await fetch(path, Object.assign({}, options || {}, { signal: ctrl.signal }));
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error("Respon bukan JSON (HTTP " + res.status + ")");
  }
  if (!res.ok) throw new Error(json.message || ("HTTP " + res.status));
  return json;
}

function escHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatDesc(text) {
  if (!text) return "Tidak ada sinopsis.";
  let out = escHtml(text);
  out = out.replace(
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener">$1</a>'
  );
  return out;
}

function flagSvg(origin, cls) {
  const c = cls || "flag-svg";
  if (origin === "ja") {
    return '<svg class="' + c + '" viewBox="0 0 30 20"><rect width="30" height="20" fill="#ffffff"/><circle cx="15" cy="10" r="5.5" fill="#bc002d"/></svg>';
  }
  if (origin === "ko") {
    return '<svg class="' + c + '" viewBox="0 0 30 20"><rect width="30" height="20" fill="#ffffff"/><circle cx="15" cy="10" r="4.5" fill="#cd2e3a"/><path d="M15 5.5a4.5 4.5 0 010 9 2.25 2.25 0 010-4.5 2.25 2.25 0 000-4.5z" fill="#0047a0"/></svg>';
  }
  if (origin === "zh") {
    return '<svg class="' + c + '" viewBox="0 0 30 20"><rect width="30" height="20" fill="#de2910"/><polygon points="6,4 7.2,7 10,7 7.8,9 8.8,12 6,10.2 3.2,12 4.2,9 2,7 4.8,7" fill="#ffde00"/></svg>';
  }
  if (origin === "id") {
    return '<svg class="' + c + '" viewBox="0 0 30 20"><rect width="30" height="10" fill="#ce1126"/><rect y="10" width="30" height="10" fill="#ffffff"/></svg>';
  }
  return '<svg class="' + c + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18"/></svg>';
}

function originLabel(origin) {
  if (origin === "ja") return "Manga";
  if (origin === "ko") return "Manhwa";
  if (origin === "zh") return "Manhua";
  if (origin === "id") return "Indonesia";
  return "Lainnya";
}

function originBadge(origin, cardPos) {
  const cls = cardPos ? "origin-badge card-pos" : "origin-badge";
  return '<span class="' + cls + '">' + flagSvg(origin) + '<span>' + originLabel(origin) + '</span></span>';
}

function chapterKey(ch) {
  const id = String(ch.id || "");
  if (id.startsWith("ck:") || id.startsWith("md:")) return id;
  return (ch.source === "comick" ? "ck:" : "md:") + id;
}

function getFavs() {
  try { return JSON.parse(localStorage.getItem("md_favs") || "[]"); } catch { return []; }
}
function getHist() {
  try { return JSON.parse(localStorage.getItem("md_hist") || "[]"); } catch { return []; }
}

const STREAK_KEY = "md_streak";
const STREAK_DAY_MS = 24 * 60 * 60 * 1000;

function getStreak() {
  try {
    const raw = JSON.parse(localStorage.getItem(STREAK_KEY) || "null");
    if (!raw || typeof raw !== "object") return { count: 0, lastReadAt: 0 };
    return { count: Number(raw.count) || 0, lastReadAt: Number(raw.lastReadAt) || 0 };
  } catch {
    return { count: 0, lastReadAt: 0 };
  }
}

function streakColorClass(count) {
  if (count > 100) return "streak-black";
  if (count > 60) return "streak-purple";
  if (count > 30) return "streak-red";
  if (count > 10) return "streak-orange";
  return "streak-yellow";
}

function streakHtml() {
  const st = getStreak();
  if (!st.count) return "";
  return '<span class="streak-pill ' + streakColorClass(st.count) + '">Streak ' + st.count + ' hari</span>';
}

let pushTimer = null;
function pushUserData() {
  if (!currentUser) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    api("/api/user/data", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ favs: getFavs(), hist: getHist(), streak: getStreak() })
    }).catch(() => {});
  }, 800);
}

function saveStreakObj(st) {
  const clean = { count: Number(st && st.count) || 0, lastReadAt: Number(st && st.lastReadAt) || 0 };
  if (clean.count > 0) localStorage.setItem(STREAK_KEY, JSON.stringify(clean));
  else localStorage.removeItem(STREAK_KEY);
  pushUserData();
}

function updateStreakOnRead() {
  const now = Date.now();
  const st = getStreak();
  if (!st.count || now - st.lastReadAt > STREAK_DAY_MS) {
    saveStreakObj({ count: 1, lastReadAt: now });
    return;
  }
  const lastDate = new Date(st.lastReadAt).toDateString();
  const nowDate = new Date(now).toDateString();
  if (lastDate !== nowDate) {
    saveStreakObj({ count: st.count + 1, lastReadAt: now });
  } else {
    saveStreakObj({ count: st.count, lastReadAt: now });
  }
}

function saveFavs(arr) {
  localStorage.setItem("md_favs", JSON.stringify(arr));
  pushUserData();
}

function saveHist(arr) {
  localStorage.setItem("md_hist", JSON.stringify(arr.slice(0, 100)));
  pushUserData();
}

function mergeLocalAndServer(serverData) {
  const localFavs = getFavs();
  const serverFavs = (serverData && serverData.favs) || [];
  const favMap = new Map();
  for (const f of serverFavs) if (f && f.id) favMap.set(f.id, f);
  for (const f of localFavs) if (f && f.id && !favMap.has(f.id)) favMap.set(f.id, f);
  const mergedFavs = Array.from(favMap.values()).sort((a, b) => (b.t || 0) - (a.t || 0));

  const localHist = getHist();
  const serverHist = (serverData && serverData.hist) || [];
  const histMap = new Map();
  for (const h of serverHist) if (h && h.chapterUid) histMap.set(h.chapterUid, h);
  for (const h of localHist) if (h && h.chapterUid && !histMap.has(h.chapterUid)) histMap.set(h.chapterUid, h);
  const mergedHist = Array.from(histMap.values()).sort((a, b) => (b.t || 0) - (a.t || 0)).slice(0, 100);

  localStorage.setItem("md_favs", JSON.stringify(mergedFavs));
  localStorage.setItem("md_hist", JSON.stringify(mergedHist));

  const localStreak = getStreak();
  const serverStreak = (serverData && serverData.streak) || null;
  if (serverStreak && typeof serverStreak === "object") {
    const ss = { count: Number(serverStreak.count) || 0, lastReadAt: Number(serverStreak.lastReadAt) || 0 };
    if (!localStreak.count || ss.lastReadAt > localStreak.lastReadAt) {
      if (ss.count > 0) localStorage.setItem(STREAK_KEY, JSON.stringify(ss));
      else localStorage.removeItem(STREAK_KEY);
    }
  }
}

function updateTopProfile() {
  const el = document.getElementById("topProfileLink");
  if (!el) return;
  if (currentUser) {
    const initial = (currentUser.name || currentUser.email || "U").charAt(0).toUpperCase();
    if (currentUser.avatar) {
      el.innerHTML = '<img class="profile-top-avatar" src="' + escHtml(currentUser.avatar) + '" alt="Profil" />';
    } else {
      el.innerHTML = '<span class="profile-top-initial">' + escHtml(initial) + '</span>';
    }
  } else {
    el.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg>';
  }
}

async function initAuth() {
  try {
    const r = await api("/api/auth/me");
    currentUser = r.user || null;
    if (currentUser) {
      const d = await api("/api/user/data").catch(() => null);
      if (d && d.status) {
        mergeLocalAndServer(d.data);
        pushUserData();
      }
    }
  } catch {
    currentUser = null;
  }
  updateTopProfile();
}

function toggleFav(manga) {
  let favs = getFavs();
  const idx = favs.findIndex((f) => f.id === manga.id);
  if (idx >= 0) favs.splice(idx, 1);
  else favs.unshift({
    id: manga.id,
    title: manga.title,
    cover: manga.cover,
    origin: manga.origin || "other",
    t: Date.now()
  });
  saveFavs(favs);
}

function recordHist(item) {
  let hist = getHist().filter((h) => h.chapterUid !== item.chapterUid);
  hist.unshift(Object.assign({}, item, { t: Date.now() }));
  saveHist(hist);
  updateStreakOnRead();
}

function getLastRead(mangaId) {
  return getHist().find((h) => h.mangaId === mangaId) || null;
}

// Pelacak waktu baca untuk leaderboard
const readTracker = {
  active: false,
  startAt: 0,
  timer: null,
  start() {
    if (!currentUser || this.active) return;
    this.active = true;
    this.startAt = Date.now();
    this.timer = setInterval(() => this.flush(), 30000);
  },
  flush() {
    if (!currentUser || !this.active) return;
    const now = Date.now();
    const sec = Math.floor((now - this.startAt) / 1000);
    if (sec <= 0) return;
    this.startAt = now;
    api("/api/leaderboard/read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seconds: Math.min(sec, 3600) })
    }).catch(() => {});
  },
  stop() {
    if (!this.active) return;
    this.flush();
    this.active = false;
    clearInterval(this.timer);
    this.timer = null;
  }
};

document.addEventListener("visibilitychange", () => {
  if (document.hidden) readTracker.stop();
  else if ((location.hash || "").startsWith("#read/")) readTracker.start();
});

function mangaCard(m) {
  const title = escHtml(m.title || "Tanpa Judul");
  const subParts = [];
  if (m.status) subParts.push(escHtml(m.status));
  if (m.year) subParts.push(escHtml(m.year));
  return (
    '<div class="card" onclick="location.hash=\'#manga/' + encodeURIComponent(m.id) + '\'">' +
      '<img loading="lazy" decoding="async" src="' + imgProxy(m.cover) + '" alt="' + title + '" />' +
      originBadge(m.origin || "other", true) +
      '<div class="info">' +
        '<div class="title">' + title + '</div>' +
        '<div class="sub">' + subParts.join(" - ") + '</div>' +
      '</div>' +
    '</div>'
  );
}

function loading(text) {
  appEl.innerHTML = '<div class="empty">' + escHtml(text || "Memuat...") + '</div>';
}

function errorBox(msg) {
  appEl.innerHTML =
    '<div class="empty">' +
      '<p class="err">' + escHtml(msg) + '</p>' +
      '<button class="btn" onclick="route()">Coba Lagi</button>' +
    '</div>';
}

window.openChapter = function (chapterUid, mangaId, lang, extUrl) {
  if (extUrl) {
    window.open(extUrl, "_blank");
  } else {
    location.hash = "#read/" + encodeURIComponent(chapterUid) +
      "?manga=" + encodeURIComponent(mangaId) +
      "&lang=" + encodeURIComponent(lang || "en");
  }
};

async function viewHome() {
  appEl.innerHTML =
    '<div class="chips" id="homeTabs" style="margin-top:0">' +
      '<button class="chip active" data-mode="popular">Populer</button>' +
      '<button class="chip" data-mode="latest">Last Update</button>' +
      '<button class="chip" data-mode="rating">Rating</button>' +
    '</div>' +
    '<div id="homeGrid" class="grid"></div>' +
    '<div id="homeLoadWrap" class="load-more-wrap" style="display:none">' +
      '<button class="btn secondary" id="loadMoreBtn">Muat Lebih Banyak</button>' +
    '</div>';

  const grid = document.getElementById("homeGrid");
  const wrap = document.getElementById("homeLoadWrap");
  const moreBtn = document.getElementById("loadMoreBtn");

  let currentMode = "popular";
  let nextOffset = null;
  let loadingMore = false;

  const loadHome = async (reset) => {
    if (loadingMore) return;
    loadingMore = true;
    if (reset) {
      nextOffset = null;
      grid.innerHTML = '<div class="empty">Memuat...</div>';
      wrap.style.display = "none";
    }
    moreBtn.disabled = true;
    moreBtn.textContent = "Memuat...";
    try {
      let url = "/api/home?mode=" + encodeURIComponent(currentMode);
      if (reset) url += "&random=1";
      else if (nextOffset !== null) url += "&offset=" + nextOffset;
      const r = await api(url);
      const items = r.data || [];
      if (reset) grid.innerHTML = "";
      if (!items.length && reset) {
        grid.innerHTML = '<div class="empty">Kosong</div>';
        wrap.style.display = "none";
      } else {
        grid.insertAdjacentHTML("beforeend", items.map(mangaCard).join(""));
        if (r.nextOffset === null || r.nextOffset === undefined || items.length < 20) {
          nextOffset = null;
          wrap.style.display = "none";
        } else {
          nextOffset = r.nextOffset;
          wrap.style.display = "flex";
        }
      }
      moreBtn.disabled = false;
      moreBtn.textContent = "Muat Lebih Banyak";
    } catch (e) {
      if (reset) grid.innerHTML = "";
      grid.insertAdjacentHTML("beforeend", '<div class="empty err">' + escHtml(e.message) + '</div>');
      moreBtn.disabled = false;
      moreBtn.textContent = "Muat Lebih Banyak";
    } finally {
      loadingMore = false;
    }
  };

  moreBtn.onclick = () => loadHome(false);

  document.querySelectorAll("#homeTabs .chip").forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll("#homeTabs .chip").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      currentMode = btn.dataset.mode;
      loadHome(true);
    };
  });

  loadHome(true);
}

async function viewExplore() {
  loading("Memuat genre...");
  try {
    const tagsRes = await api("/api/tags");
    const tags = (tagsRes.data || []).slice().sort((a, b) =>
      a.name.localeCompare(b.name, "en", { sensitivity: "base" })
    );
    const selected = new Set();
    let currentOrigin = "";

    const originItems = [
      { val: "", label: "Semua Negara", svg: '<svg viewBox="0 0 24 24" width="14" height="10" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18"/></svg>' },
      { val: "ja", label: "Manga (JP)", svg: flagSvg("ja") },
      { val: "ko", label: "Manhwa (KR)", svg: flagSvg("ko") },
      { val: "zh", label: "Manhua (CN)", svg: flagSvg("zh") },
      { val: "id", label: "Komik (ID)", svg: flagSvg("id") },
      { val: "other", label: "Lainnya", svg: '<svg viewBox="0 0 24 24" width="14" height="10" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/></svg>' }
    ];

    appEl.innerHTML =
      '<div class="searchbar">' +
        '<input id="qInput" placeholder="Cari judul komik..." />' +
        '<select id="langSel">' +
          '<option value="">Semua Bahasa</option>' +
          '<option value="id">Indonesia</option>' +
          '<option value="en">English</option>' +
        '</select>' +
        '<button class="btn" id="searchBtn">Cari</button>' +
      '</div>' +
      '<div class="genre-bar">' +
        '<button class="btn secondary" id="originBtn">' + originItems[0].svg + ' <span>Semua Negara</span></button>' +
        '<button class="btn secondary" id="genreBtn">Pilih Genre</button>' +
        '<button class="btn secondary" id="adultToggle" data-adult="0">18+</button>' +
        '<span id="genreInfo" class="small" style="color:var(--muted);font-size:12px"></span>' +
      '</div>' +
      '<div id="exploreResults" class="grid"></div>' +
      '<div id="exploreLoadWrap" class="load-more-wrap" style="display:none">' +
        '<button class="btn secondary" id="exploreMoreBtn">Muat Lebih Banyak</button>' +
      '</div>';

    const resEl = document.getElementById("exploreResults");
    const wrap = document.getElementById("exploreLoadWrap");
    const moreBtn = document.getElementById("exploreMoreBtn");
    const genreBtn = document.getElementById("genreBtn");
    const genreInfo = document.getElementById("genreInfo");
    const adultToggle = document.getElementById("adultToggle");
    const originBtn = document.getElementById("originBtn");

    let page = 0;
    let loadingMore = false;
    let done = false;
    let adult = false;

    const updateOriginUi = () => {
      const found = originItems.find((it) => it.val === currentOrigin) || originItems[0];
      originBtn.innerHTML = found.svg + ' <span>' + escHtml(found.label) + '</span>';
    };

    const openOriginModal = () => {
      const old = document.getElementById("originModal");
      if (old) old.remove();
      const box = document.createElement("div");
      box.id = "originModal";
      box.className = "modal-backdrop";
      box.onclick = (e) => { if (e.target === box) box.remove(); };

      box.innerHTML =
        '<div class="modal-sheet" onclick="event.stopPropagation()">' +
          '<div class="modal-head">' +
            '<h3>Pilih Negara / Tipe</h3>' +
            '<button class="modal-close" id="originClose">Tutup</button>' +
          '</div>' +
          '<div class="genre-list">' +
            originItems.map((it) =>
              '<div class="genre-row" data-val="' + it.val + '">' +
                it.svg + '<span>' + escHtml(it.label) + '</span>' +
              '</div>'
            ).join("") +
          '</div>' +
        '</div>';

      document.body.appendChild(box);
      box.querySelector("#originClose").onclick = () => box.remove();
      box.querySelectorAll(".genre-row").forEach((row) => {
        row.onclick = () => {
          currentOrigin = row.dataset.val || "";
          updateOriginUi();
          box.remove();
          loadSearch(true);
        };
      });
    };

    const updateGenreUi = () => {
      genreBtn.textContent = selected.size ? "Genre (" + selected.size + " dipilih)" : "Pilih Genre";
      if (!selected.size) {
        genreInfo.textContent = "Belum ada genre dipilih";
      } else {
        const names = [];
        for (const id of selected) {
          const t = tags.find((x) => x.id === id);
          if (t) names.push(t.name);
        }
        genreInfo.textContent =
          names.slice(0, 4).join(", ") + (names.length > 4 ? " +" + (names.length - 4) : "");
      }
    };

    const loadSearch = async (reset) => {
      if (loadingMore) return;
      if (!reset && done) return;
      loadingMore = true;
      if (reset) {
        page = 0;
        done = false;
        resEl.innerHTML = '<div class="empty">Mencari...</div>';
        wrap.style.display = "none";
      }
      moreBtn.disabled = true;
      moreBtn.textContent = "Memuat...";
      try {
        const q = document.getElementById("qInput").value.trim();
        const lang = document.getElementById("langSel").value;
        let url =
          "/api/search?q=" + encodeURIComponent(q) +
          "&lang=" + encodeURIComponent(lang) +
          "&origin=" + encodeURIComponent(currentOrigin) +
          "&page=" + page;
        if (adult) url += "&adult=1";
        if (selected.size) url += "&tags=" + encodeURIComponent(Array.from(selected).join(","));

        const r = await api(url);
        const items = r.data || [];
        if (reset) resEl.innerHTML = "";
        if (!items.length && page === 0) {
          resEl.innerHTML = '<div class="empty">Tidak ada hasil</div>';
          done = true;
          wrap.style.display = "none";
        } else {
          resEl.insertAdjacentHTML("beforeend", items.map(mangaCard).join(""));
          if (items.length < 20) {
            done = true;
            wrap.style.display = "none";
          } else {
            page += 1;
            wrap.style.display = "flex";
          }
        }
        moreBtn.disabled = false;
        moreBtn.textContent = "Muat Lebih Banyak";
      } catch (e) {
        if (reset) resEl.innerHTML = "";
        resEl.insertAdjacentHTML("beforeend", '<div class="empty err">' + escHtml(e.message) + '</div>');
        moreBtn.disabled = false;
        moreBtn.textContent = "Muat Lebih Banyak";
      } finally {
        loadingMore = false;
      }
    };

    const openGenreModal = () => {
      const old = document.getElementById("genreModal");
      if (old) old.remove();
      const box = document.createElement("div");
      box.id = "genreModal";
      box.className = "modal-backdrop";
      box.onclick = (e) => { if (e.target === box) box.remove(); };

      const rows = tags.map((t) =>
        '<label class="genre-row">' +
          '<input type="checkbox" value="' + t.id + '" ' + (selected.has(t.id) ? "checked" : "") + ' />' +
          '<span>' + escHtml(t.name) + '</span>' +
        '</label>'
      ).join("");

      box.innerHTML =
        '<div class="modal-sheet" onclick="event.stopPropagation()">' +
          '<div class="modal-head">' +
            '<h3>Pilih Genre (A-Z)</h3>' +
            '<button class="modal-close" id="genreClose">Tutup</button>' +
          '</div>' +
          '<div class="field" style="margin-bottom:10px">' +
            '<input id="genreFilter" placeholder="Cari genre..." />' +
          '</div>' +
          '<div id="genreList" class="genre-list">' + rows + '</div>' +
          '<div class="genre-actions">' +
            '<button class="btn secondary" id="genreReset">Reset</button>' +
            '<button class="btn" id="genreApply">Terapkan</button>' +
          '</div>' +
        '</div>';

      document.body.appendChild(box);
      const listEl = box.querySelector("#genreList");
      box.querySelector("#genreClose").onclick = () => box.remove();
      box.querySelector("#genreFilter").oninput = (e) => {
        const q = e.target.value.toLowerCase().trim();
        listEl.querySelectorAll(".genre-row").forEach((row) => {
          const name = row.textContent.toLowerCase();
          row.style.display = !q || name.includes(q) ? "flex" : "none";
        });
      };
      box.querySelector("#genreReset").onclick = () => {
        box.querySelectorAll('input[type="checkbox"]').forEach((c) => { c.checked = false; });
      };
      box.querySelector("#genreApply").onclick = () => {
        selected.clear();
        box.querySelectorAll('input[type="checkbox"]').forEach((c) => {
          if (c.checked) selected.add(c.value);
        });
        box.remove();
        updateGenreUi();
        loadSearch(true);
      };
    };

    originBtn.onclick = openOriginModal;
    genreBtn.onclick = openGenreModal;
    document.getElementById("searchBtn").onclick = () => loadSearch(true);
    document.getElementById("langSel").onchange = () => loadSearch(true);
    adultToggle.onclick = () => {
      adult = !adult;
      adultToggle.classList.toggle("active", adult);
      adultToggle.dataset.adult = adult ? "1" : "0";
      loadSearch(true);
    };
    moreBtn.onclick = () => loadSearch(false);

    updateOriginUi();
    updateGenreUi();
    loadSearch(true);
  } catch (e) {
    errorBox(e.message);
  }
}

async function viewManga(id) {
  loading("Memuat detail & chapter...");
  try {
    const encodedId = encodeURIComponent(id);
    const [detailRes, chRes] = await Promise.all([
      api("/api/manga/" + encodedId),
      api("/api/manga/" + encodedId + "/chapters")
    ]);
    const m = detailRes.data;
    const payload = chRes.data;
    const isFav = getFavs().some((f) => f.id === m.id);
    const lastRead = getLastRead(m.id);

    const listComplete = payload.chapters || [];
    const listId = payload.idChapters || [];
    const listEn = payload.enChapters || [];

    const byNum = listComplete.slice().sort((a, b) => parseFloat(a.chapter) - parseFloat(b.chapter));
    const firstCh = byNum[0] || null;
    const lastCh = byNum[byNum.length - 1] || null;

    const qBtn = (ch, label) => {
      if (!ch) return "";
      const uid = chapterKey(ch);
      const ext = ch.externalUrl ? String(ch.externalUrl).replace(/'/g, "\\'") : "";
      return '<button class="btn block" onclick="openChapter(\'' + uid + '\',\'' + m.id + '\',\'' + ch.lang + '\',\'' + ext + '\')">' + label + ' Ch. ' + escHtml(ch.chapter) + '</button>';
    };
    const quickHtml = qBtn(firstCh, "Baca") + qBtn(lastCh, "Terakhir");

    const srcInfo = payload.sources
      ? 'MangaDex (' + (payload.sources.mangadex || 0) + ') - Comick (' + (payload.sources.comick || 0) + ')'
      : 'MangaDex';

    appEl.innerHTML =
      '<div class="detail-head">' +
        '<img loading="lazy" src="' + imgProxy(m.cover) + '" alt="' + escHtml(m.title) + '" />' +
        '<div>' +
          '<h2>' + escHtml(m.title) + ' ' + originBadge(m.origin || "other") + '</h2>' +
          '<div class="meta">Tipe: ' + originLabel(m.origin || "other") + ' - Status: ' + escHtml(m.status || "-") + ' - Tahun: ' + escHtml(m.year || "-") + '</div>' +
          '<div class="meta">Author: ' + escHtml(m.author || "-") + '</div>' +
          '<div class="chips">' + (m.tags || []).map((t) => '<span class="chip">' + escHtml(t.name) + '</span>').join("") + '</div>' +
          '<div class="desc">' + formatDesc(m.description) + '</div>' +
          '<div class="detail-actions">' +
            (lastRead ? '<button class="btn" onclick="openChapter(\'' + lastRead.chapterUid + '\',\'' + m.id + '\',\'' + lastRead.lang + '\',\'\')">Lanjut Ch. ' + escHtml(lastRead.chapterNum) + '</button>' : '') +
            '<button class="btn secondary" id="favBtn">' + (isFav ? "Hapus Favorit" : "Tambah Favorit") + '</button>' +
          '</div>' +
          '<div class="detail-quick">' + quickHtml + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="meta" style="margin-bottom:8px">Sumber aktif: ' + escHtml(srcInfo) + '</div>' +
      '<div class="chips" id="viewTabs">' +
        '<button class="chip active" data-view="complete">Lengkap (ID+EN)</button>' +
        '<button class="chip" data-view="id">Indonesia</button>' +
        '<button class="chip" data-view="en">English</button>' +
      '</div>' +
      '<div id="chapterList"></div>';

    const renderList = (list) => {
      const box = document.getElementById("chapterList");
      if (!list || !list.length) {
        box.innerHTML = '<div class="empty">Belum ada chapter yang bisa dibaca.</div>';
        return;
      }
      box.innerHTML = list.map((ch) => {
        const uid = chapterKey(ch);
        const langBadge = '<span class="badge ' + ch.lang + '">' + ch.lang.toUpperCase() + '</span>';
        const srcName = ch.source && ch.source.indexOf("comick") === 0 ? "CK" : "MD";
        const srcBadge = '<span class="badge src">' + srcName + '</span>';
        const isExt = !!ch.externalUrl;
        const extBadge = isExt ? '<span class="badge ext">Eksternal</span>' : '';
        const pageInfo = ch.pages ? (ch.pages + ' hal') : (isExt ? 'Buka situs resmi' : 'Multi-sumber');
        const extEsc = isExt ? String(ch.externalUrl).replace(/'/g, "\\'") : "";
        return (
          '<div class="chapter-item" onclick="openChapter(\'' + uid + '\',\'' + m.id + '\',\'' + ch.lang + '\',\'' + extEsc + '\')">' +
            '<div>' +
              '<div class="no">Ch. ' + escHtml(ch.chapter) + (ch.title ? " - " + escHtml(ch.title) : "") + langBadge + srcBadge + extBadge + '</div>' +
              '<div class="small">' + escHtml(ch.group || srcName) + ' - ' + pageInfo + '</div>' +
            '</div>' +
            '<span class="small">Baca</span>' +
          '</div>'
        );
      }).join("");
    };

    document.getElementById("favBtn").onclick = () => {
      toggleFav(m);
      viewManga(id);
    };

    document.querySelectorAll("#viewTabs .chip").forEach((btn) => {
      btn.onclick = () => {
        document.querySelectorAll("#viewTabs .chip").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        if (btn.dataset.view === "complete") renderList(listComplete);
        else if (btn.dataset.view === "id") renderList(listId);
        else renderList(listEn);
      };
    });

    renderList(listComplete);
  } catch (e) {
    errorBox(e.message);
  }
}

function showChapterModal(list, currentUid, mangaId, lang) {
  const old = document.getElementById("chapterModal");
  if (old) old.remove();

  const box = document.createElement("div");
  box.id = "chapterModal";
  box.className = "modal-backdrop";
  box.onclick = (e) => { if (e.target === box) box.remove(); };

  box.innerHTML =
    '<div class="modal-sheet" onclick="event.stopPropagation()">' +
      '<div class="modal-head">' +
        '<h3>Daftar Chapter</h3>' +
        '<button class="modal-close" id="chapterModalClose">Tutup</button>' +
      '</div>' +
      list.map((ch) => {
        const uid = chapterKey(ch);
        const cur = uid === currentUid ? " current" : "";
        const badge = '<span class="badge ' + ch.lang + '">' + ch.lang.toUpperCase() + '</span>';
        const srcName = ch.source && ch.source.indexOf("comick") === 0 ? "CK" : "MD";
        const ext = ch.externalUrl ? String(ch.externalUrl).replace(/"/g, "&quot;") : "";
        return (
          '<div class="chapter-item' + cur + '" data-uid="' + encodeURIComponent(uid) + '" data-lang="' + ch.lang + '" data-ext="' + escHtml(ext) + '">' +
            '<div>' +
              '<div class="no">Ch. ' + escHtml(ch.chapter) + (ch.title ? " - " + escHtml(ch.title) : "") + badge + '<span class="badge src">' + srcName + '</span></div>' +
              '<div class="small">' + escHtml(ch.group || srcName) + ' - ' + (ch.pages ? ch.pages + ' hal' : (ch.externalUrl ? 'Situs resmi' : 'Multi-sumber')) + '</div>' +
            '</div>' +
            '<span class="small">' + (cur ? 'Sedang dibaca' : 'Baca') + '</span>' +
          '</div>'
        );
      }).join("") +
    '</div>';

  document.body.appendChild(box);

  box.querySelector("#chapterModalClose").onclick = () => box.remove();
  box.querySelectorAll(".chapter-item").forEach((el) => {
    el.onclick = () => {
      const uid = decodeURIComponent(el.dataset.uid);
      const lng = el.dataset.lang || lang;
      const ext = el.dataset.ext || "";
      box.remove();
      if (ext) window.open(ext, "_blank");
      else location.hash = "#read/" + encodeURIComponent(uid) + "?manga=" + encodeURIComponent(mangaId) + "&lang=" + encodeURIComponent(lng);
    };
  });
}

async function viewReader(chapterUid, params) {
  document.body.classList.add("reading-mode");
  const mangaId = params.get("manga") || "";
  const lang = params.get("lang") || "id";
  loading("Memuat halaman chapter...");

  try {
    const pagesRes = await api("/api/chapter/" + encodeURIComponent(chapterUid) + "/pages");
    const pages = pagesRes.data;
    if (!pages || !pages.length) throw new Error("Chapter ini tidak memiliki halaman gambar.");

    const useSaver = localStorage.getItem("md_saver") === "1";
    let list = [];
    let mangaTitle = "";
    let mangaOrigin = "other";

    if (mangaId) {
      const [chRes, mRes] = await Promise.all([
        api("/api/manga/" + encodeURIComponent(mangaId) + "/chapters"),
        api("/api/manga/" + encodeURIComponent(mangaId)).catch(() => null)
      ]);
      list = (chRes.data && chRes.data.chapters) || [];
      if (mRes && mRes.data) {
        mangaTitle = mRes.data.title;
        mangaOrigin = mRes.data.origin || "other";
      }
    }

    const readable = list.filter((c) => c && !c.externalUrl);
    const asc = readable.slice().reverse();
    const idx = asc.findIndex((c) => chapterKey(c) === chapterUid);
    const cur = idx >= 0 ? asc[idx] : null;
    const prev = idx > 0 ? asc[idx - 1] : null;
    const next = idx >= 0 && idx < asc.length - 1 ? asc[idx + 1] : null;

    if (mangaId) {
      recordHist({
        mangaId,
        mangaTitle: mangaTitle || "Komik",
        mangaOrigin,
        chapterUid,
        chapterNum: (cur && cur.chapter) || "-",
        lang: (cur && cur.lang) || lang
      });
    }

    readTracker.start();

    appEl.innerHTML =
      '<div class="reader-bar">' +
        '<div><strong>Ch. ' + escHtml((cur && cur.chapter) || "-") + '</strong><div class="small">' + escHtml(mangaTitle || "") + '</div></div>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
          '<button class="btn secondary" onclick="location.hash=\'#manga/' + encodeURIComponent(mangaId) + '\'">Detail</button>' +
          '<button class="btn secondary" id="saverBtn">' + (useSaver ? "Hemat" : "Normal") + '</button>' +
        '</div>' +
      '</div>' +
      '<div class="pages">' +
        pages.map((p, i) => {
          const url = useSaver && p.saver ? p.saver : p.normal;
          return '<img loading="lazy" decoding="async" src="' + imgProxy(url) + '" alt="Halaman ' + (i + 1) + '" />';
        }).join("") +
      '</div>' +
      '<div class="reader-bottom">' +
        '<button ' + (prev ? 'onclick="location.hash=\'#read/' + encodeURIComponent(chapterKey(prev)) + '?manga=' + encodeURIComponent(mangaId) + '&lang=' + encodeURIComponent(prev.lang) + '\'"' : 'disabled') + '>Mundur</button>' +
        '<button class="primary" id="chListBtn">Daftar Chapter</button>' +
        '<button ' + (next ? 'onclick="location.hash=\'#read/' + encodeURIComponent(chapterKey(next)) + '?manga=' + encodeURIComponent(mangaId) + '&lang=' + encodeURIComponent(next.lang) + '\'"' : 'disabled') + '>Maju</button>' +
      '</div>';

    document.getElementById("saverBtn").onclick = () => {
      localStorage.setItem("md_saver", useSaver ? "0" : "1");
      viewReader(chapterUid, params);
    };

    document.getElementById("chListBtn").onclick = () => {
      showChapterModal(asc.slice().reverse(), chapterUid, mangaId, lang);
    };
  } catch (e) {
    readTracker.stop();
    document.body.classList.remove("reading-mode");
    appEl.innerHTML =
      '<div class="empty">' +
        '<p class="err">' + escHtml(e.message) + '</p>' +
        (mangaId ? '<button class="btn" onclick="location.hash=\'#manga/' + encodeURIComponent(mangaId) + '\'">Kembali ke Detail</button> ' : '') +
        '<button class="btn secondary" onclick="route()">Coba Lagi</button>' +
      '</div>';
  }
}

function renderOriginFilterBar(activeOrigin, idPrefix) {
  const items = [
    { val: "", label: "Semua" },
    { val: "ja", label: "Manga" },
    { val: "ko", label: "Manhwa" },
    { val: "zh", label: "Manhua" },
    { val: "id", label: "Indonesia" },
    { val: "other", label: "Lainnya" }
  ];
  return '<div class="chips" id="' + idPrefix + '">' +
    items.map((it) =>
      '<button class="chip ' + (activeOrigin === it.val ? "active" : "") + '" data-origin="' + it.val + '">' +
        (it.val ? flagSvg(it.val) : '') + '<span>' + it.label + '</span>' +
      '</button>'
    ).join("") +
  '</div>';
}

function viewLibrary() {
  let favOrigin = "";
  let histOrigin = "";

  const draw = () => {
    const favsAll = getFavs();
    const histAll = getHist();
    const favs = favOrigin ? favsAll.filter((f) => (f.origin || "other") === favOrigin) : favsAll;
    const hist = histOrigin ? histAll.filter((h) => (h.mangaOrigin || "other") === histOrigin) : histAll;

    appEl.innerHTML =
      '<div class="meta" style="margin-bottom:8px">Streak: ' + (streakHtml() || "belum ada") + '</div>' +
      '<h3 class="section-title">Favorit (' + favs.length + ')</h3>' +
      renderOriginFilterBar(favOrigin, "favOriginTabs") +
      '<div class="grid">' +
        (favs.map((f) =>
          '<div class="card" onclick="location.hash=\'#manga/' + encodeURIComponent(f.id) + '\'">' +
            '<img loading="lazy" src="' + imgProxy(f.cover) + '" alt="' + escHtml(f.title) + '" />' +
            originBadge(f.origin || "other", true) +
            '<div class="info"><div class="title">' + escHtml(f.title) + '</div></div>' +
          '</div>'
        ).join("") || '<div class="empty">Belum ada favorit.</div>') +
      '</div>' +
      '<h3 class="section-title" style="margin-top:20px">Riwayat Baca (' + hist.length + ')</h3>' +
      renderOriginFilterBar(histOrigin, "histOriginTabs") +
      (hist.map((h) =>
        '<div class="chapter-item" onclick="location.hash=\'#read/' + encodeURIComponent(h.chapterUid) + '?manga=' + encodeURIComponent(h.mangaId) + '&lang=' + encodeURIComponent(h.lang) + '\'">' +
          '<div>' +
            '<div class="no">' + escHtml(h.mangaTitle) + ' - Ch. ' + escHtml(h.chapterNum) + ' <span class="badge ' + h.lang + '">' + h.lang.toUpperCase() + '</span></div>' +
            '<div class="small">' + new Date(h.t).toLocaleString("id-ID") + '</div>' +
          '</div>' +
          '<span class="small">Lanjut Baca</span>' +
        '</div>'
      ).join("") || '<div class="empty">Belum ada riwayat baca.</div>');

    document.querySelectorAll("#favOriginTabs .chip").forEach((btn) => {
      btn.onclick = () => { favOrigin = btn.dataset.origin || ""; draw(); };
    });
    document.querySelectorAll("#histOriginTabs .chip").forEach((btn) => {
      btn.onclick = () => { histOrigin = btn.dataset.origin || ""; draw(); };
    });
  };

  draw();
}

function renderOriginFilterBar(activeOrigin, idPrefix) {
  const items = [
    { val: "", label: "Semua" },
    { val: "ja", label: "Manga" },
    { val: "ko", label: "Manhwa" },
    { val: "zh", label: "Manhua" },
    { val: "id", label: "Indonesia" },
    { val: "other", label: "Lainnya" }
  ];
  return '<div class="chips" id="' + idPrefix + '">' +
    items.map((it) =>
      '<button class="chip ' + (activeOrigin === it.val ? "active" : "") + '" data-origin="' + it.val + '">' +
        (it.val ? flagSvg(it.val) : '') + '<span>' + it.label + '</span>' +
      '</button>'
    ).join("") +
  '</div>';
}

function viewLibrary() {
  let favOrigin = "";
  let histOrigin = "";

  const draw = () => {
    const favsAll = getFavs();
    const histAll = getHist();
    const favs = favOrigin ? favsAll.filter((f) => (f.origin || "other") === favOrigin) : favsAll;
    const hist = histOrigin ? histAll.filter((h) => (h.mangaOrigin || "other") === histOrigin) : histAll;

    appEl.innerHTML =
      '<div class="meta" style="margin-bottom:8px">Streak: ' + (streakHtml() || "belum ada") + '</div>' +
      '<h3 class="section-title">Favorit (' + favs.length + ')</h3>' +
      renderOriginFilterBar(favOrigin, "favOriginTabs") +
      '<div class="grid">' +
        (favs.map((f) =>
          '<div class="card" onclick="location.hash=\'#manga/' + encodeURIComponent(f.id) + '\'">' +
            '<img loading="lazy" src="' + imgProxy(f.cover) + '" alt="' + escHtml(f.title) + '" />' +
            originBadge(f.origin || "other", true) +
            '<div class="info"><div class="title">' + escHtml(f.title) + '</div></div>' +
          '</div>'
        ).join("") || '<div class="empty">Belum ada favorit.</div>') +
      '</div>' +
      '<h3 class="section-title" style="margin-top:20px">Riwayat Baca (' + hist.length + ')</h3>' +
      renderOriginFilterBar(histOrigin, "histOriginTabs") +
      (hist.map((h) =>
        '<div class="chapter-item" onclick="location.hash=\'#read/' + encodeURIComponent(h.chapterUid) + '?manga=' + encodeURIComponent(h.mangaId) + '&lang=' + encodeURIComponent(h.lang) + '\'">' +
          '<div>' +
            '<div class="no">' + escHtml(h.mangaTitle) + ' - Ch. ' + escHtml(h.chapterNum) + ' <span class="badge ' + h.lang + '">' + h.lang.toUpperCase() + '</span></div>' +
            '<div class="small">' + new Date(h.t).toLocaleString("id-ID") + '</div>' +
          '</div>' +
          '<span class="small">Lanjut Baca</span>' +
        '</div>'
      ).join("") || '<div class="empty">Belum ada riwayat baca.</div>');

    document.querySelectorAll("#favOriginTabs .chip").forEach((btn) => {
      btn.onclick = () => { favOrigin = btn.dataset.origin || ""; draw(); };
    });
    document.querySelectorAll("#histOriginTabs .chip").forEach((btn) => {
      btn.onclick = () => { histOrigin = btn.dataset.origin || ""; draw(); };
    });
  };

  draw();
}

function resizeImageToDataUrl(file, maxSize, cb) {
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      let w = img.width;
      let h = img.height;
      if (w > maxSize || h > maxSize) {
        const ratio = Math.min(maxSize / w, maxSize / h);
        w = Math.round(w * ratio);
        h = Math.round(h * ratio);
      }
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, w, h);
      try {
        cb(canvas.toDataURL("image/jpeg", 0.82));
      } catch (e) {
        cb(reader.result);
      }
    };
    img.onerror = () => cb(null);
    img.src = reader.result;
  };
  reader.onerror = () => cb(null);
  reader.readAsDataURL(file);
}

function accountMenuHtml() {
  return '<div style="background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px;max-width:460px;margin:0 auto 12px">' +
    '<h2 style="margin:0 0 10px;font-size:16px">Menu Akun</h2>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
      '<button class="btn" onclick="location.hash=\'#games\'">Game Lokal</button>' +
      '<button class="btn secondary" onclick="location.hash=\'#leaderboard\'">Peringkat</button>' +
    '</div>' +
  '</div>';
}

function viewProfile() {
  if (currentUser) {
    const initial = (currentUser.name || currentUser.email || "U").charAt(0).toUpperCase();
    const avatarHtml = currentUser.avatar
      ? '<img src="' + escHtml(currentUser.avatar) + '" alt="Avatar" />'
      : escHtml(initial);
    const st = getStreak();
    const streakBlock = st.count
      ? '<div class="meta">Streak: ' + streakHtml() + '</div>'
      : '<div class="meta">Streak: belum ada, baca 1 chapter untuk mulai.</div>';

    appEl.innerHTML = accountMenuHtml() +
      '<div class="profile-box">' +
        '<h2>Profil</h2>' +
        '<div class="profile-avatar" id="avatarPreview">' + avatarHtml + '</div>' +
        '<input type="file" id="avatarInput" accept="image/*" style="display:none" />' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">' +
          '<button class="btn secondary" id="changeAvatarBtn">Ganti Foto Profil</button>' +
          (currentUser.avatar ? '<button class="btn secondary" id="removeAvatarBtn">Hapus Foto</button>' : '') +
        '</div>' +
        '<div class="meta">Email: ' + escHtml(currentUser.email || "-") + '</div>' +
        '<div class="meta">Metode login: ' + escHtml(currentUser.provider || "email") + '</div>' +
        streakBlock +
        '<div class="meta" id="profileStats">Memuat statistik...</div>' +
        '<div class="meta">Favorit tersinkron: ' + getFavs().length + ' - Riwayat: ' + getHist().length + '</div>' +
        '<div class="field" style="margin-top:12px">' +
          '<label class="small" style="color:var(--muted);font-size:12px">Nama tampilan</label>' +
          '<input id="profileName" value="' + escHtml(currentUser.name || "") + '" placeholder="Nama" />' +
        '</div>' +
        '<button class="btn" id="saveNameBtn">Simpan Nama</button>' +
        '<p id="profileMsg" class="err"></p>' +
        (currentUser.provider === "email"
          ? '<div class="auth-sep">Ganti Password</div>' +
            '<div class="field"><input id="oldPass" type="password" placeholder="Password lama" /></div>' +
            '<div class="field"><input id="newPass" type="password" placeholder="Password baru (min 6)" /></div>' +
            '<button class="btn secondary" id="changePassBtn">Simpan Password Baru</button>' +
            '<p id="passMsg" class="err"></p>'
          : '<div class="meta" style="margin-top:10px">Akun OAuth (Google/GitHub) tidak memakai password di sini.</div>') +
        '<div style="margin-top:16px;display:flex;gap:8px;flex-wrap:wrap">' +
          '<button class="btn" onclick="location.hash=\'#library\'">Buka Favorit & Riwayat</button>' +
          '<button class="btn secondary" id="logoutBtn">Keluar</button>' +
          '<button class="btn secondary" id="deleteAccBtn" style="color:#ff8a8a;border-color:#ff8a8a">Hapus Akun</button>' +
        '</div>' +
      '</div>';

    const msg = document.getElementById("profileMsg");
    const passMsg = document.getElementById("passMsg");

    api("/api/user/stats").then((r) => {
      const el = document.getElementById("profileStats");
      if (!el || !r.stats) return;
      el.textContent = "Elo Catur: " + r.stats.chessElo +
        " - Menang Catur: " + r.stats.chessWins +
        " - Reversi: " + r.stats.reversiWins +
        " - 2048: " + r.stats.best2048;
    }).catch(() => {});
    document.getElementById("changeAvatarBtn").onclick = () => {
      document.getElementById("avatarInput").click();
    };
    document.getElementById("avatarInput").onchange = (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      msg.className = "err";
      msg.textContent = "Memproses gambar...";
      resizeImageToDataUrl(file, 256, async (dataUrl) => {
        if (!dataUrl) { msg.textContent = "Gagal membaca gambar."; return; }
        try {
          const r = await api("/api/auth/profile", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ avatar: dataUrl })
          });
          currentUser = r.user;
          updateTopProfile();
          viewProfile();
        } catch (err) { msg.textContent = err.message; }
      });
    };
    const removeAvatarBtn = document.getElementById("removeAvatarBtn");
    if (removeAvatarBtn) {
      removeAvatarBtn.onclick = async () => {
        try {
          const r = await api("/api/auth/profile", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ avatar: "" })
          });
          currentUser = r.user;
          updateTopProfile();
          viewProfile();
        } catch (err) { msg.textContent = err.message; }
      };
    }
    document.getElementById("saveNameBtn").onclick = async () => {
      msg.className = "err";
      msg.textContent = "";
      const name = document.getElementById("profileName").value.trim();
      if (!name) { msg.textContent = "Nama tidak boleh kosong."; return; }
      try {
        const r = await api("/api/auth/profile", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name })
        });
        currentUser = r.user;
        updateTopProfile();
        viewProfile();
      } catch (err) { msg.textContent = err.message; }
    };
    const changePassBtn = document.getElementById("changePassBtn");
    if (changePassBtn) {
      changePassBtn.onclick = async () => {
        passMsg.className = "err";
        passMsg.textContent = "";
        const oldPassword = document.getElementById("oldPass").value;
        const newPassword = document.getElementById("newPass").value;
        try {
          await api("/api/auth/change-password", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ oldPassword, newPassword })
          });
          passMsg.className = "ok";
          passMsg.textContent = "Password berhasil diganti.";
          document.getElementById("oldPass").value = "";
          document.getElementById("newPass").value = "";
        } catch (err) {
          passMsg.className = "err";
          passMsg.textContent = err.message;
        }
      };
    }
    document.getElementById("logoutBtn").onclick = async () => {
      if (window.readTracker && readTracker.stop) readTracker.stop();
      await api("/api/auth/logout", { method: "POST" }).catch(() => {});
      currentUser = null;
      updateTopProfile();
      location.hash = "#profile";
      route();
    };
    document.getElementById("deleteAccBtn").onclick = async () => {
      if (!confirm("Yakin ingin menghapus akun ini? Data favorit dan riwayat di server akan hilang.")) return;
      try {
        await api("/api/auth/account", { method: "DELETE" });
        currentUser = null;
        updateTopProfile();
        location.hash = "#home";
        route();
      } catch (err) { msg.textContent = err.message; }
    };
    return;
  }

  appEl.innerHTML = accountMenuHtml() +
    '<div class="auth-box">' +
      '<h2>Masuk / Daftar</h2>' +
      '<div class="auth-tabs">' +
        '<button class="chip active" id="tabLogin">Masuk</button>' +
        '<button class="chip" id="tabRegister">Daftar</button>' +
      '</div>' +
      '<div class="field"><input id="authName" placeholder="Nama (khusus daftar)" /></div>' +
      '<div class="field"><input id="authEmail" type="email" placeholder="Email" /></div>' +
      '<div class="field"><input id="authPass" type="password" placeholder="Password minimal 6 karakter" /></div>' +
      '<button class="btn" id="authSubmit" style="width:100%">Masuk</button>' +
      '<p id="authMsg" class="err"></p>' +
      '<div class="auth-sep">atau lanjut dengan</div>' +
      '<button class="oauth-btn" id="googleBtn">Masuk dengan Google</button>' +
      '<button class="oauth-btn" id="githubBtn">Masuk dengan GitHub</button>' +
      '<p class="meta" style="margin-top:10px">Sesi login tersimpan otomatis, jadi tidak perlu login ulang saat membuka web kembali.</p>' +
    '</div>';

  let mode = "login";
  const setMode = (m) => {
    mode = m;
    document.getElementById("tabLogin").classList.toggle("active", m === "login");
    document.getElementById("tabRegister").classList.toggle("active", m === "register");
    document.getElementById("authName").style.display = m === "register" ? "block" : "none";
    document.getElementById("authSubmit").textContent = m === "login" ? "Masuk" : "Daftar";
    document.getElementById("authMsg").textContent = "";
  };
  document.getElementById("tabLogin").onclick = () => setMode("login");
  document.getElementById("tabRegister").onclick = () => setMode("register");
  setMode("login");

  document.getElementById("authSubmit").onclick = async () => {
    const msg = document.getElementById("authMsg");
    msg.className = "err";
    msg.textContent = "";
    const name = document.getElementById("authName").value.trim();
    const email = document.getElementById("authEmail").value.trim();
    const password = document.getElementById("authPass").value;
    try {
      const endpoint = mode === "login" ? "/api/auth/login" : "/api/auth/register";
      const r = await api(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password })
      });
      currentUser = r.user;
      updateTopProfile();
      const d = await api("/api/user/data").catch(() => null);
      if (d && d.status) mergeLocalAndServer(d.data);
      location.hash = "#profile";
      route();
    } catch (e) { msg.textContent = e.message; }
  };
  document.getElementById("googleBtn").onclick = () => { window.location.href = "/api/auth/google"; };
  document.getElementById("githubBtn").onclick = () => { window.location.href = "/api/auth/github"; };

  const hash = location.hash || "";
  if (hash.includes("err=")) {
    const err = new URLSearchParams(hash.split("?")[1] || "").get("err");
    document.getElementById("authMsg").textContent = "Login gagal: " + err;
  }
}

function formatReadDuration(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  if (s < 60) return s + " detik";
  const m = Math.floor(s / 60);
  if (m < 60) return m + " menit";
  const h = Math.floor(m / 60);
  const rm = m % 60;
  if (h < 24) return h + " jam" + (rm ? " " + rm + " menit" : "");
  const d = Math.floor(h / 24);
  const rh = h % 24;
  return d + " hari" + (rh ? " " + rh + " jam" : "");
}

function formatLbValue(type, period, val) {
  if (type === "read") return formatReadDuration(val);
  if (type === "chess") {
    if (period === "all") return val + " Elo";
    return val + " menang";
  }
  if (type === "reversi") return val + " menang";
  if (type === "2048") return val + " poin";
  return String(val);
}

async function viewLeaderboard() {
  appEl.innerHTML =
    '<div class="lb-box">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">' +
      '<h2 style="margin:0">Peringkat</h2>' +
      '<button class="btn secondary" onclick="location.hash=\'#profile\'">Kembali ke Profil</button>' +
    '</div>' +
      '<div class="chips" id="lbPeriodTabs" style="margin-top:0">' +
        '<button class="chip active" data-period="all">All-Time</button>' +
        '<button class="chip" data-period="weekly">Mingguan</button>' +
      '</div>' +
      '<div class="chips" id="lbTypeTabs">' +
        '<button class="chip active" data-type="read">Waktu Baca</button>' +
        '<button class="chip" data-type="chess">Catur</button>' +
        '<button class="chip" data-type="reversi">Reversi</button>' +
        '<button class="chip" data-type="2048">2048</button>' +
      '</div>' +
      '<div id="lbList"><div class="empty">Memuat peringkat...</div></div>' +
    '</div>';

  let period = "all";
  let type = "read";

  const loadList = async () => {
    const listEl = document.getElementById("lbList");
    listEl.innerHTML = '<div class="empty">Memuat peringkat...</div>';
    try {
      const r = await api("/api/leaderboard?type=" + encodeURIComponent(type) + "&period=" + encodeURIComponent(period));
      const data = r.data || [];
      if (!data.length) {
        listEl.innerHTML = '<div class="empty">Belum ada data peringkat untuk kategori ini.</div>';
        return;
      }
      listEl.innerHTML = data.map((item, idx) => {
        const initial = (item.name || "U").charAt(0).toUpperCase();
        const avatarHtml = item.avatar
          ? '<img src="' + escHtml(item.avatar) + '" alt="Avatar" style="width:32px;height:32px;border-radius:50%;object-fit:cover" />'
          : '<span style="width:32px;height:32px;border-radius:50%;background:var(--card2);display:inline-flex;align-items:center;justify-content:center;font-weight:800;color:var(--accent)">' + escHtml(initial) + '</span>';
        return (
          '<div class="lb-row">' +
            '<span class="lb-rank">#' + (idx + 1) + '</span>' +
            avatarHtml +
            '<span class="lb-name">' + escHtml(item.name || "User") + '</span>' +
            '<span class="lb-val">' + escHtml(formatLbValue(type, period, item.value)) + '</span>' +
          '</div>'
        );
      }).join("");
    } catch (e) {
      listEl.innerHTML = '<div class="empty err">' + escHtml(e.message) + '</div>';
    }
  };

  document.querySelectorAll("#lbPeriodTabs .chip").forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll("#lbPeriodTabs .chip").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      period = btn.dataset.period;
      loadList();
    };
  });

  document.querySelectorAll("#lbTypeTabs .chip").forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll("#lbTypeTabs .chip").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      type = btn.dataset.type;
      loadList();
    };
  });

  loadList();
}

function viewGames() {
  appEl.innerHTML =
    '<div class="games-box">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">' +
      '<h2 style="margin:0">Game Lokal</h2>' +
      '<button class="btn secondary" onclick="location.hash=\'#profile\'">Kembali ke Profil</button>' +
    '</div>' +
      '<p class="meta" style="margin-bottom:12px">Semua game berjalan lokal di browser tanpa API. Login untuk mencatat skor ke Peringkat.</p>' +
      '<div id="gamesMenu" class="game-grid">' +
        '<div class="game-card" data-game="chess">' +
          '<div class="game-ico">' +
            '<svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 01-10 0V4z"/><path d="M7 6H4a2 2 0 002 4h1M17 6h3a2 2 0 01-2 4h-1"/></svg>' +
          '</div>' +
          '<h3>Catur</h3>' +
          '<p>Elo, lawan bot 3 level</p>' +
        '</div>' +
        '<div class="game-card" data-game="2048">' +
          '<div class="game-ico">' +
            '<svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M9 3v18M15 3v18M3 9h18M3 15h18"/></svg>' +
          '</div>' +
          '<h3>2048</h3>' +
          '<p>Gabungkan angka, skor terbaik</p>' +
        '</div>' +
        '<div class="game-card" data-game="reversi">' +
          '<div class="game-ico">' +
            '<svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="9" cy="12" r="5"/><circle cx="15" cy="12" r="5"/></svg>' +
          '</div>' +
          '<h3>Reversi</h3>' +
          '<p>Othello 8x8 lawan bot</p>' +
        '</div>' +
      '</div>' +
      '<div id="gameStage" style="margin-top:16px"></div>' +
    '</div>';

  const stage = document.getElementById("gameStage");
  const menu = document.getElementById("gamesMenu");

  document.querySelectorAll("#gamesMenu .game-card").forEach((card) => {
    card.onclick = () => {
      const game = card.dataset.game;
      menu.style.display = "none";
      stage.innerHTML =
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">' +
          '<strong>' + (game === "chess" ? "Catur" : game === "2048" ? "2048" : "Reversi") + '</strong>' +
          '<button class="btn secondary" id="backToGamesBtn">Kembali</button>' +
        '</div>' +
        '<div id="gameMount"></div>';

      document.getElementById("backToGamesBtn").onclick = () => {
        if (window.stopCurrentGame) window.stopCurrentGame();
        stage.innerHTML = "";
        menu.style.display = "";
      };

      if (window.startGame) {
        window.startGame(game, document.getElementById("gameMount"));
      }
    };
  });
}

function updateBottomNav() {
  const hash = location.hash || "#home";
  const active = hash.includes("explore") ? "explore"
    : hash.includes("library") ? "library"
    : hash.includes("profile") || hash.includes("login") || hash.includes("games") || hash.includes("leaderboard") ? "profile"
    : "home";
  document.querySelectorAll(".bottom-nav a").forEach((a) => {
    a.classList.toggle("active", a.dataset.nav === active);
  });
}

async function route() {
  if (window.readTracker && readTracker.stop) readTracker.stop();
  if (window.stopCurrentGame) window.stopCurrentGame();
  document.body.classList.remove("reading-mode");
  updateBottomNav();

  const hash = location.hash || "#home";
  const parts = hash.slice(1).split("?");
  const pathPart = parts[0];
  const params = new URLSearchParams(parts[1] || "");

  if (pathPart === "" || pathPart === "home") return viewHome();
  if (pathPart === "explore") return viewExplore();
  if (pathPart === "games") return viewGames();
  if (pathPart === "library") return viewLibrary();
  if (pathPart === "leaderboard") return viewLeaderboard();
  if (pathPart === "profile" || pathPart === "login") return viewProfile();
  if (pathPart.indexOf("manga/") === 0) return viewManga(decodeURIComponent(pathPart.split("/")[1]));
  if (pathPart.indexOf("read/") === 0) {
    return viewReader(decodeURIComponent(pathPart.split("/")[1]), params);
  }

  location.hash = "#home";
}

window.addEventListener("hashchange", route);
window.addEventListener("load", () => {
  route();
  initAuth().then(() => {
    updateTopProfile();
    if ((location.hash || "#home") !== "#home") route();
  }).catch(() => {});
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
});
