const appEl = document.getElementById("app");
const gateEl = document.getElementById("gate");
const gateInput = document.getElementById("gateInput");
const gateBtn = document.getElementById("gateBtn");
const gateErr = document.getElementById("gateErr");
const logoutBtn = document.getElementById("logoutBtn");

function getKey() {
  return localStorage.getItem("site_key") || "";
}

function imgProxy(url) {
  if (!url) return "";
  const k = getKey();
  return "/api/img?u=" + encodeURIComponent(url) + "&key=" + encodeURIComponent(k);
}

async function api(path) {
  const k = getKey();
  const sep = path.includes("?") ? "&" : "?";
  const res = await fetch(path + sep + "key=" + encodeURIComponent(k), {
    headers: { "X-Site-Key": k },
  });
  const json = await res.json().catch(() => ({ status: false, message: "Respon bukan JSON" }));
  if (!res.ok) throw new Error(json.message || ("HTTP " + res.status));
  return json;
}

function showGate() { gateEl.classList.remove("hidden"); }
function hideGate() { gateEl.classList.add("hidden"); }

async function checkAuth() {
  const k = getKey();
  if (!k) { showGate(); return false; }
  try {
    await api("/api/tags");
    hideGate();
    return true;
  } catch {
    showGate();
    return false;
  }
}

gateBtn.addEventListener("click", async () => {
  gateErr.textContent = "";
  const key = gateInput.value.trim();
  if (!key) { gateErr.textContent = "Isi kunci dulu."; return; }
  try {
    const res = await fetch("/api/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key }),
    });
    const json = await res.json();
    if (!res.ok || !json.status) throw new Error(json.message || "Kunci salah");
    localStorage.setItem("site_key", key);
    hideGate();
    route();
  } catch (e) {
    gateErr.textContent = e.message;
  }
});

logoutBtn.addEventListener("click", () => {
  localStorage.removeItem("site_key");
  location.hash = "#home";
  location.reload();
});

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
  const title = (m.title || "Tanpa Judul").replace(/</g, "&lt;");
  return (
    '<div class="card" onclick="location.hash=\'#manga/' + m.id + '\'">' +
      '<img loading="lazy" decoding="async" src="' + imgProxy(m.cover) + '" alt="' + title + '" />' +
      '<div class="info">' +
        '<div class="title">' + title + '</div>' +
        '<div class="sub">' + (m.status || "") + (m.year ? " • " + m.year : "") + '</div>' +
      '</div>' +
    '</div>'
  );
}

function loading(text) { appEl.innerHTML = '<div class="empty">' + (text || "Memuat...") + '</div>'; }
function errorBox(msg) {
  appEl.innerHTML = '<div class="empty"><p class="err">' + msg + '</p><button class="btn" onclick="route()">Coba Lagi</button></div>';
}

