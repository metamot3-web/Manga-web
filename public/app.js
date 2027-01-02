const appEl = document.getElementById("app");
let currentUser = null;

function imgProxy(url) {
  if (!url) return "";
  return "/api/img?u=" + encodeURIComponent(url);
}

async function api(path, options) {
  const res = await fetch(path, options || {});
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

function chapterKey(ch) {
  return "md:" + ch.id;
}

function getFavs() {
  try { return JSON.parse(localStorage.getItem("md_favs") || "[]"); } catch { return []; }
}
function getHist() {
  try { return JSON.parse(localStorage.getItem("md_hist") || "[]"); } catch { return []; }
}


const STREAK_KEY = "md_streak";
const STREAK_DAY_MS = 24 * 60 * 60 * 1000;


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

function getStreak() {
  try {
    const raw = JSON.parse(localStorage.getItem(STREAK_KEY) || "null");
    if (!raw || typeof raw !== "object") return { count: 0, lastReadAt: 0 };
    return { count: Number(raw.count) || 0, lastReadAt: Number(raw.lastReadAt) || 0 };
  } catch {
    return { count: 0, lastReadAt: 0 };
  }
}

function saveStreakObj(st) {
  const clean = { count: Number(st && st.count) || 0, lastReadAt: Number(st && st.lastReadAt) || 0 };
  if (clean.count > 0) localStorage.setItem(STREAK_KEY, JSON.stringify(clean));
  else localStorage.removeItem(STREAK_KEY);
  pushUserData();
}

function streakColorClass(count) {
  if (count > 100) return "streak-black";
  if (count > 60) return "streak-purple";
  if (count > 30) return "streak-red";
  if (count > 10) return "streak-orange";
  return "streak-yellow";
}

function streakLabel(count) {
  if (count <= 0) return "Belum ada streak";
  return count + " hari beruntun";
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

function streakHtml() {
  const st = getStreak();
  if (!st.count) return "";
  const cls = streakColorClass(st.count);
  return '<span class="streak-pill ' + cls + '">Streak ' + st.count + ' hari</span>';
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
  else favs.unshift({ id: manga.id, title: manga.title, cover: manga.cover, t: Date.now() });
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

function mangaCard(m) {
  const title = escHtml(m.title || "Tanpa Judul");
  return (
    '<div class="card" onclick="location.hash=\'#manga/' + m.id + '\'">' +
      '<img loading="lazy" decoding="async" src="' + imgProxy(m.cover) + '" alt="' + title + '" />' +
      '<div class="info">' +
        '<div class="title">' + title + '</div>' +
        '<div class="sub">' + escHtml(m.status || "") + (m.year ? " - " + m.year : "") + '</div>' +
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
  if (extUrl) window.open(extUrl, "_blank");
  else location.hash = "#read/" + encodeURIComponent(chapterUid) + "?manga=" + mangaId + "&lang=" + lang;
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

  const loadMode = async (mode, reset) => {
    if (loadingMore) return;
    loadingMore = true;
    currentMode = mode;
    if (reset) {
      nextOffset = null;
      grid.innerHTML = '<div class="empty">Memuat...</div>';
      wrap.style.display = "none";
    }
    moreBtn.disabled = true;
    moreBtn.textContent = "Memuat...";
    try {
      let url = "/api/home?mode=" + encodeURIComponent(mode);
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
      grid.insertAdjacentHTML("beforeend", '<div class="empty err">' + escHtml(e.message) + '</div>');
      moreBtn.disabled = false;
      moreBtn.textContent = "Muat Lebih Banyak";
    } finally {
      loadingMore = false;
    }
  };

  moreBtn.onclick = () => loadMode(currentMode, false);

  document.querySelectorAll("#homeTabs .chip").forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll("#homeTabs .chip").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      loadMode(btn.dataset.mode, true);
    };
  });

  loadMode("popular", true);
}

async function viewExplore() {
  loading("Memuat genre...");
  try {
    const tagsRes = await api("/api/tags");
    const tags = (tagsRes.data || []).slice().sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
    const selected = new Set();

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
        '<button class="btn secondary" id="genreBtn">Pilih Genre</button>' +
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

    let page = 0;
    let loadingMore = false;
    let done = false;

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
        genreInfo.textContent = names.slice(0, 4).join(", ") + (names.length > 4 ? " +" + (names.length - 4) : "");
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
        let url = "/api/search?q=" + encodeURIComponent(q) +
          "&lang=" + encodeURIComponent(lang) +
          "&page=" + page;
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

    genreBtn.onclick = openGenreModal;
    document.getElementById("searchBtn").onclick = () => loadSearch(true);
    document.getElementById("langSel").onchange = () => loadSearch(true);

    updateGenreUi();
    loadSearch(true);
  } catch (e) {
    errorBox(e.message);
  }
}

async function viewManga(id) {
  loading("Memuat detail & chapter...");
  try {
    const [detailRes, chRes] = await Promise.all([
      api("/api/manga/" + id),
      api("/api/manga/" + id + "/chapters")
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
      return '<button class="btn block" onclick="openChapter(\'' + uid + '\',\'' + id + '\',\'' + ch.lang + '\',\'\')">' + label + ' Ch. ' + escHtml(ch.chapter) + '</button>';
    };
    const quickHtml = qBtn(firstCh, "Baca") + qBtn(lastCh, "Terakhir");

    appEl.innerHTML =
      '<div class="detail-head">' +
        '<img loading="lazy" src="' + imgProxy(m.cover) + '" alt="' + escHtml(m.title) + '" />' +
        '<div>' +
          '<h2>' + escHtml(m.title) + '</h2>' +
          '<div class="meta">Status: ' + escHtml(m.status || "-") + ' - Tahun: ' + escHtml(m.year || "-") + '</div>' +
          '<div class="meta">Author: ' + escHtml(m.author || "-") + '</div>' +
          '<div class="chips">' + (m.tags || []).map((t) => '<span class="chip">' + escHtml(t.name) + '</span>').join("") + '</div>' +
          '<div class="desc">' + formatDesc(m.description) + '</div>' +
          '<div class="detail-actions">' +
            (lastRead ? '<button class="btn" onclick="openChapter(\'' + lastRead.chapterUid + '\',\'' + id + '\',\'' + lastRead.lang + '\',\'\')">Lanjut Ch. ' + escHtml(lastRead.chapterNum) + '</button>' : '') +
            '<button class="btn secondary" id="favBtn">' + (isFav ? "Hapus Favorit" : "Tambah Favorit") + '</button>' +
          '</div>' +
          '<div class="detail-quick">' + quickHtml + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="meta" style="margin-bottom:8px">Sumber aktif: MangaDex (' + (payload.sources ? payload.sources.mangadex : listComplete.length) + ' chapter)</div>' +
      '<div class="chips" id="viewTabs">' +
        '<button class="chip active" data-view="complete">Lengkap (ID+EN)</button>' +
        '<button class="chip" data-view="id">Indonesia</button>' +
        '<button class="chip" data-view="en">English</button>' +
      '</div>' +
      '<div id="chapterList"></div>';

    document.getElementById("favBtn").onclick = () => {
      toggleFav(m);
      viewManga(id);
    };

    const renderList = (list) => {
      const box = document.getElementById("chapterList");
      if (!list || !list.length) {
        box.innerHTML = '<div class="empty">Belum ada chapter yang bisa dibaca.</div>';
        return;
      }
      box.innerHTML = list.map((ch) => {
        const uid = chapterKey(ch);
        const langBadge = '<span class="badge ' + ch.lang + '">' + ch.lang.toUpperCase() + '</span>';
        const srcBadge = '<span class="badge src">MD</span>';
        const isExt = !!ch.externalUrl;
        const extBadge = isExt ? '<span class="badge ext">Eksternal</span>' : '';
        const pageInfo = ch.pages ? (ch.pages + ' hal') : (isExt ? 'Buka situs resmi' : 'MangaDex');
        const extEsc = isExt ? String(ch.externalUrl).replace(/'/g, "\\'") : '';
        return (
          '<div class="chapter-item" onclick="openChapter(\'' + uid + '\',\'' + id + '\',\'' + ch.lang + '\',\'' + extEsc + '\')">' +
            '<div>' +
              '<div class="no">Ch. ' + escHtml(ch.chapter) + (ch.title ? " - " + escHtml(ch.title) : "") + langBadge + srcBadge + extBadge + '</div>' +
              '<div class="small">' + escHtml(ch.group || "Scanlation") + ' - ' + pageInfo + '</div>' +
            '</div>' +
            '<span class="small">Baca</span>' +
          '</div>'
        );
      }).join("");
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
        '<button class="modal-close" onclick="document.getElementById(\'chapterModal\').remove()">Tutup</button>' +
      '</div>' +
      list.map((ch) => {
        const uid = chapterKey(ch);
        const cur = uid === currentUid ? " current" : "";
        const badge = '<span class="badge ' + ch.lang + '">' + ch.lang.toUpperCase() + '</span>';
        return (
          '<div class="chapter-item' + cur + '" data-uid="' + encodeURIComponent(uid) + '" data-lang="' + ch.lang + '" data-ext="' + escHtml(ch.externalUrl || '') + '">' +
            '<div>' +
              '<div class="no">Ch. ' + escHtml(ch.chapter) + (ch.title ? " - " + escHtml(ch.title) : "") + badge + '</div>' +
              '<div class="small">' + escHtml(ch.group || "MangaDex") + ' - ' + (ch.pages ? ch.pages + ' hal' : 'MangaDex') + '</div>' +
            '</div>' +
            '<span class="small">' + (cur ? 'Sedang dibaca' : 'Baca') + '</span>' +
          '</div>'
        );
      }).join("") +
    '</div>';

  document.body.appendChild(box);

  box.querySelectorAll(".chapter-item").forEach((el) => {
    el.onclick = () => {
      const uid = decodeURIComponent(el.dataset.uid);
      const lng = el.dataset.lang || lang;
      const ext = el.dataset.ext || "";
      box.remove();
      if (ext) window.open(ext, "_blank");
      else location.hash = "#read/" + encodeURIComponent(uid) + "?manga=" + mangaId + "&lang=" + lng;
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

    if (mangaId) {
      const [chRes, mRes] = await Promise.all([
        api("/api/manga/" + mangaId + "/chapters"),
        api("/api/manga/" + mangaId).catch(() => null)
      ]);
      list = (chRes.data && chRes.data.chapters) || [];
      if (mRes && mRes.data) mangaTitle = mRes.data.title;
    }

    const readable = list.filter((c) => c && c.readable !== false && !c.externalUrl);
    const asc = readable.slice().reverse();
    const idx = asc.findIndex((c) => chapterKey(c) === chapterUid);
    const cur = idx >= 0 ? asc[idx] : null;
    const prev = idx > 0 ? asc[idx - 1] : null;
    const next = idx >= 0 && idx < asc.length - 1 ? asc[idx + 1] : null;

    if (mangaId) {
      recordHist({
        mangaId,
        mangaTitle: mangaTitle || "Komik",
        chapterUid,
        chapterNum: (cur && cur.chapter) || "-",
        lang: (cur && cur.lang) || lang
      });
    }

    appEl.innerHTML =
      '<div class="reader-bar">' +
        '<div><strong>Ch. ' + escHtml((cur && cur.chapter) || "-") + '</strong><div class="small">' + escHtml(mangaTitle || "") + '</div></div>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
          '<button class="btn secondary" onclick="location.hash=\'#manga/' + mangaId + '\'">Detail</button>' +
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
        '<button ' + (prev ? 'onclick="location.hash=\'#read/' + encodeURIComponent(chapterKey(prev)) + '?manga=' + mangaId + '&lang=' + prev.lang + '\'"' : 'disabled') + '>Mundur</button>' +
        '<button class="primary" id="chListBtn">Daftar Chapter</button>' +
        '<button ' + (next ? 'onclick="location.hash=\'#read/' + encodeURIComponent(chapterKey(next)) + '?manga=' + mangaId + '&lang=' + next.lang + '\'"' : 'disabled') + '>Maju</button>' +
      '</div>';

    document.getElementById("saverBtn").onclick = () => {
      localStorage.setItem("md_saver", useSaver ? "0" : "1");
      viewReader(chapterUid, params);
    };

    document.getElementById("chListBtn").onclick = () => {
      showChapterModal(asc.slice().reverse(), chapterUid, mangaId, lang);
    };
  } catch (e) {
    document.body.classList.remove("reading-mode");
    appEl.innerHTML =
      '<div class="empty">' +
        '<p class="err">' + escHtml(e.message) + '</p>' +
        (mangaId ? '<button class="btn" onclick="location.hash=\'#manga/' + mangaId + '\'">Kembali ke Detail</button> ' : '') +
        '<button class="btn secondary" onclick="route()">Coba Lagi</button>' +
      '</div>';
  }
}

function viewLibrary() {
  const favs = getFavs();
  const hist = getHist();

  appEl.innerHTML =
    '<h3 class="section-title">Favorit (' + favs.length + ')</h3>' +
    '<div class="grid">' +
      (favs.map((f) =>
        '<div class="card" onclick="location.hash=\'#manga/' + f.id + '\'">' +
          '<img loading="lazy" src="' + imgProxy(f.cover) + '" alt="' + escHtml(f.title) + '" />' +
          '<div class="info"><div class="title">' + escHtml(f.title) + '</div></div>' +
        '</div>'
      ).join("") || '<div class="empty">Belum ada favorit.</div>') +
    '</div>' +
    '<h3 class="section-title" style="margin-top:20px">Riwayat Baca (' + hist.length + ')</h3>' +
    (hist.map((h) =>
      '<div class="chapter-item" onclick="location.hash=\'#read/' + encodeURIComponent(h.chapterUid) + '?manga=' + h.mangaId + '&lang=' + h.lang + '\'">' +
        '<div>' +
          '<div class="no">' + escHtml(h.mangaTitle) + ' - Ch. ' + escHtml(h.chapterNum) + ' <span class="badge ' + h.lang + '">' + h.lang.toUpperCase() + '</span></div>' +
          '<div class="small">' + new Date(h.t).toLocaleString("id-ID") + '</div>' +
        '</div>' +
        '<span class="small">Lanjut Baca</span>' +
      '</div>'
    ).join("") || '<div class="empty">Belum ada riwayat baca.</div>');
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

function viewProfile() {
  if (currentUser) {
    const initial = (currentUser.name || currentUser.email || "U").charAt(0).toUpperCase();
    const avatar = currentUser.avatar
      ? '<img src="' + escHtml(currentUser.avatar) + '" alt="Avatar" />'
      : initial;
    const st = getStreak();
    const streakBlock = st.count
      ? '<div class="meta">Streak: ' + streakHtml() + '</div>'
      : '<div class="meta">Streak: belum ada, baca 1 chapter untuk mulai.</div>';

    appEl.innerHTML =
      '<div class="profile-box">' +
        '<h2>Profil</h2>' +
        '<div class="profile-avatar" id="avatarPreview">' + avatar + '</div>' +
        '<input type="file" id="avatarInput" accept="image/*" style="display:none" />' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">' +
          '<button class="btn secondary" id="changeAvatarBtn">Ganti Foto Profil</button>' +
          (currentUser.avatar ? '<button class="btn secondary" id="removeAvatarBtn">Hapus Foto</button>' : '') +
        '</div>' +
        '<div class="meta">Email: ' + escHtml(currentUser.email || "-") + '</div>' +
        '<div class="meta">Metode login: ' + escHtml(currentUser.provider || "email") + '</div>' +
        streakBlock +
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

    document.getElementById("changeAvatarBtn").onclick = () => {
      document.getElementById("avatarInput").click();
    };

    document.getElementById("avatarInput").onchange = (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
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
          msg.textContent = "";
          viewProfile();
        } catch (err) {
          msg.textContent = err.message;
        }
      });
    };

    const removeBtn = document.getElementById("removeAvatarBtn");
    if (removeBtn) {
      removeBtn.onclick = async () => {
        try {
          const r = await api("/api/auth/profile", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ avatar: "" })
          });
          currentUser = r.user;
          viewProfile();
        } catch (err) {
          msg.textContent = err.message;
        }
      };
    }

    document.getElementById("changeAvatarBtn").onclick = () => {
      document.getElementById("avatarInput").click();
    };

    document.getElementById("avatarInput").onchange = (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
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
        } catch (err) {
          msg.textContent = err.message;
        }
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
        } catch (err) {
          msg.textContent = err.message;
        }
      };
    }

    document.getElementById("saveNameBtn").onclick = async () => {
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
        viewProfile();
      } catch (err) {
        msg.textContent = err.message;
      }
    };

    const changePassBtn = document.getElementById("changePassBtn");
    if (changePassBtn) {
      changePassBtn.onclick = async () => {
        passMsg.textContent = "";
        const oldPassword = document.getElementById("oldPass").value;
        const newPassword = document.getElementById("newPass").value;
        try {
          await api("/api/auth/change-password", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ oldPassword, newPassword })
          });
          passMsg.textContent = "";
          passMsg.className = "ok";
          passMsg.textContent = "Password berhasil diganti.";
        } catch (err) {
          passMsg.className = "err";
          passMsg.textContent = err.message;
        }
      };
    }

    document.getElementById("logoutBtn").onclick = async () => {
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
        location.hash = "#home";
        route();
      } catch (err) {
        msg.textContent = err.message;
      }
    };
    return;
  }

  appEl.innerHTML =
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
    } catch (e) {
      msg.textContent = e.message;
    }
  };

  document.getElementById("googleBtn").onclick = () => {
    window.location.href = "/api/auth/google";
  };
  document.getElementById("githubBtn").onclick = () => {
    window.location.href = "/api/auth/github";
  };

  const hash = location.hash || "";
  if (hash.includes("err=")) {
    const err = new URLSearchParams(hash.split("?")[1] || "").get("err");
    document.getElementById("authMsg").textContent = "Login gagal: " + err;
  }
}

function updateBottomNav() {
  const hash = location.hash || "#home";
  const active = hash.includes("explore") ? "explore"
    : hash.includes("library") ? "library"
    : hash.includes("profile") || hash.includes("login") ? "profile"
    : "home";

  document.querySelectorAll(".bottom-nav a").forEach((a) => {
    a.classList.toggle("active", a.dataset.nav === active);
  });
}

async function route() {
  document.body.classList.remove("reading-mode");
  updateBottomNav();

  const hash = location.hash || "#home";
  const parts = hash.slice(1).split("?");
  const pathPart = parts[0];
  const params = new URLSearchParams(parts[1] || "");

  if (pathPart === "" || pathPart === "home") return viewHome();
  if (pathPart === "explore") return viewExplore();
  if (pathPart === "library") return viewLibrary();
  if (pathPart === "profile" || pathPart === "login") return viewProfile();
  if (pathPart.indexOf("manga/") === 0) return viewManga(pathPart.split("/")[1]);
  if (pathPart.indexOf("read/") === 0) {
    return viewReader(decodeURIComponent(pathPart.split("/")[1]), params);
  }

  location.hash = "#home";
}

window.addEventListener("hashchange", route);
window.addEventListener("load", async () => {
  await initAuth();
  route();
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
});
