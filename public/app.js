const appEl = document.getElementById("app");

function imgProxy(url) {
  if (!url) return "";
  return "/api/img?u=" + encodeURIComponent(url);
}

async function api(path) {
  const res = await fetch(path);
  const json = await res.json().catch(() => ({ status: false, message: "Respon bukan JSON" }));
  if (!res.ok) throw new Error(json.message || ("HTTP " + res.status));
  return json;
}

function escHtml(str) {
  return String(str || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function formatDesc(text) {
  if (!text) return "Tidak ada sinopsis.";
  let out = escHtml(text);
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  return out;
}

function getFavs() {
  try { return JSON.parse(localStorage.getItem("md_favs") || "[]"); } catch { return []; }
}
function saveFavs(arr) { localStorage.setItem("md_favs", JSON.stringify(arr)); }
function getHist() {
  try { return JSON.parse(localStorage.getItem("md_hist") || "[]"); } catch { return []; }
}
function saveHist(arr) { localStorage.setItem("md_hist", JSON.stringify(arr.slice(0, 100))); }

function toggleFav(manga) {
  let favs = getFavs();
  const idx = favs.findIndex((f) => f.id === manga.id);
  if (idx >= 0) favs.splice(idx, 1);
  else favs.unshift({ id: manga.id, title: manga.title, cover: manga.cover, t: Date.now() });
  saveFavs(favs);
}

function recordHist(item) {
  let hist = getHist().filter((h) => !(h.chapterUid === item.chapterUid));
  hist.unshift(Object.assign({}, item, { t: Date.now() }));
  saveHist(hist);
}

function getLastRead(mangaId) {
  return getHist().find((h) => h.mangaId === mangaId) || null;
}

function chapterKey(ch) {
  if (ch.source === "comick") return "ck:" + ch.id;
  if (ch.source === "mangasee") return "ms:" + ch.id;
  return "md:" + ch.id;
}

function mangaCard(m) {
  const title = escHtml(m.title || "Tanpa Judul");
  return (
    '<div class="card" onclick="location.hash=\'#manga/' + m.id + '\'">' +
      '<img loading="lazy" decoding="async" src="' + imgProxy(m.cover) + '" alt="' + title + '" />' +
      '<div class="info">' +
        '<div class="title">' + title + '</div>' +
        '<div class="sub">' + escHtml(m.status || "") + (m.year ? " • " + m.year : "") + '</div>' +
      '</div>' +
    '</div>'
  );
}

function loading(text) { appEl.innerHTML = '<div class="empty">' + escHtml(text || "Memuat...") + '</div>'; }
function errorBox(msg) {
  appEl.innerHTML = '<div class="empty"><p class="err">' + escHtml(msg) + '</p><button class="btn" onclick="route()">Coba Lagi</button></div>';
}

window.openChapter = function (chapterUid, mangaId, lang, extUrl) {
  if (extUrl) window.open(extUrl, "_blank");
  else location.hash = "#read/" + encodeURIComponent(chapterUid) + "?manga=" + mangaId + "&lang=" + lang;
};

async function viewHome() {
  appEl.innerHTML =
    '<div class="chips" id="homeTabs" style="margin-top:0">' +
      '<button class="chip active" data-mode="popular">🔥 Populer</button>' +
      '<button class="chip" data-mode="latest">🆕 Last Update</button>' +
      '<button class="chip" data-mode="rating">⭐ Rating</button>' +
    '</div>' +
    '<div id="homeGrid" class="grid"><div class="empty">Memuat...</div></div>';

  const grid = document.getElementById("homeGrid");
  const loadMode = async (mode) => {
    grid.innerHTML = '<div class="empty">Memuat...</div>';
    try {
      const r = await api("/api/home?mode=" + mode);
      grid.innerHTML = r.data.map(mangaCard).join("") || '<div class="empty">Kosong</div>';
    } catch (e) {
      grid.innerHTML = '<div class="empty err">' + escHtml(e.message) + '</div>';
    }
  };

  document.querySelectorAll("#homeTabs .chip").forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll("#homeTabs .chip").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      loadMode(btn.dataset.mode);
    };
  });
  loadMode("popular");
}

async function viewExplore() {
  loading("Memuat genre...");
  try {
    const tagsRes = await api("/api/tags");
    const tags = (tagsRes.data || []).slice(0, 45);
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
      '<div class="chips" id="tagChips">' +
        '<button class="chip active" data-tag="">Semua Genre</button>' +
        tags.map((t) => '<button class="chip" data-tag="' + t.id + '">' + escHtml(t.name) + '</button>').join("") +
      '</div>' +
      '<div id="exploreResults" class="grid"></div>';

    let activeTag = "";
    const loadSearch = async () => {
      const q = document.getElementById("qInput").value.trim();
      const lang = document.getElementById("langSel").value;
      const resEl = document.getElementById("exploreResults");
      resEl.innerHTML = '<div class="empty">Mencari...</div>';
      try {
        const r = await api("/api/search?q=" + encodeURIComponent(q) + "&tag=" + encodeURIComponent(activeTag) + "&lang=" + encodeURIComponent(lang));
        resEl.innerHTML = r.data.map(mangaCard).join("") || '<div class="empty">Tidak ada hasil</div>';
      } catch (e) {
        resEl.innerHTML = '<div class="empty err">' + escHtml(e.message) + '</div>';
      }
    };

    document.getElementById("searchBtn").onclick = loadSearch;
    document.querySelectorAll("#tagChips .chip").forEach((btn) => {
      btn.onclick = () => {
        document.querySelectorAll("#tagChips .chip").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        activeTag = btn.dataset.tag;
        loadSearch();
      };
    });
    loadSearch();
  } catch (e) {
    errorBox(e.message);
  }
}

