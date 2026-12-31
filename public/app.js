const appEl = document.getElementById("app");
const logoutBtn = document.getElementById("logoutBtn");
if (logoutBtn) logoutBtn.style.display = "none";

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
  let hist = getHist().filter((h) => !(h.mangaId === item.mangaId && h.chapterId === item.chapterId));
  hist.unshift(Object.assign({}, item, { t: Date.now() }));
  saveHist(hist);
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

window.openChapter = function (chId, mangaId, lang, extUrl) {
  if (extUrl) {
    window.open(extUrl, "_blank");
  } else {
    location.hash = "#read/" + chId + "?manga=" + mangaId + "&lang=" + lang;
  }
};

// Home dengan tab Populer / Last Update / Rating
async function viewHome() {
  appEl.innerHTML =
    '<div class="chips" id="homeTabs" style="margin-top:0">' +
      '<button class="chip active" data-mode="popular">Populer</button>' +
      '<button class="chip" data-mode="latest">Last Update</button>' +
      '<button class="chip" data-mode="rating">Rating</button>' +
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
    const tags = (tagsRes.data || []).slice(0, 40);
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
  loading("Memuat detail komik...");
  try {
    const detailRes = await api("/api/manga/" + id);
    const m = detailRes.data;
    const isFav = getFavs().some((f) => f.id === m.id);

    appEl.innerHTML =
      '<div class="detail-head">' +
        '<img loading="lazy" src="' + imgProxy(m.cover) + '" alt="' + escHtml(m.title) + '" />' +
        '<div>' +
          '<h2>' + escHtml(m.title) + '</h2>' +
          '<div class="meta">Status: ' + escHtml(m.status || "-") + ' • Tahun: ' + escHtml(m.year || "-") + '</div>' +
          '<div class="meta">Author: ' + escHtml(m.author || "-") + '</div>' +
          '<div class="chips">' + (m.tags || []).map((t) => '<span class="chip">' + escHtml(t.name) + '</span>').join("") + '</div>' +
          '<div class="desc">' + formatDesc(m.description) + '</div>' +
          '<div style="margin-top:10px"><button class="btn" id="favBtn">' + (isFav ? "★ Hapus Favorit" : "☆ Tambah Favorit") + '</button></div>' +
        '</div>' +
      '</div>' +
      '<div class="chips" id="langTabs">' +
        '<button class="chip active" data-lang="id">Chapter Indonesia</button>' +
        '<button class="chip" data-lang="en">Chapter English</button>' +
      '</div>' +
      '<div id="chapterNote" class="small" style="margin-bottom:8px"></div>' +
      '<div id="chapterList"><div class="empty">Memuat chapter...</div></div>';

    document.getElementById("favBtn").onclick = () => {
      toggleFav(m);
      viewManga(id);
    };

    const loadChapters = async (lang, autoFallback) => {
      const box = document.getElementById("chapterList");
      const note = document.getElementById("chapterNote");
      note.textContent = "";
      box.innerHTML = '<div class="empty">Memuat chapter (' + lang.toUpperCase() + ')...</div>';
      try {
        const r = await api("/api/manga/" + id + "/chapters?lang=" + lang);
        if (!r.data.length) {
          if (autoFallback && lang === "id") {
            const enBtn = document.querySelector('#langTabs .chip[data-lang="en"]');
            if (enBtn) {
              document.querySelectorAll("#langTabs .chip").forEach((b) => b.classList.remove("active"));
              enBtn.classList.add("active");
              note.textContent = "Belum ada chapter Indonesia, menampilkan chapter English.";
              return loadChapters("en", false);
            }
          }
          box.innerHTML = '<div class="empty">Belum ada chapter bahasa ' + lang.toUpperCase() + '.</div>';
          return;
        }
        box.innerHTML = r.data.map((ch) => {
          const ext = ch.externalUrl ? ch.externalUrl.replace(/'/g, "\\'") : "";
          const badge = ch.externalUrl
            ? ' <span class="chip" style="font-size:10px;padding:2px 8px;">Eksternal</span>'
            : "";
          return (
            '<div class="chapter-item" onclick="openChapter(\'' + ch.id + '\',\'' + id + '\',\'' + lang + '\',\'' + ext + '\')">' +
              '<div>' +
                '<div class="no">Chapter ' + escHtml(ch.chapter) + (ch.title ? " - " + escHtml(ch.title) : "") + badge + '</div>' +
                '<div class="small">' + escHtml(ch.group || "Scanlation") + ' • ' + (ch.pages || 0) + ' halaman</div>' +
              '</div>' +
              '<span class="small">' + ch.lang.toUpperCase() + '</span>' +
            '</div>'
          );
        }).join("");
      } catch (e) {
        box.innerHTML = '<div class="empty err">' + escHtml(e.message) + '</div>';
      }
    };

    document.querySelectorAll("#langTabs .chip").forEach((btn) => {
      btn.onclick = () => {
        document.querySelectorAll("#langTabs .chip").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        loadChapters(btn.dataset.lang, false);
      };
    });

    loadChapters("id", true);
  } catch (e) {
    errorBox(e.message);
  }
}

async function viewReader(chapterId, params) {
  const mangaId = params.get("manga") || "";
  const lang = params.get("lang") || "id";
  loading("Memuat halaman chapter...");
  try {
    const pagesRes = await api("/api/chapter/" + chapterId + "/pages");
    const pages = pagesRes.data;
    if (!pages || !pages.length) throw new Error("Chapter ini tidak memiliki halaman gambar.");

    const useSaver = localStorage.getItem("md_saver") === "1";

    let chapters = [];
    let mangaTitle = "";
    if (mangaId) {
      const [chRes, mRes] = await Promise.all([
        api("/api/manga/" + mangaId + "/chapters?lang=" + lang),
        api("/api/manga/" + mangaId).catch(() => null),
      ]);
      chapters = (chRes.data || []).filter((c) => !c.externalUrl);
      if (mRes && mRes.data) mangaTitle = mRes.data.title;
    }

    const asc = chapters.slice().reverse();
    const idx = asc.findIndex((c) => c.id === chapterId);
    const cur = idx >= 0 ? asc[idx] : null;
    const prev = idx > 0 ? asc[idx - 1] : null;
    const next = idx >= 0 && idx < asc.length - 1 ? asc[idx + 1] : null;

    if (mangaId) {
      recordHist({
        mangaId,
        mangaTitle: mangaTitle || "Komik",
        chapterId,
        chapterNum: (cur && cur.chapter) || "-",
        lang,
      });
    }

    appEl.innerHTML =
      '<div class="reader-bar">' +
        '<div><strong>Chapter ' + escHtml((cur && cur.chapter) || "-") + '</strong><div class="small">' + escHtml(mangaTitle || "") + '</div></div>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
          (prev ? '<button class="btn" onclick="location.hash=\'#read/' + prev.id + '?manga=' + mangaId + '&lang=' + lang + '\'">« Prev</button>' : "") +
          '<button class="btn" id="saverBtn">' + (useSaver ? "Kualitas: Hemat" : "Kualitas: Normal") + '</button>' +
          (next ? '<button class="btn" onclick="location.hash=\'#read/' + next.id + '?manga=' + mangaId + '&lang=' + lang + '\'">Next »</button>' : "") +
        '</div>' +
      '</div>' +
      '<div class="pages">' +
        pages.map((p, i) => {
          const url = useSaver && p.saver ? p.saver : p.normal;
          return '<img loading="lazy" decoding="async" src="' + imgProxy(url) + '" alt="Halaman ' + (i + 1) + '" />';
        }).join("") +
      '</div>';

    document.getElementById("saverBtn").onclick = () => {
      localStorage.setItem("md_saver", useSaver ? "0" : "1");
      viewReader(chapterId, params);
    };
  } catch (e) {
    appEl.innerHTML = '<div class="empty"><p class="err">' + escHtml(e.message) + '</p>' +
      (mangaId ? '<button class="btn" onclick="location.hash=\'#manga/' + mangaId + '\'">Kembali ke Detail</button> ' : '') +
      '<button class="btn" onclick="route()">Coba Lagi</button></div>';
  }
}

function viewLibrary() {
  const favs = getFavs();
  const hist = getHist();
  appEl.innerHTML =
    '<h3 style="margin:0 0 10px">Favorit (' + favs.length + ')</h3>' +
    '<div class="grid">' +
      (favs.map((f) =>
        '<div class="card" onclick="location.hash=\'#manga/' + f.id + '\'">' +
          '<img loading="lazy" src="' + imgProxy(f.cover) + '" alt="' + escHtml(f.title) + '" />' +
          '<div class="info"><div class="title">' + escHtml(f.title) + '</div></div>' +
        '</div>'
      ).join("") || '<div class="empty">Belum ada favorit.</div>') +
    '</div>' +
    '<h3 style="margin:20px 0 10px">Riwayat Baca (' + hist.length + ')</h3>' +
    (hist.map((h) =>
      '<div class="chapter-item" onclick="location.hash=\'#read/' + h.chapterId + '?manga=' + h.mangaId + '&lang=' + h.lang + '\'">' +
        '<div>' +    '<div class="no">' + escHtml(h.mangaTitle) + ' — Chapter ' + escHtml(h.chapterNum) + '</div>' +
          '<div class="small">Bahasa ' + h.lang.toUpperCase() + ' • ' + new Date(h.t).toLocaleString("id-ID") + '</div>' +
        '</div>' +
        '<span class="small">Lanjut »</span>' +
      '</div>'
    ).join("") || '<div class="empty">Belum ada riwayat baca.</div>');
}

async function route() {
  const hash = location.hash || "#home";
  const parts = hash.slice(1).split("?");
  const pathPart = parts[0];
  const params = new URLSearchParams(parts[1] || "");

  if (pathPart === "" || pathPart === "home") return viewHome();
  if (pathPart === "explore") return viewExplore();
  if (pathPart === "library") return viewLibrary();
  if (pathPart.indexOf("manga/") === 0) return viewManga(pathPart.split("/")[1]);
  if (pathPart.indexOf("read/") === 0) return viewReader(pathPart.split("/")[1], params);

  location.hash = "#home";
}

window.addEventListener("hashchange", route);
window.addEventListener("load", () => {
  route();
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
});