async function viewHome() {
  loading("Memuat komik populer...");
  try {
    const [pop, latest] = await Promise.all([
      api("/api/home?mode=popular"),
      api("/api/home?mode=latest"),
    ]);
    appEl.innerHTML =
      '<h3 style="margin:0 0 10px">Populer</h3>' +
      '<div class="grid">' + (pop.data.map(mangaCard).join("") || '<div class="empty">Kosong</div>') + '</div>' +
      '<h3 style="margin:20px 0 10px">Update Terbaru</h3>' +
      '<div class="grid">' + (latest.data.map(mangaCard).join("") || '<div class="empty">Kosong</div>') + '</div>';
  } catch (e) {
    errorBox(e.message);
  }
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
        tags.map((t) => '<button class="chip" data-tag="' + t.id + '">' + t.name + '</button>').join("") +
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
        resEl.innerHTML = '<div class="empty err">' + e.message + '</div>';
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
        '<img loading="lazy" src="' + imgProxy(m.cover) + '" alt="' + m.title + '" />' +
        '<div>' +
          '<h2>' + m.title + '</h2>' +
          '<div class="meta">Status: ' + (m.status || "-") + ' • Tahun: ' + (m.year || "-") + '</div>' +
          '<div class="meta">Author: ' + (m.author || "-") + '</div>' +
          '<div class="chips">' + (m.tags || []).map((t) => '<span class="chip">' + t.name + '</span>').join("") + '</div>' +
          '<div class="desc">' + (m.description || "Tidak ada sinopsis.") + '</div>' +
          '<div style="margin-top:10px"><button class="btn" id="favBtn">' + (isFav ? "★ Hapus Favorit" : "☆ Tambah Favorit") + '</button></div>' +
        '</div>' +
      '</div>' +
      '<div class="chips" id="langTabs">' +
        '<button class="chip active" data-lang="id">Chapter Indonesia</button>' +
        '<button class="chip" data-lang="en">Chapter English</button>' +
      '</div>' +
      '<div id="chapterList"><div class="empty">Memuat chapter...</div></div>';

    document.getElementById("favBtn").onclick = () => {
      toggleFav(m);
      viewManga(id);
    };

    const loadChapters = async (lang) => {
      const box = document.getElementById("chapterList");
      box.innerHTML = '<div class="empty">Memuat chapter (' + lang.toUpperCase() + ')...</div>';
      try {
        const r = await api("/api/manga/" + id + "/chapters?lang=" + lang);
        if (!r.data.length) {
          box.innerHTML = '<div class="empty">Belum ada chapter bahasa ' + lang.toUpperCase() + '.</div>';
          return;
        }
        box.innerHTML = r.data.map((ch) =>
          '<div class="chapter-item" onclick="location.hash=\'#read/' + ch.id + '?manga=' + id + '&lang=' + lang + '\'">' +
            '<div>' +
              '<div class="no">Chapter ' + ch.chapter + (ch.title ? " - " + ch.title : "") + '</div>' +
              '<div class="small">' + (ch.group || "Scanlation") + ' • ' + (ch.pages || 0) + ' halaman</div>' +
            '</div>' +
            '<span class="small">' + ch.lang.toUpperCase() + '</span>' +
          '</div>'
        ).join("");
      } catch (e) {
        box.innerHTML = '<div class="empty err">' + e.message + '</div>';
      }
    };

    document.querySelectorAll("#langTabs .chip").forEach((btn) => {
      btn.onclick = () => {
        document.querySelectorAll("#langTabs .chip").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        loadChapters(btn.dataset.lang);
      };
    });

    loadChapters("id");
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
    const useSaver = localStorage.getItem("md_saver") === "1";

    let chapters = [];
    let mangaTitle = "";
    if (mangaId) {
      const [chRes, mRes] = await Promise.all([
        api("/api/manga/" + mangaId + "/chapters?lang=" + lang),
        api("/api/manga/" + mangaId).catch(() => null),
      ]);
      chapters = chRes.data || [];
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
        '<div><strong>Chapter ' + ((cur && cur.chapter) || "-") + '</strong><div class="small">' + (mangaTitle || "") + '</div></div>' +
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
    errorBox(e.message);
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
          '<img loading="lazy" src="' + imgProxy(f.cover) + '" alt="' + f.title + '" />' +
          '<div class="info"><div class="title">' + f.title + '</div></div>' +
        '</div>'
      ).join("") || '<div class="empty">Belum ada favorit.</div>') +
    '</div>' +
    '<h3 style="margin:20px 0 10px">Riwayat Baca (' + hist.length + ')</h3>' +
    (hist.map((h) =>
      '<div class="chapter-item" onclick="location.hash=\'#read/' + h.chapterId + '?manga=' + h.mangaId + '&lang=' + h.lang + '\'">' +
        '<div>' +
          '<div class="no">' + h.mangaTitle + ' — Chapter ' + h.chapterNum + '</div>' +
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
window.addEventListener("load", async () => {
  const ok = await checkAuth();
  if (!ok) return;
  route();

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
});