async function viewManga(id) {
  loading("Memuat detail & chapter multi-sumber...");
  try {
    const [detailRes, chRes] = await Promise.all([
      api("/api/manga/" + id),
      api("/api/manga/" + id + "/chapters")
    ]);
    const m = detailRes.data;
    const payload = chRes.data;
    const isFav = getFavs().some((f) => f.id === m.id);
    const lastRead = getLastRead(m.id);

    const quickList = (payload.chapters || []).filter((c) => c && !c.externalUrl);
    const byNum = quickList.slice().sort((a, b) => parseFloat(a.chapter) - parseFloat(b.chapter));
    const firstCh = byNum[0] || null;
    const lastCh = byNum[byNum.length - 1] || null;
    const qBtn = (ch, label) => {
      if (!ch) return "";
      const uid = chapterKey(ch);
      return '<button class="btn block" onclick="openChapter(\'' + uid + '\',\'' + id + '\',\'' + ch.lang + '\',\'\')">' + label + ' Ch. ' + escHtml(ch.chapter) + '</button>';
    };
    const quickHtml = qBtn(firstCh, "▶ Baca") + qBtn(lastCh, "⏭ Terakhir");

    appEl.innerHTML =
      '<div class="detail-head">' +
        '<img loading="lazy" src="' + imgProxy(m.cover) + '" alt="' + escHtml(m.title) + '" />' +
        '<div>' +
          '<h2>' + escHtml(m.title) + '</h2>' +
          '<div class="meta">Status: ' + escHtml(m.status || "-") + ' • Tahun: ' + escHtml(m.year || "-") + '</div>' +
          '<div class="meta">Author: ' + escHtml(m.author || "-") + '</div>' +
          '<div class="chips">' + (m.tags || []).map((t) => '<span class="chip">' + escHtml(t.name) + '</span>').join("") + '</div>' +
          '<div class="desc">' + formatDesc(m.description) + '</div>' +
          '<div class="detail-actions">' +
            (lastRead ? '<button class="btn" onclick="openChapter(\'' + lastRead.chapterUid + '\',\'' + id + '\',\'' + lastRead.lang + '\',\'\')">▶ Lanjut Ch ' + escHtml(lastRead.chapterNum) + '</button>' : '') +
            '<button class="btn secondary" id="favBtn">' + (isFav ? "★ Hapus Favorit" : "☆ Favorit") + '</button>' +
          '</div>' +
          '<div class="detail-quick">' + quickHtml + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="meta" style="margin-bottom:8px">Sumber aktif: MangaDex (' + payload.sources.mangadex + ') • Comick (' + payload.sources.comick + ') • MangaSee (' + payload.sources.mangasee + ')</div>' +
      '<div class="chips" id="viewTabs">' +
        '<button class="chip active" data-view="complete">Lengkap (ID+EN)</button>' +
        '<button class="chip" data-view="id">Indonesia</button>' +
        '<button class="chip" data-view="en">English</button>' +
      '</div>' +
      '<div id="chapterList"></div>';

    document.getElementById("favBtn").onclick = () => { toggleFav(m); viewManga(id); };

    const renderList = (list) => {
      const box = document.getElementById("chapterList");
      if (!list || !list.length) {
        box.innerHTML = '<div class="empty">Belum ada chapter.</div>';
        return;
      }
      box.innerHTML = list.map((ch) => {
        const uid = chapterKey(ch);
        const langBadge = '<span class="badge ' + ch.lang + '">' + ch.lang.toUpperCase() + '</span>';
        const srcName = ch.source === "mangadex" ? "MD" : (ch.source === "comick" ? "CK" : "MS");
        const srcBadge = '<span class="badge src">' + srcName + '</span>';
        const extBadge = '';
        const isExt = false;
        const pageInfo = ch.pages ? (ch.pages + ' hal') : 'Multi-sumber';
        const extEsc = "";
        return (
          '<div class="chapter-item" onclick="openChapter(\'' + uid + '\',\'' + id + '\',\'' + ch.lang + '\',\'' + extEsc + '\')">' +
            '<div>' +
              '<div class="no">Ch. ' + escHtml(ch.chapter) + (ch.title ? " - " + escHtml(ch.title) : "") + langBadge + srcBadge + extBadge + '</div>' +
              '<div class="small">' + escHtml(ch.group || srcName) + ' • ' + pageInfo + '</div>' +
            '</div>' +
            '<span class="small">Baca »</span>' +
          '</div>'
        );
      }).join("");
    };

    document.querySelectorAll("#viewTabs .chip").forEach((btn) => {
      btn.onclick = () => {
        document.querySelectorAll("#viewTabs .chip").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        if (btn.dataset.view === "complete") renderList(payload.chapters);
        else if (btn.dataset.view === "id") renderList(payload.idChapters);
        else renderList(payload.enChapters);
      };
    });

    renderList(payload.chapters);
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
        '<button class="modal-close" onclick="document.getElementById(\'chapterModal\').remove()">Tutup ✕</button>' +
      '</div>' +
      list.map((ch) => {
        const uid = chapterKey(ch);
        const cur = uid === currentUid ? " current" : "";
        const badge = '<span class="badge ' + ch.lang + '">' + ch.lang.toUpperCase() + '</span>';
        return (
          '<div class="chapter-item' + cur + '" data-uid="' + encodeURIComponent(uid) + '" data-lang="' + ch.lang + '">' +
            '<div>' +
              '<div class="no">Ch. ' + escHtml(ch.chapter) + (ch.title ? " - " + escHtml(ch.title) : "") + badge + '</div>' +
              '<div class="small">' + escHtml(ch.group || "Scanlation") + ' • ' + (ch.pages ? ch.pages + ' hal' : 'Multi-sumber') + '</div>' +
            '</div>' +
            '<span class="small">' + (cur ? 'Sedang dibaca' : 'Baca »') + '</span>' +
          '</div>'
        );
      }).join("") +
    '</div>';
  document.body.appendChild(box);
  box.querySelectorAll(".chapter-item").forEach((el) => {
    el.onclick = () => {
      const uid = decodeURIComponent(el.dataset.uid);
      const lng = el.dataset.lang || lang;
      box.remove();
      location.hash = "#read/" + encodeURIComponent(uid) + "?manga=" + mangaId + "&lang=" + lng;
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
      const payload = chRes.data;
      list = payload.chapters || [];
      if (mRes && mRes.data) mangaTitle = mRes.data.title;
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
        '<button ' + (prev ? 'onclick="location.hash=\'#read/' + encodeURIComponent(chapterKey(prev)) + '?manga=' + mangaId + '&lang=' + prev.lang + '\'"' : 'disabled') + '>« Mundur</button>' +
        '<button class="primary" id="chListBtn">☰ Daftar Ch</button>' +
        '<button ' + (next ? 'onclick="location.hash=\'#read/' + encodeURIComponent(chapterKey(next)) + '?manga=' + mangaId + '&lang=' + next.lang + '\'"' : 'disabled') + '>Maju »</button>' +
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
    appEl.innerHTML = '<div class="empty"><p class="err">' + escHtml(e.message) + '</p>' +
      (mangaId ? '<button class="btn" onclick="location.hash=\'#manga/' + mangaId + '\'">Kembali ke Detail</button> ' : '') +
      '<button class="btn secondary" onclick="route()">Coba Lagi</button></div>';
  }
}

function viewLibrary() {
  const favs = getFavs();
  appEl.innerHTML =
    '<h3 class="section-title">Favorit (' + favs.length + ')</h3>' +
    '<div class="grid">' +
      (favs.map((f) =>
        '<div class="card" onclick="location.hash=\'#manga/' + f.id + '\'">' +
          '<img loading="lazy" src="' + imgProxy(f.cover) + '" alt="' + escHtml(f.title) + '" />' +
          '<div class="info"><div class="title">' + escHtml(f.title) + '</div></div>' +
        '</div>'
      ).join("") || '<div class="empty">Belum ada favorit.</div>') +
    '</div>';
}

function viewHistory() {
  const hist = getHist();
  appEl.innerHTML =
    '<h3 class="section-title">Riwayat Baca (' + hist.length + ')</h3>' +
    (hist.map((h) =>
      '<div class="chapter-item" onclick="location.hash=\'#read/' + encodeURIComponent(h.chapterUid) + '?manga=' + h.mangaId + '&lang=' + h.lang + '\'">' +
        '<div>' +
          '<div class="no">' + escHtml(h.mangaTitle) + ' — Ch. ' + escHtml(h.chapterNum) + ' <span class="badge ' + h.lang + '">' + h.lang.toUpperCase() + '</span></div>' +
          '<div class="small">' + new Date(h.t).toLocaleString("id-ID") + '</div>' +
        '</div>' +
        '<span class="small">Lanjut »</span>' +
      '</div>'
    ).join("") || '<div class="empty">Belum ada riwayat baca.</div>');
}

function updateBottomNav() {
  const hash = location.hash || "#home";
  const active = hash.includes("explore") ? "explore"
    : hash.includes("library") ? "library"
    : hash.includes("history") ? "history"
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
  if (pathPart === "history") return viewHistory();
  if (pathPart.indexOf("manga/") === 0) return viewManga(pathPart.split("/")[1]);
  if (pathPart.indexOf("read/") === 0) return viewReader(decodeURIComponent(pathPart.split("/")[1]), params);

  location.hash = "#home";
}

window.addEventListener("hashchange", route);
window.addEventListener("load", () => {
  route();
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
});
