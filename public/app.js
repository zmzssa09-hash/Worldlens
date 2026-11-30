// WorldLens 화면 스크립트 (빌드 없이 바로 동작)
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : '#');

// ── 언어 ──
const LANG_CODES = window.WL_LANGS.map(([c]) => c);
function pickLang() {
  const q = new URLSearchParams(location.search).get('lang');
  if (LANG_CODES.includes(q)) return q;
  try { const s = localStorage.getItem('wl-lang'); if (LANG_CODES.includes(s)) return s; } catch {}
  const nav = (navigator.language || 'ko').slice(0, 2);
  return LANG_CODES.includes(nav) ? nav : 'ko';
}
let LANG = pickLang();
let T = window.WL_I18N[LANG];
const LOCALE = () => window.WL_LOCALE[LANG];

// ── 글자 크기 (보통 / 크게 / 아주 크게) — 이 브라우저에만 저장 ──
const FONT_STEPS = [1, 1.125, 1.25];
let fontStep = 0;
try { fontStep = Math.min(2, Math.max(0, Number(localStorage.getItem('wl-font')) || 0)); } catch {}
const applyFont = () => { document.documentElement.style.fontSize = `${FONT_STEPS[fontStep] * 100}%`; };
applyFont();

// ── 관심 지역 (첫 방문 때 고름) — null이면 아직 안 고름, []이면 건너뜀 ──
const FAV_REGIONS = ['asia', 'europe', 'middle-east', 'americas', 'africa', 'oceania'];
let FAV = null, storageOk = true;
try { const v = JSON.parse(localStorage.getItem('wl-regions') || 'null'); FAV = Array.isArray(v) ? v.filter((r) => FAV_REGIONS.includes(r)) : null; } catch { storageOk = false; }
function saveFav(list) {
  FAV = list;
  try { localStorage.setItem('wl-regions', JSON.stringify(list)); } catch {}
}
// 관심 주제 ('기타'는 고를 수 없음)
const FAV_CAT_KEYS = ['politics', 'conflict', 'economy', 'tech', 'climate', 'health', 'society', 'culture'];
let FAV_CATS = [];
try { const v = JSON.parse(localStorage.getItem('wl-cats') || '[]'); FAV_CATS = Array.isArray(v) ? v.filter((c) => FAV_CAT_KEYS.includes(c)) : []; } catch {}
function saveFavCats(list) {
  FAV_CATS = list;
  try { localStorage.setItem('wl-cats', JSON.stringify(list)); } catch {}
}
// 따라가는 사건: { [id]: { n: 마지막으로 본 기사 수, t: 따라가기 시작한 시각 } } — 이 기기에만 저장
let FOLLOW = {};
try { const v = JSON.parse(localStorage.getItem('wl-follow') || '{}'); if (v && typeof v === 'object' && !Array.isArray(v)) FOLLOW = v; } catch {}
function saveFollow() { try { localStorage.setItem('wl-follow', JSON.stringify(FOLLOW)); } catch {} }
const isFollowing = (id) => Object.hasOwn(FOLLOW, String(id));

// 첫 문장만 (한눈에 보기용)
const firstSentence = (t = '') => (String(t).match(/^.{12,}?[.!?。！？](?=\s|$)|^.{12,}?[。！？]/)?.[0] || String(t)).trim();

function setLang(l) {
  LANG = l; T = window.WL_I18N[l];
  try { localStorage.setItem('wl-lang', l); } catch {}
  const u = new URL(location.href);
  u.searchParams.delete('lang');
  history.replaceState(null, '', u);
  applyChrome();
  renderPage();
}

// 데이터: 서버 없이 미리 만들어 둔 파일(/data/...)을 읽음
// (GitHub Actions가 주기적으로 뉴스를 모아 이 파일들을 새로 만들어 Vercel에 올림)
const getJson = async (path) => {
  const r = await fetch(path, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${r.status}`);
  return r.json();
};
const api = {
  status: () => getJson('/data/status.json'),
  briefing: () => getJson(`/data/${LANG}/briefing.json`).catch(() => null),
  events: () => getJson(`/data/${LANG}/events.json`),
  event: (id) => getJson(`/data/${LANG}/event/${id}.json`),
};

function ago(iso) {
  if (!iso) return '';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return T.ago_now;
  if (m < 60) return T.ago_m(m);
  const h = Math.round(m / 60);
  if (h < 24) return T.ago_h(h);
  return T.ago_d(Math.round(h / 24));
}
const fmtDay = (iso) => new Date(iso).toLocaleDateString(LOCALE(), { month: 'long', day: 'numeric', weekday: 'short' });
const fmtTime = (iso) => new Date(iso).toLocaleTimeString(LOCALE(), { hour: '2-digit', minute: '2-digit', hour12: false });

const ICON_LENS = '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><circle cx="14" cy="14" r="9"/><path d="M5 14h18M14 5c3 3 3 15 0 18M14 5c-3 3-3 15 0 18" stroke-width="1.6"/><path d="M21 21l6 6" stroke-linecap="round"/></svg>';
const ICON_GLOBE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/></svg>';

// ── 헤더·푸터 ──
const page = document.body.dataset.page;
const FROM_ARCHIVE = page === 'event' && new URLSearchParams(location.search).has('d');
function applyChrome() {
  document.documentElement.lang = LANG === 'zh' ? 'zh-Hans' : LANG;
  const el = $('#site-header');
  el.className = 'site-header';
  el.innerHTML = `<div class="wrap">
    <a class="logo" href="/">${ICON_LENS}<span>WorldLens</span></a>
    <nav class="nav">
      <a href="/" ${page === 'home' || (page === 'event' && !FROM_ARCHIVE) ? 'aria-current="page"' : ''}>${esc(T.nav_today)}</a>
      <a href="/archive" ${page === 'archive' || (page === 'event' && FROM_ARCHIVE) ? 'aria-current="page"' : ''}>${esc(T.nav_archive)}</a>
      <a href="/about" ${page === 'about' ? 'aria-current="page"' : ''}>${esc(T.nav_about)}</a>
    </nav>
    <div class="header-right">
      <span class="status" id="status"><i class="dot"></i><span class="label">${esc(T.st_loading)}</span></span>
      <label class="lang-select" title="${esc(T.lang_label)}">${ICON_GLOBE}
        <select id="lang" aria-label="${esc(T.lang_label)}">${window.WL_LANGS.map(([c, n]) => `<option value="${c}" ${c === LANG ? 'selected' : ''}>${n}</option>`).join('')}</select>
      </label>
      <button class="btn font-btn" id="font-size" title="${esc(T.font_label)}" aria-label="${esc(`${T.font_label}: ${T.font_sizes[fontStep]}`)}"><span aria-hidden="true">A<b>A</b></span></button>
    </div>
  </div>`;
  $('#lang').addEventListener('change', (ev) => setLang(ev.target.value));
  $('#font-size').addEventListener('click', () => {
    fontStep = (fontStep + 1) % FONT_STEPS.length;
    try { localStorage.setItem('wl-font', String(fontStep)); } catch {}
    applyFont();
    $('#font-size').setAttribute('aria-label', `${T.font_label}: ${T.font_sizes[fontStep]}`);
    toast(`${T.font_label}: ${T.font_sizes[fontStep]}`);
  });
  const f = $('#site-footer');
  if (f) f.innerHTML = footerHtml();
  if (page === 'home') document.title = T.title_home;
  if (page === 'about') document.title = T.title_about;
  if (page === 'archive') document.title = T.title_archive;
  if (window.__status) paintStatus(window.__status);
}

// 아래쪽 정보: 소개·약관·문의 + 사업자 정보 (.env에서 설정)
function footerHtml() {
  const s = window.__status?.site || {};
  const biz = [[T.b_name, s.business_name], [T.b_owner, s.owner], [T.b_reg, s.reg_no], [T.b_mail, s.mail_order_no], [T.b_addr, s.address]]
    .filter(([, v]) => v).map(([k, v]) => `<span>${esc(k)} ${esc(v)}</span>`).join('');
  return `<div class="wrap foot">
    <nav class="foot-links" aria-label="${esc(T.f_about)}">
      <a href="/about">${esc(T.f_about)}</a><a href="/terms">${esc(T.f_terms)}</a><a href="/privacy"><b>${esc(T.f_privacy)}</b></a>
      ${s.contact_email ? `<a href="mailto:${esc(s.contact_email)}">${esc(T.f_contact)}</a>` : ''}
    </nav>
    ${biz || s.contact_email ? `<p class="biz">${biz}${s.contact_email ? `<span>${esc(T.f_contact)} ${esc(s.contact_email)}</span>` : ''}</p>` : ''}
    <p class="copy">${esc(T.footer)}</p>
  </div>`;
}

let statusTimer = null;
let lastSeen = { refresh: null, localize: null };
function paintStatus(s, expectRun = false) {
  const st = $('#status');
  if (!st) return;
  const busy = (s.running && s.phase !== 'localize') || (expectRun && !s.running && !s.last_refresh);
  const label = busy ? T.st_busy
    : s.phase === 'localize' ? T.st_localizing
      : T.st_updated(s.mode === 'ai' ? T.st_ai : T.st_demo, ago(s.last_refresh) || T.st_never);
  st.innerHTML = `<i class="dot ${s.mode} ${s.running ? 'busy' : ''}"></i><span class="label">${esc(label)}</span>`;
  st.title = T.st_title(s.sources_ok ?? '?', s.sources_total, s.articles, s.events);
}
async function watchStatus(expectRun = false) {
  clearTimeout(statusTimer);
  let s;
  try { s = await api.status(); } catch { return; }
  window.__status = s;
  paintStatus(s, expectRun);
  // 1단계(수집·분석)가 끝나면 바로, 다른 언어 번역이 끝나면 한 번 더 다시 그림
  const changed = (lastSeen.refresh && s.last_refresh !== lastSeen.refresh) || (lastSeen.running && !s.running);
  lastSeen = { refresh: s.last_refresh, running: s.running };
  if (changed) renderPage();
  statusTimer = setTimeout(() => watchStatus(), s.running || expectRun ? 3000 : 60000);
}

const pills = (countries, max = 6) => {
  const shown = countries.slice(0, max).map((c) => `<span class="pill">${esc(c.name)}</span>`).join('');
  return shown + (countries.length > max ? `<span class="pill">+${countries.length - max}</span>` : '');
};
// 중요도 1~3단계: AI 분석이 매긴 1~10점(e.importance_score)을 묶은 것. AI 분석 전이면 '보도한 나라 수 × 사건 유형 가중치' 규칙으로
// (나라 수만 보면 영어권 매체가 함께 받는 연예·개인 사건이 '매우 중요'가 됐음)
// 예전에 굳혀 둔 과거 뉴스 목록처럼 값이 없으면 나라 수로 대신
const heatLevel = (e) => e.importance || (e.country_count >= 15 ? 3 : e.country_count >= 7 ? 2 : 1);
const heatTitle = (e) => (e.importance_reason ? `${T.imp_ai(e.importance_score)} · ${e.importance_reason}` : T.coverage_title(e.country_count));
const heat = (e) => { const l = heatLevel(e); return `<span class="heat h${l}" title="${esc(heatTitle(e))}"><span aria-hidden="true">${'🔥'.repeat(l)}</span> ${esc(T.heat[l - 1])}</span>`; };
const withLang = (href) => href; // 언어는 저장돼 있어 링크에 붙일 필요 없음

// 사건 카드 (홈·지난 사건 공용). dayMeta가 있으면 '그날' 보도 수를 보여 줌
function cardHtml(e, { fav = false, dayMeta = false, date = '' } = {}) {
  const meta = dayMeta && e.day_countries ? T.ar_day_meta(e.day_countries, e.day_articles) : T.card_meta(e.country_count, e.article_count);
  return `
    <a class="card ${fav ? 'fav' : ''}" href="${withLang(`/event?id=${e.id}${date ? `&d=${date}` : ''}`)}">
      <div class="card-top"><span class="tags"><span class="region-tag" data-region="${esc(e.region)}">${esc(T.regions[e.region] || e.region)}</span>${e.category && T.cats[e.category] ? `<span class="cat-tag">${esc(T.cats[e.category])}</span>` : ''}</span>${heat(e)}</div>
      <h3>${esc(e.title)}</h3>
      ${e.one_line && e.one_line !== e.title ? `<p>${esc(e.one_line)}</p>` : ''}
      <div class="countries">${pills(e.countries)}</div>
      <div class="meta"><span>${esc(meta)}</span>${e.read_min ? `<span class="read" title="${esc(T.read_title)}">⏱ ${esc(T.read_min(e.read_min))}</span>` : ''}<span>${esc(dayMeta ? T.first_seen(fmtDay(e.first_seen)) : ago(e.last_updated))}</span></div>
    </a>`;
}

// ── 홈 ──
let currentRegion = '';
let currentCat = '';
// 중요도 필터: 0 전체 · 3 '매우 중요'만 · 2 '중요'만 · 1 '주목'만 (버튼마다 그 단계만 남김)
let currentHeat = 0;
// 홈 카드는 60개씩 보여 주고 '더 보기'로 60개씩 더 (필터 숫자와 실제 목록 수가 어긋나 보이던 문제)
const PAGE = 60;
let showLimit = PAGE;
let lastFilterKey = '';
// ── 세계 지도: 사건이 '일어난' 나라를 색으로 (진할수록 사건이 많음). 누르면 그 나라 사건만 ──
// 나라 모양은 /world-map.json (Natural Earth 1:110m, 한 번 만들어 둔 파일). 작은 나라(싱가포르·홍콩 등)는 점
let currentPlace = '';
let worldMapP = null;
const loadMap = () => (worldMapP ||= getJson('/world-map.json').catch(() => null));
const placeName = (c) => { try { return new Intl.DisplayNames([LOCALE()], { type: 'region' }).of(c) || c; } catch { return c; } };
const mapStep = (n) => (n >= 8 ? 4 : n >= 4 ? 3 : n >= 2 ? 2 : n >= 1 ? 1 : 0);
function mapHtml(m, counts) {
  const tip = (c) => `<title>${esc(T.map_tip(placeName(c), counts[c] || 0))}</title>`;
  const cls = (c) => `m${mapStep(counts[c] || 0)}${c === currentPlace ? ' sel' : ''}`;
  const paths = Object.entries(m.paths).map(([c, d]) => `<path d="${d}" class="${cls(c)}"${counts[c] ? ` data-p="${c}"` : ''}>${tip(c)}</path>`).join('');
  const dots = Object.entries(m.dots).filter(([c]) => counts[c]).map(([c, [x, y]]) => `<circle cx="${x}" cy="${y}" r="4.5" class="${cls(c)} mdot" data-p="${c}">${tip(c)}</circle>`).join('');
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 10);
  return `<div class="map-box">
    <div class="map-head"><h3>${esc(T.map_title)}</h3><span class="muted">${esc(T.map_note)}</span></div>
    <svg class="wmap" viewBox="0 0 ${m.w} ${m.h}" role="img" aria-label="${esc(T.map_title)}">${paths}${dots}</svg>
    <div class="map-legend" aria-hidden="true"><span>${esc(T.map_legend)}</span>${['1', '2–3', '4–7', '8+'].map((t, i) => `<i class="m${i + 1}"></i>${t}`).join('')}</div>
    ${top.length ? `<div class="chips map-chips" role="group" aria-label="${esc(T.map_top)}"><span class="chips-label">${esc(T.map_top)}</span>
      ${currentPlace && !top.some(([c]) => c === currentPlace) ? `<button class="chip placef" data-p="${currentPlace}" aria-pressed="true">${esc(placeName(currentPlace))} <span class="c">${counts[currentPlace] || 0}</span></button>` : ''}
      ${top.map(([c, n]) => `<button class="chip placef" data-p="${c}" aria-pressed="${c === currentPlace}">${esc(placeName(c))} <span class="c">${n}</span></button>`).join('')}
      ${currentPlace ? `<button class="chip placef clear" data-p="">✕ ${esc(T.map_clear)}</button>` : ''}</div>` : ''}
  </div>`;
}
// 검색: 띄어 쓴 낱말이 모두 들어간 사건만 (제목·한 줄 요약·영어 원문 제목·나라·지역·주제에서 찾음)
let searchQ = new URLSearchParams(location.search).get('q') || '';
let homeCache = null; // 검색어를 칠 때마다 파일을 다시 받지 않도록 마지막 데이터를 기억
const norm = (s) => String(s || '').toLowerCase().normalize('NFKC');
function matchesSearch(e, words) {
  const hay = norm([e.title, e.one_line, e.orig_title, T.regions[e.region], T.cats?.[e.category], ...(e.countries || []).map((c) => c.name)].join(' '));
  return words.every((w) => hay.includes(w));
}
function setupSearch() {
  const q = $('#q');
  if (!q) return;
  q.placeholder = T.search_ph; // 언어를 바꾸면 다시 그리므로 매번 설정
  q.setAttribute('aria-label', T.search_label);
  if (q.dataset.ready) return;
  q.dataset.ready = '1';
  q.value = searchQ;
  let timer;
  q.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      searchQ = q.value.trim();
      const u = new URL(location.href);
      if (searchQ) u.searchParams.set('q', searchQ); else u.searchParams.delete('q');
      history.replaceState(null, '', u);
      renderHome(true);
    }, 120);
  });
  q.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && q.value) { q.value = ''; q.dispatchEvent(new Event('input')); } });
  // '/' 키로 바로 검색창으로
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== '/' || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const t = ev.target;
    if (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return;
    ev.preventDefault(); q.focus();
  });
}
const CAT_ORDER = ['politics', 'conflict', 'economy', 'tech', 'climate', 'health', 'society', 'culture', 'other'];
const ORDER = ['asia', 'europe', 'middle-east', 'americas', 'africa', 'oceania', 'global'];
async function renderHome(useCache = false) {
  setupSearch();
  if (!useCache || !homeCache) homeCache = await Promise.all([api.briefing(), api.events(), loadMap()]);
  const [briefing, all, worldMap] = homeCache;
  const inRegion = currentRegion ? all.events.filter((e) => e.region === currentRegion) : all.events;
  const catCounts = {};
  for (const e of inRegion) catCounts[e.category] = (catCounts[e.category] || 0) + 1;
  if (currentCat && !catCounts[currentCat]) currentCat = '';
  const words = norm(searchQ).split(/\s+/).filter(Boolean);
  document.body.classList.toggle('searching', words.length > 0); // 검색 중에는 요약·브리핑을 숨겨 결과가 바로 보이게
  const inCat = currentCat ? inRegion.filter((e) => e.category === currentCat) : inRegion;
  const heatCount = (lv) => inCat.filter((e) => heatLevel(e) === lv).length;
  const beforePlace = inCat.filter((e) => !currentHeat || heatLevel(e) === currentHeat).filter((e) => !words.length || matchesSearch(e, words));
  // 지도 숫자: 다른 필터는 다 적용하고 나라만 빼고 셈 → 지도에서 다른 나라를 눌러도 숫자가 그대로
  const placeCounts = {};
  for (const e of beforePlace) for (const c of e.places || []) placeCounts[c] = (placeCounts[c] || 0) + 1;
  if (currentPlace && !placeCounts[currentPlace]) currentPlace = '';
  const picked = currentPlace ? beforePlace.filter((e) => (e.places || []).includes(currentPlace)) : beforePlace;
  const data = { region_counts: all.region_counts, events: picked }; // 관심사 순서로 정렬한 뒤 60개로 자름 (아래)
  const s = window.__status;
  const today = new Date().toLocaleDateString(LOCALE(), { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' });

  // 따라가는 사건: 새 보도가 붙은 것부터. 홈 목록에서 사라진 지 오래된 건 정리 (2주)
  const fl = $('#following');
  if (fl) {
    const byId = new Map(all.events.map((e) => [String(e.id), e]));
    let pruned = false;
    for (const [id, v] of Object.entries(FOLLOW)) {
      if (!byId.has(id) && Date.now() - (v.t || 0) > 14 * 86400e3) { delete FOLLOW[id]; pruned = true; }
    }
    if (pruned) saveFollow();
    const list = Object.keys(FOLLOW).filter((id) => byId.has(id)).map((id) => {
      const e = byId.get(id);
      return { e, fresh: Math.max(0, e.article_count - (FOLLOW[id].n || 0)) };
    }).sort((x, y) => (y.fresh > 0) - (x.fresh > 0) || Date.parse(y.e.last_updated) - Date.parse(x.e.last_updated));
    fl.hidden = !list.length || words.length > 0;
    fl.innerHTML = list.length ? `<div class="fl-head"><h2>★ ${esc(T.fl_title)}</h2><span class="muted">${esc(T.fl_note)}</span></div>
      <ul class="fl-list">${list.map(({ e, fresh }) => `<li><a href="/event?id=${e.id}"><span class="t">${esc(e.title)}</span>
        <span class="${fresh ? 'fl-new' : 'fl-same'}">${esc(fresh ? T.fl_new(fresh) : T.fl_same)}</span><span class="muted fl-ago">${esc(ago(e.last_updated))}</span></a></li>`).join('')}</ul>` : '';
  }

  // 30초 요약: 브리핑 상위 3개를 한 줄씩
  const q = $('#quick');
  const top3 = (briefing?.items || []).slice(0, 3);
  q.hidden = !top3.length;
  q.innerHTML = top3.length ? `<div class="quick-head"><span class="eyebrow">⏱ ${esc(T.q_eyebrow)}</span><h2>${esc(T.q_title)}</h2></div>
    <ol class="quick-list">${top3.map((it) => `<li><a href="/event?id=${it.event_id}"><b>${esc(it.title)}</b>${it.one_line && it.one_line !== it.title ? `<span>${esc(it.one_line)}</span>` : ''}</a></li>`).join('')}</ol>` : '';

  const b = $('#briefing');
  if (briefing && briefing.items?.length) {
    b.innerHTML = `<div>
        <div class="eyebrow">${esc(today)} · ${esc(T.brief_eyebrow)}</div>
        <h1>${esc(briefing.headline)}</h1>
        <p class="intro">${esc(briefing.intro)}</p>
        ${briefing.mode === 'demo' ? `<p class="notice">${T.demo_notice}</p>` : ''}
      </div>
      <div>
        <ol class="brief-list">${briefing.items.map((it, i) => `<li><a href="${withLang(`/event?id=${it.event_id}`)}"><span class="n">${i + 1}</span><span><span class="t">${esc(it.title)}</span><span class="w">${esc(it.why)}</span></span></a></li>`).join('')}</ol>
        <p class="closing">${esc(briefing.closing)}</p>
      </div>`;
  } else {
    b.innerHTML = `<div><div class="eyebrow">${esc(today)}</div><h1>${esc(T.hero_title)}</h1><p class="intro">${esc(T.hero_intro)}</p></div><div></div>`;
  }

  const counts = data.region_counts;
  const total = Object.values(counts).reduce((a, n) => a + n, 0);
  $('#world').innerHTML = total ? `
    <div class="eyebrow">${esc(T.world_eyebrow(total))}</div>
    <div class="world-bar" aria-hidden="true">${ORDER.filter((r) => counts[r]).map((r) => `<span data-region="${r}" style="flex:${counts[r]}" title="${esc(T.regions[r])} ${counts[r]}"></span>`).join('')}</div>
    <div class="chips" role="group" aria-label="${esc(T.region_filter)}">
      <button class="chip" aria-pressed="${!currentRegion}" data-r="">${esc(T.all)} <span class="c">${total}</span></button>
      ${ORDER.filter((r) => counts[r]).map((r) => `<button class="chip" data-region="${r}" data-r="${r}" aria-pressed="${currentRegion === r}">${esc(T.regions[r])} <span class="c">${counts[r]}</span></button>`).join('')}
    </div>
    <div class="chips cat-chips" role="group" aria-label="${esc(T.cat_filter)}">
      <span class="chips-label">${esc(T.cat_label)}</span>
      <button class="chip cat" aria-pressed="${!currentCat}" data-c="">${esc(T.all)} <span class="c">${inRegion.length}</span></button>
      ${CAT_ORDER.filter((c) => catCounts[c]).map((c) => `<button class="chip cat" data-cat="${c}" data-c="${c}" aria-pressed="${currentCat === c}">${esc(T.cats[c])} <span class="c">${catCounts[c]}</span></button>`).join('')}
    </div>
    <div class="chips heat-chips" role="group" aria-label="${esc(T.heat_filter)}">
      <span class="chips-label">${esc(T.heat_label)}</span>
      <button class="chip heatf" aria-pressed="${!currentHeat}" data-h="0">${esc(T.all)} <span class="c">${inCat.length}</span></button>
      <button class="chip heatf" aria-pressed="${currentHeat === 3}" data-h="3">🔥🔥🔥 ${esc(T.heat[2])} <span class="c">${heatCount(3)}</span></button>
      <button class="chip heatf" aria-pressed="${currentHeat === 2}" data-h="2">🔥🔥 ${esc(T.heat[1])} <span class="c">${heatCount(2)}</span></button>
      <button class="chip heatf" aria-pressed="${currentHeat === 1}" data-h="1">🔥 ${esc(T.heat[0])} <span class="c">${heatCount(1)}</span></button>
    </div>
    ${worldMap ? mapHtml(worldMap, placeCounts) : ''}` : '';
  $('#world').querySelectorAll('.chip.heatf').forEach((c) => c.addEventListener('click', () => { currentHeat = Number(c.dataset.h); renderHome(); }));
  $('#world').querySelectorAll('.chip:not(.cat):not(.heatf):not(.placef)').forEach((c) => c.addEventListener('click', () => { currentRegion = c.dataset.r; renderHome(); }));
  $('#world').querySelectorAll('.chip.cat').forEach((c) => c.addEventListener('click', () => { currentCat = c.dataset.c; renderHome(); }));
  // 지도·나라 버튼: 같은 나라를 다시 누르면 해제
  $('#world').querySelector('.map-box')?.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-p]');
    if (!el) return;
    const p = el.dataset.p;
    currentPlace = !p || p === currentPlace ? '' : p;
    renderHome(true);
  });

  $('#events-title').textContent = words.length ? T.search_title(searchQ, picked.length)
    : (currentRegion ? T.events_region(T.regions[currentRegion]) : T.events_title) + (currentCat ? ` · ${T.cats[currentCat]}` : '') + (currentHeat ? ` · ${T.heat[currentHeat - 1]}` : '') + (currentPlace ? ` · ${placeName(currentPlace)}` : '');
  $('#sort-note').textContent = T.sort_note;
  // 관심 지역: 그 지역 사건을 앞으로 (전체 보기일 때만)
  const favs = FAV || [];
  const favBar = $('#fav-bar');
  const favCats = FAV_CATS;
  const favNames = [...favs.map((r) => T.regions[r]), ...favCats.map((c) => T.cats[c])];
  favBar.innerHTML = storageOk ? `${favNames.length ? `<span>⭐ ${esc(T.fav2_note(favNames.join(', ')))}</span>` : ''}
    <button class="link-btn" id="fav-edit">${esc(favNames.length ? T.fav2_change : T.fav2_set)}</button>` : '';
  $('#fav-edit')?.addEventListener('click', () => showOnboarding());
  // 관심 지역·주제에 둘 다 맞는 사건 → 하나만 맞는 사건 → 나머지 (이미 그 지역·주제로 거르고 있으면 그 기준은 빼고)
  const favScore = (e) => (!currentRegion && favs.includes(e.region) ? 1 : 0) + (!currentCat && favCats.includes(e.category) ? 1 : 0);
  if (favs.length || favCats.length) {
    data.events = data.events.map((e, i) => [e, i]).sort((x, y) => favScore(y[0]) - favScore(x[0]) || x[1] - y[1]).map(([e]) => e);
  }
  // 필터·검색이 바뀌면 다시 60개부터
  const filterKey = [currentRegion, currentCat, currentHeat, currentPlace, searchQ].join('|');
  if (filterKey !== lastFilterKey) { showLimit = PAGE; lastFilterKey = filterKey; }
  const totalPicked = data.events.length;
  data.events = data.events.slice(0, showLimit);
  const grid = $('#events');
  if (!data.events.length && words.length) {
    grid.innerHTML = `<div class="empty" style="grid-column:1/-1">${esc(T.search_none(searchQ))}</div>`;
    return;
  }
  if (!data.events.length) {
    grid.innerHTML = s?.running || !s?.last_refresh
      ? `<div class="empty" style="grid-column:1/-1"><div class="spinner"></div>${esc(T.empty_collecting)}</div>`
      : `<div class="empty" style="grid-column:1/-1">${esc(T.empty_none)}</div>`;
    return;
  }
  const rest = totalPicked - data.events.length;
  grid.innerHTML = data.events.map((e) => cardHtml(e, { fav: favScore(e) > 0 })).join('')
    + (rest > 0 ? `<button type="button" class="more-btn" id="more-btn">${esc(T.more_btn(Math.min(PAGE, rest), rest))}</button>` : '')
    + (words.length ? '' : `<a class="archive-link" href="/archive">${esc(T.ar_more)}</a>`);
  $('#more-btn')?.addEventListener('click', () => { showLimit += PAGE; renderHome(true); });
  // 처음 온 사람: 관심 지역 고르기
  // (?nolive 화면 캡처 모드에서는 &onboard가 있을 때만)
  const qs = new URLSearchParams(location.search);
  const autoOb = !qs.has('nolive') || qs.has('onboard');
  if (FAV === null && storageOk && autoOb && !document.querySelector('dialog.onboard')) showOnboarding();
}

function showOnboarding() {
  document.querySelector('dialog.onboard')?.remove();
  const picked = new Set(FAV || []);
  const pickedCats = new Set(FAV_CATS);
  const d = document.createElement('dialog');
  d.className = 'onboard';
  d.setAttribute('aria-labelledby', 'ob-title');
  const draw = () => {
    d.innerHTML = `<h2 id="ob-title">${esc(T.ob2_title)}</h2><p class="muted">${esc(T.ob2_body)}</p>
      <h3 class="ob-sec">${esc(T.ob2_regions)}</h3>
      <div class="ob-grid">${FAV_REGIONS.map((r) => `<button type="button" class="ob-chip" data-region="${r}" aria-pressed="${picked.has(r)}"><i></i>${esc(T.regions[r])}</button>`).join('')}</div>
      <h3 class="ob-sec">${esc(T.ob2_cats)}</h3>
      <div class="ob-grid cats">${FAV_CAT_KEYS.map((c) => `<button type="button" class="ob-chip" data-cat="${c}" aria-pressed="${pickedCats.has(c)}">${esc(T.cats[c])}</button>`).join('')}</div>
      <div class="ob-actions"><button type="button" class="btn" id="ob-skip">${esc(T.ob_skip)}</button>
      <button type="button" class="btn primary" id="ob-go" ${picked.size || pickedCats.size ? '' : 'disabled'}>${esc(T.ob2_start)}</button></div>`;
    d.querySelectorAll('.ob-chip').forEach((c) => c.addEventListener('click', () => {
      const [set, key, attr] = c.dataset.cat ? [pickedCats, c.dataset.cat, 'data-cat'] : [picked, c.dataset.region, 'data-region'];
      set.has(key) ? set.delete(key) : set.add(key);
      const scroll = d.scrollTop;
      draw();
      d.scrollTop = scroll;
      d.querySelector(`[${attr}="${key}"]`).focus();
    }));
    d.querySelector('#ob-skip').onclick = () => { if (FAV === null) saveFav([]); d.close(); };
    d.querySelector('#ob-go').onclick = () => {
      saveFav(FAV_REGIONS.filter((r) => picked.has(r)));
      saveFavCats(FAV_CAT_KEYS.filter((c) => pickedCats.has(c)));
      d.close();
    };
  };
  draw();
  d.addEventListener('cancel', () => { if (FAV === null) saveFav([]); });
  d.addEventListener('close', () => { d.remove(); if (page === 'home') renderHome(); });
  document.body.append(d);
  d.showModal();
}

// ── 사건 상세 ──
const TAB_KEYS = ['story', 'facts', 'views', 'hypo', 'timeline'];
let currentTab = null;
async function renderEvent() {
  // 가설 탭의 사이트 전체 적중률(status.json)을 그리려면 상태가 먼저 있어야 함
  if (!window.__status) { try { window.__status = await api.status(); } catch { /* 없으면 적중률만 빼고 그림 */ } }
  const params = new URLSearchParams(location.search);
  const id = Number(params.get('id'));
  currentTab ??= TAB_KEYS.includes(params.get('tab')) ? params.get('tab') : 'story';
  const main = $('#event');
  let e;
  try { if (!Number.isInteger(id) || id <= 0) throw new Error(); e = await api.event(id); } catch {
    const d = params.get('d');
    if (d && /^\d{4}-\d{2}-\d{2}$/.test(d) && await renderKeptEvent(id, d)) return;
    main.innerHTML = `<div class="empty">${esc(T.not_found)} <a href="/">${esc(T.home)}</a></div>`;
    return;
  }
  document.title = `${e.title} — WorldLens`;
  const a = e.analysis || {};
  const outlets = new Set(e.articles.map((x) => x.outlet)).size;

  main.innerHTML = `
    <div class="event-head">
      <a class="back" href="/">${esc(T.back)}</a><br>
      <span class="region-tag" data-region="${esc(e.region)}">${esc(T.regions[e.region] || e.region)}</span>${e.category && T.cats[e.category] ? ` <span class="cat-tag">${esc(T.cats[e.category])}</span>` : ''}
      <h1>${esc(e.title)}</h1>
      <div class="stats">${heat(e)}<span><b>${e.country_count}</b>${esc(T.st_countries)}</span><span><b>${outlets}</b>${esc(T.st_outlets)}</span><span><b>${e.article_count}</b>${esc(T.st_articles)}</span>${e.read_min ? `<span title="${esc(T.read_title)}">⏱ ${esc(T.read_min(e.read_min))}</span>` : ''}<span>${esc(T.first_seen(fmtDay(e.first_seen)))}</span></div>
      ${e.importance_reason ? `<p class="imp-reason"><b>${esc(T.imp_ai(e.importance_score))}</b> ${esc(e.importance_reason)}</p>` : ''}
      <div class="countries">${pills(e.countries, 20)}</div>
      <div class="ev-actions">
        <button type="button" class="btn ev-btn" id="ev-follow" aria-pressed="${isFollowing(e.id)}" title="${esc(T.follow_title)}"><span aria-hidden="true">${isFollowing(e.id) ? '★' : '☆'}</span> ${esc(isFollowing(e.id) ? T.following : T.follow)}</button>
        <button type="button" class="btn ev-btn" id="ev-share" title="${esc(T.share_title)}"><svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg> ${esc(T.share)}</button>
      </div>
    </div>
    ${glanceHtml(e, a)}
    ${relatedHtml(e.related)}
    ${chartHtml(e.articles)}
    ${e.analysis_lang && e.analysis_lang !== LANG ? `<p class="notice" style="max-width:820px">${esc(T.analysis_pending_lang)}</p>` : ''}
    ${e.analysis_mode === 'demo' ? `<p class="notice" style="max-width:820px">${T.demo_analysis}</p>` : ''}
    ${e.analysis_mode === 'sample' ? `<p class="notice sample" style="max-width:820px">${T.sample_analysis}</p>` : ''}
    <div class="tabs" role="tablist">${TAB_KEYS.map((k) => `<button role="tab" data-tab="${k}" aria-selected="${k === currentTab}">${esc(T.tabs[k])}</button>`).join('')}</div>
    <div class="panel" data-panel="story">${storyHtml(a.story)}</div>
    <div class="panel" data-panel="facts">${factsHtml(a.facts)}</div>
    <div class="panel" data-panel="views">${viewsHtml(a)}</div>
    <div class="panel" data-panel="hypo">${checksHtml(e.hypothesis_checks)}${hypoHtml(a)}</div>
    <div class="panel" data-panel="timeline">${timelineHtml(e.articles)}</div>`;

  // 따라가는 사건이면: 이번에 본 기사 수를 기억 → 홈의 '새 보도 N건'이 사라짐
  if (isFollowing(e.id) && FOLLOW[e.id].n !== e.article_count) { FOLLOW[e.id].n = e.article_count; saveFollow(); }
  $('#ev-follow').addEventListener('click', (ev) => {
    const on = !isFollowing(e.id);
    if (on) FOLLOW[e.id] = { n: e.article_count, t: Date.now() }; else delete FOLLOW[e.id];
    saveFollow();
    ev.currentTarget.setAttribute('aria-pressed', on);
    ev.currentTarget.innerHTML = `<span aria-hidden="true">${on ? '★' : '☆'}</span> ${esc(on ? T.following : T.follow)}`;
    toast(on ? T.follow_on : T.follow_off);
  });
  // 공유: 휴대폰은 기본 공유 창(카카오톡 등), 컴퓨터는 링크 복사
  // 공유 주소(/s/언어/번호)는 미리보기 카드(제목·요약·그림)가 붙는 페이지 → 열면 사건 화면으로 넘어감
  $('#ev-share').addEventListener('click', async () => {
    const url = `${location.origin}/s/${LANG}/${e.id}`;
    const text = a.one_line && a.one_line !== e.title ? a.one_line : '';
    if (navigator.share) {
      try { await navigator.share({ title: e.title, text, url }); return; } catch (err) { if (err?.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(url); toast(T.share_copied); } catch { prompt(T.share_title, url); }
  });

  const select = (key) => {
    currentTab = key;
    main.querySelectorAll('[role="tab"]').forEach((x) => x.setAttribute('aria-selected', x.dataset.tab === key));
    main.querySelectorAll('.panel').forEach((p) => { p.hidden = p.dataset.panel !== key; });
  };
  main.querySelectorAll('[role="tab"]').forEach((t) => t.addEventListener('click', () => {
    select(t.dataset.tab);
    const u = new URL(location.href);
    u.searchParams.set('tab', t.dataset.tab);
    history.replaceState(null, '', u);
  }));
  select(currentTab);
}

// 한눈에 보기 (무엇이·어디서·왜 중요한가) + 나한테 무슨 상관?
function glanceHtml(e, a) {
  if (!a.one_line) return '';
  const demo = e.analysis_mode === 'demo';
  const where = T.g_where_val(a.where || T.regions[e.region] || e.region, e.country_count);
  // 첫 문장만 (데모: 사건 유형이 왜 큰일인지. 몇 개국이 보도했는지는 '어디서'에 이미 있음)
  const why = firstSentence(a.story?.why_it_matters || '');
  return `<div class="glance-row">
    <section class="glance" aria-labelledby="g-title"><h2 class="eyebrow" id="g-title">${esc(T.glance_title)}</h2>
      <dl><div><dt>${esc(T.g_what)}</dt><dd>${esc(a.one_line)}</dd></div>
      <div><dt>${esc(T.g_where)}</dt><dd>${esc(where)}</dd></div>
      ${why ? `<div><dt>${esc(T.g_why)}</dt><dd>${esc(why)}</dd></div>` : ''}</dl></section>
    ${a.impact ? `<section class="impact" aria-labelledby="i-title"><h2 id="i-title"><span aria-hidden="true">💡</span> ${esc(T.impact_title)}</h2><p>${esc(a.impact)}</p>
      ${a.impact_tip ? `<p class="impact-tip"><span aria-hidden="true">👉</span> ${esc(a.impact_tip)}</p>` : ''}
      ${demo ? `<p class="guess">${esc(T.demo_guess)}</p>` : ''}</section>` : ''}
  </div>`;
}

// 보도량 변화: 기간에 따라 2시간·6시간·하루 단위 막대
function chartHtml(articles) {
  if (articles.length < 3) return '';
  const ts = articles.map((x) => Date.parse(x.published_at)).sort((x, y) => x - y);
  const H = 3600e3, span = ts.at(-1) - ts[0];
  const step = span <= 24 * H ? 2 * H : span <= 72 * H ? 6 * H : 24 * H;
  const off = new Date().getTimezoneOffset() * 60e3; // 현지 시각 기준으로 칸 나누기
  const start = Math.floor((ts[0] - off) / step) * step + off;
  const n = Math.min(48, Math.floor((ts.at(-1) - start) / step) + 1);
  const counts = new Array(n).fill(0);
  for (const t of ts) counts[Math.min(n - 1, Math.floor((t - start) / step))]++;
  const max = Math.max(...counts);
  const label = (i) => {
    const d = new Date(start + i * step);
    const day = d.toLocaleDateString(LOCALE(), { month: 'numeric', day: 'numeric' });
    return step >= 24 * H ? day : `${day} ${fmtTime(d.toISOString())}`;
  };
  const peak = counts.indexOf(max);
  return `<section class="chart-box" aria-labelledby="c-title">
    <div class="chart-head"><h2 class="eyebrow" id="c-title">${esc(T.chart_title)}</h2><span class="muted">${esc(T.chart_peak(label(peak)))}</span></div>
    <div class="chart" role="img" aria-label="${esc(`${T.chart_title}. ${T.chart_peak(label(peak))}`)}">${counts.map((c, i) => `<span class="${c ? '' : 'zero'} ${i === peak ? 'peak' : ''}" style="height:${c ? Math.max(8, (c / max) * 100) : 3}%" title="${esc(T.chart_bar(label(i), c))}"></span>`).join('')}</div>
    <div class="chart-axis"><span>${esc(label(0))}</span><span>${esc(label(n - 1))}</span></div>
  </section>`;
}

// 나라별 관점: 비판적 / 중립 / 우호적 세 칸으로 나눠 보여 줌
// 어느 칸인지는 무료 맛보기, 매체별 설명은 유료. 데모 모드는 '추정'이라고 분명히 표시
const STANCES = ['비판적', '중립', '우호적'];
const stanceOf = (p) => (STANCES.includes(p.stance) ? p.stance : '중립');
function stanceHead(a) {
  return `<h3 class="stance-title">${esc(T.spec_title)}</h3>
    ${a.stance_target ? `<p class="spec-target"><b>${esc(T.spec_about)}</b> ${esc(a.stance_target)}</p>` : ''}
    ${a.stance_guess ? `<p class="notice stance-guess">${esc(T.spec_guess)}</p>` : ''}`;
}
function stanceGroups(list, item) {
  return `<div class="stance-groups">${STANCES.map((s) => {
    const g = list.filter((p) => stanceOf(p) === s);
    return `<section class="stance-group" data-stance="${s}"><h4><i aria-hidden="true"></i>${esc(T.stance[s])} <span class="c">${g.length}</span></h4>
      ${g.length ? item(g) : `<p class="muted none">—</p>`}</section>`;
  }).join('')}</div>`;
}
const notYet = () => `<p class="muted">${esc(T.not_yet)}</p>`;
function storyHtml(s) {
  if (!s) return notYet();
  const parts = [s.background, s.what_happened, s.why_it_matters, s.what_to_watch];
  // 빈 칸(아직 번역 전이라 비워 둔 '무슨 일이' 등)은 제목째 숨김
  // 문단은 줄바꿈으로 나뉘어 옴 (데모: '무슨 일이'는 매체별 문장 2~3개)
  const paras = (t) => String(t).split('\n').filter((x) => x.trim()).map((x) => `<p>${esc(x)}</p>`).join('');
  return `<div class="story">${parts.map((t, i) => (t ? `<section><h3>${esc(T.story[i])}</h3>${paras(t)}</section>` : '')).join('')}</div>`;
}
function factsHtml(facts) {
  if (!facts?.length) return notYet();
  return `<ul class="facts">${facts.map((f) => `<li>${esc(f.text)}<div class="src">${(f.sources || []).map((s) => `<span class="pill">${esc(s)}</span>`).join('')}</div></li>`).join('')}</ul>`;
}
function viewsHtml(a) {
  if (!a.perspectives?.length) return notYet();
  const card = (p) => `<article>
      <header><span class="pill">${esc(p.country)}</span><b>${esc(p.outlet)}</b>${p.state_media ? `<span class="pill state" title="${esc(T.state_tip)}">${esc(T.state)}</span>` : ''}</header>
      <p>${esc(p.view)}</p><p class="emph">${esc(T.emphasis)} · ${esc(p.emphasis)}</p></article>`;
  return `${a.differences ? `<div class="callout"><h3>${esc(T.diff_title)}</h3><p>${esc(a.differences)}</p></div>` : ''}
    <section class="stance-wrap">${stanceHead(a)}${stanceGroups(a.perspectives, (g) => `<div class="persp">${g.map(card).join('')}</div>`)}</section>`;
}
// 가설: 숨은 이유 추리 — 맨 위 추리 결론, 가설마다 이름·그럴듯함·추리·단서·허점
// 데모 분석(규칙)으로는 만들 수 없어서 AI 분석이 끝난 사건에만 나옴
// 이어진 사건: AI가 원인·결과·보복·후속 조치처럼 실제로 이어졌다고 본 사건 (거꾸로 이어진 것도)
function relatedHtml(list) {
  if (!list?.length) return '';
  return `<section class="related"><h2>🔗 ${esc(T.rel_title)}</h2><ul>${list.map((r) => `<li><a href="/event?id=${r.id}">
      <span class="rel-t">${'🔥'.repeat(r.importance || 1)} ${esc(r.title)}</span>
      <span class="rel-why">${esc(r.relation || T.rel_back)}</span><span class="muted rel-ago">${esc(ago(r.last_updated))}</span></a></li>`).join('')}</ul></section>`;
}

// 가설 적중 기록: 처음 세운 추리가 그 뒤 보도로 맞았는지 (사이트 전체 적중률도 함께)
function checksHtml(c) {
  const st = window.__status?.hyp_stats;
  const total = st ? st.hit + st.miss : 0;
  const rate = total >= 5 ? `<p class="hit-rate">🎯 ${esc(T.hit_rate(Math.round((st.hit / total) * 100), total))}</p>` : '';
  if (!c) return rate;
  const items = c.decided.map((d) => `<li class="chk ${d.verdict === '적중' ? 'hit' : 'miss'}"><b>${d.verdict === '적중' ? '✅' : '❌'} ${esc(T.verdict[d.verdict])}</b>
      <span class="chk-t">${esc(d.title)}</span>${d.note ? `<span class="chk-n">${esc(d.note)}</span>` : ''}</li>`).join('');
  return `${rate}<section class="checks"><h3>${esc(T.chk_title)}</h3>
    ${items ? `<ul>${items}</ul>` : ''}${c.pending ? `<p class="muted">${esc(T.chk_pending(c.pending, fmtDay(c.since)))}</p>` : ''}</section>`;
}

function hypoHtml(a) {
  const hs = (a.hypotheses || []).filter((h) => h.title && h.theory);
  if (!hs.length) return `<p class="hypo-note">${esc(T.hy_need_ai)}</p>`;
  const lv = { 낮음: 1, 중간: 2, 높음: 3 };
  const meter = (c) => `<span class="conf">${esc(T.hy_plaus)} ${esc(T.conf[c] || c)} ${[1, 2, 3].map((i) => `<i class="${i <= (lv[c] || 1) ? 'on' : ''}"></i>`).join('')}</span>`;
  return `<p class="hypo-note">${esc(T.hypo_note)}</p>
    ${a.hypothesis_summary ? `<div class="callout"><h3>${esc(T.hy_summary)}</h3><p>${esc(a.hypothesis_summary)}</p></div>` : ''}
    <div class="hypos">${hs.map((h, n) => `<article class="hypo">
      <header><span class="kind">${esc(T.hy_label(n + 1))}</span>${meter(h.plausibility)}</header>
      <h3 class="hy-title">${esc(h.title)}</h3>
      <p>${esc(h.theory)}</p>
      ${h.clues?.length ? `<div class="hy-clues"><b>${esc(T.hy_clues)}</b><ul>${h.clues.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></div>` : ''}
      ${h.counter ? `<p class="hy-counter"><b>${esc(T.hy_counter)}</b> ${esc(h.counter)}</p>` : ''}</article>`).join('')}</div>`;
}
function timelineHtml(articles) {
  let lastDay = '';
  const items = [...articles].reverse().map((x) => {
    const day = fmtDay(x.published_at);
    const head = day !== lastDay ? `<li class="day">${esc(day)}</li>` : '';
    lastDay = day;
    return `${head}<li class="tl-item"><time datetime="${esc(x.published_at)}">${fmtTime(x.published_at)}</time><div>
      <div class="who"><span class="pill">${esc(x.country)}</span>${esc(x.outlet)}${x.state_media ? `<span class="pill state" title="${esc(T.state_tip)}">${esc(T.state)}</span>` : ''}</div>
      ${!x.translated && LANG !== 'en' ? `<span class="pill pending">${esc(T.translating)}</span> ` : ''}<a class="t" href="${esc(safeUrl(x.url))}" target="_blank" rel="noopener noreferrer" ${x.translated ? `title="${esc(T.orig_title)}: ${esc(x.original_title)}"` : ''}>${esc(x.title)} ↗</a>
      ${x.summary ? `<p>${esc(x.summary.length > 260 ? `${x.summary.slice(0, 259)}…` : x.summary)}</p>` : ''}</div></li>`;
  }).join('');
  return `<p class="muted" style="margin-top:0">${esc(LANG === 'en' ? T.tl_note_en : T.tl_note)}</p><ul class="timeline">${items}</ul>`;
}

// ── 소개 ──
function renderAbout() {
  $('#about').innerHTML = window.WL_ABOUT[LANG] || window.WL_ABOUT.ko;
}

// ── 약관·개인정보·환불 ──
const POLICY_DOCS = ['terms', 'privacy'];
function renderPolicy() {
  const doc = POLICY_DOCS.includes(document.body.dataset.doc) ? document.body.dataset.doc : 'terms';
  const P = window.WL_POLICY[LANG] || window.WL_POLICY.ko;
  const d = P[doc];
  document.title = `${d.title} — WorldLens`;
  const email = window.__status?.site?.contact_email;
  const contact = email ? `${esc(T.f_contact)}: <a href="mailto:${esc(email)}">${esc(email)}</a>` : `${esc(T.f_contact)}: ${esc(T.contact_pending)}`;
  const fill = (s) => esc(s).replaceAll('{contact}', contact);
  $('#policy').innerHTML = `<article class="policy">
    <nav class="policy-tabs">${POLICY_DOCS.map((k) => `<a href="/${k}" ${k === doc ? 'aria-current="page"' : ''}>${esc(P[k].title)}</a>`).join('')}</nav>
    <h1>${esc(d.title)}</h1>
    <p class="notice">${esc(P.draft)}</p>
    <ol class="policy-list">${d.sections.map(([h, p]) => `<li><h2>${esc(h)}</h2><p>${fill(p)}</p></li>`).join('')}</ol>
  </article>`;
}

// ── 알림 ──
function toast(msg) {
  let el = $('#toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; el.setAttribute('role', 'status'); document.body.append(el); }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), 4000);
}

// ── 시작 ──
// ── 과거 뉴스 (달력) ──
let arDate = new URLSearchParams(location.search).get('date') || '';
let arMonth = ''; // 'YYYY-MM' 달력에 보이는 달
let arCat = '';
// 'YYYY-MM-DD'(한국 날짜)를 화면 언어로: 11월 9일 (일)
const fmtDate = (d) => new Date(`${d}T12:00:00+09:00`).toLocaleDateString(LOCALE(), { month: 'long', day: 'numeric', weekday: 'short', timeZone: 'Asia/Seoul' });
const addMonth = (ym, n) => { const [y, m] = ym.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1 + n, 1)); return t.toISOString().slice(0, 7); };

function calendarHtml(idx) {
  const [y, m] = arMonth.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = first.getUTCDay(); // 일요일 시작
  const wk = Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(2026, 10, 1 + i)).toLocaleDateString(LOCALE(), { weekday: 'narrow', timeZone: 'UTC' })); // 2026-11-01은 일요일
  const minMonth = idx.first.slice(0, 7), maxMonth = idx.today.slice(0, 7);
  let cells = '';
  for (let i = 0; i < lead; i++) cells += '<span class="cd blank"></span>';
  for (let d = 1; d <= daysIn; d++) {
    const date = `${arMonth}-${String(d).padStart(2, '0')}`;
    const n = idx.counts[date] || 0;
    const cls = ['cd', date === idx.today ? 'today' : '', n >= 40 ? 'lv3' : n >= 15 ? 'lv2' : n ? 'lv1' : ''].join(' ');
    cells += n
      ? `<button type="button" class="${cls}" data-d="${date}" aria-pressed="${date === arDate}" aria-label="${esc(fmtDate(date))} · ${esc(T.ar_count(n))}"><b>${d}</b><i>${n}</i></button>`
      : `<span class="${cls} off"><b>${d}</b></span>`;
  }
  return `<div class="cal-head">
      <button type="button" class="cal-nav" data-m="-1" aria-label="${esc(T.ar_prev)}" ${arMonth <= minMonth ? 'disabled' : ''}>‹</button>
      <h2>${esc(T.ar_month(y, m))}</h2>
      <button type="button" class="cal-nav" data-m="1" aria-label="${esc(T.ar_next)}" ${arMonth >= maxMonth ? 'disabled' : ''}>›</button>
    </div>
    <div class="cal-grid" role="group">${wk.map((w) => `<span class="wd">${esc(w)}</span>`).join('')}${cells}</div>`;
}

async function renderArchive() {
  $('#ar-heading').textContent = T.ar_heading;
  $('#ar-intro').textContent = T.ar_intro;
  $('#ar-note').textContent = T.ar_note;
  const grid = $('#ar-events');
  let idx;
  try { idx = await getJson(`/data/${LANG}/days.json`); } catch {
    grid.innerHTML = `<div class="empty" style="grid-column:1/-1">${esc(T.ar_empty)}</div>`;
    return;
  }
  idx.counts ||= {};
  const dates = Object.keys(idx.counts).sort();
  if (!idx.counts[arDate]) arDate = dates.at(-1) || idx.today;
  if (!arMonth) arMonth = arDate.slice(0, 7);

  const cal = $('#cal');
  cal.setAttribute('aria-label', T.ar_days_label);
  cal.innerHTML = calendarHtml(idx);
  cal.querySelectorAll('.cal-nav').forEach((b) => b.addEventListener('click', () => { arMonth = addMonth(arMonth, Number(b.dataset.m)); renderArchive(); }));
  cal.querySelectorAll('button.cd').forEach((b) => b.addEventListener('click', () => {
    arDate = b.dataset.d; arCat = '';
    const u = new URL(location.href); u.searchParams.set('date', arDate); history.replaceState(null, '', u);
    renderArchive();
    $('#ar-title').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));

  $('#ar-title').textContent = T.ar_title(fmtDate(arDate));
  let day;
  try { day = await getJson(`/data/${LANG}/day/${arDate}.json`); } catch { day = { events: [] }; }
  const slim = $('#ar-slim');
  slim.hidden = day.full !== false;
  slim.textContent = T.ar_slim_note;
  const list = day.events || [];
  const catCounts = {};
  for (const e of list) catCounts[e.category] = (catCounts[e.category] || 0) + 1;
  if (arCat && !catCounts[arCat]) arCat = '';
  const cats = $('#ar-cats');
  cats.innerHTML = list.length ? `<span class="chips-label">${esc(T.cat_label)}</span>
    <button class="chip cat" aria-pressed="${!arCat}" data-c="">${esc(T.all)} <span class="c">${list.length}</span></button>
    ${CAT_ORDER.filter((c) => catCounts[c]).map((c) => `<button class="chip cat" data-c="${c}" aria-pressed="${arCat === c}">${esc(T.cats[c])} <span class="c">${catCounts[c]}</span></button>`).join('')}` : '';
  cats.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => { arCat = c.dataset.c; renderArchive(); }));
  const shown = arCat ? list.filter((e) => e.category === arCat) : list;
  grid.innerHTML = shown.length ? shown.map((e) => cardHtml(e, { dayMeta: true, date: arDate })).join('')
    : `<div class="empty" style="grid-column:1/-1">${esc(T.ar_empty)}</div>`;
}

// 보관된 사건 (상세 파일이 없는 오래된 사건): 날짜별 목록에 함께 담긴 한 줄 요약·원문 링크로 보여 줌
async function renderKeptEvent(id, date) {
  const main = $('#event');
  let e;
  try { e = (await getJson(`/data/${LANG}/day/${date}.json`)).events.find((x) => x.id === id); } catch {}
  if (!e) return false;
  document.title = `${e.title} — WorldLens`;
  main.innerHTML = `
    <div class="event-head">
      <a class="back" href="/archive?date=${esc(date)}">${esc(T.ar_back)}</a><br>
      <span class="region-tag" data-region="${esc(e.region)}">${esc(T.regions[e.region] || e.region)}</span>${e.category && T.cats[e.category] ? ` <span class="cat-tag">${esc(T.cats[e.category])}</span>` : ''} <span class="cat-tag">${esc(T.ar_kept)}</span>
      <h1>${esc(e.title)}</h1>
      <div class="stats">${heat(e)}<span><b>${e.country_count}</b>${esc(T.st_countries)}</span><span><b>${e.outlet_count}</b>${esc(T.st_outlets)}</span><span><b>${e.article_count}</b>${esc(T.st_articles)}</span><span>${esc(T.first_seen(fmtDay(e.first_seen)))}</span></div>
      <div class="countries">${pills(e.countries, 20)}</div>
    </div>
    ${e.one_line ? `<section class="glance kept"><h2 class="eyebrow">${esc(T.glance_title)}</h2><p>${esc(e.one_line)}</p></section>` : ''}
    <p class="notice" style="max-width:820px">${esc(T.ar_kept_note)}</p>
    <section class="kept-sources"><h2>${esc(T.ar_sources)}</h2>
      <ul class="timeline">${(e.articles || []).map((x) => `<li class="tl-item"><time datetime="${esc(x.published_at)}">${esc(fmtDay(x.published_at))}</time><div>
        <div class="who"><span class="pill">${esc(x.country)}</span>${esc(x.outlet)}</div>
        <a class="t" href="${esc(safeUrl(x.url))}" target="_blank" rel="noopener noreferrer">${esc(x.title)} ↗</a></div></li>`).join('')}</ul>
    </section>`;
  return true;
}

function renderPage() {
  if (page === 'home') return renderHome();
  if (page === 'event') return renderEvent();
  if (page === 'archive') return renderArchive();
  if (page === 'about') return renderAbout();
  if (page === 'policy') return renderPolicy();
}
const STATIC_PAGES = ['about', 'policy'];

// ── 앱처럼 설치 (홈 화면에 추가) ──
// 서비스 워커: 인터넷이 끊겨도 마지막으로 본 화면을 보여 줌 (항상 새 것을 먼저 받음)
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
// 설치할 수 있는 브라우저(안드로이드 크롬·엣지 등)에서만 아래쪽에 '앱으로 설치' 버튼
let installPrompt = null;
addEventListener('beforeinstallprompt', (ev) => {
  ev.preventDefault();
  installPrompt = ev;
  if (page !== 'home' || $('#install-app')) return; // 기사를 읽는 화면은 가리지 않게 홈에서만
  const b = document.createElement('button');
  b.id = 'install-app';
  b.className = 'btn install-btn';
  b.innerHTML = `<span aria-hidden="true">📲</span> ${esc(T.install)}`;
  b.addEventListener('click', async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice.catch(() => ({}));
    installPrompt = null;
    b.remove();
    if (outcome === 'accepted') toast(T.install_done);
  });
  document.body.append(b);
});
addEventListener('appinstalled', () => { $('#install-app')?.remove(); });

(async () => {
  await watchStatus(); // 1분마다 새 데이터가 있는지 확인 → 있으면 화면을 다시 그림
  applyChrome();
  renderPage();
  // 다른 탭에 있다 돌아오거나 컴퓨터가 절전에서 깨어나면: 그동안 놓친 소식을 바로 다시 불러옴
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (hiddenAt && Date.now() - hiddenAt > 60000) {
      watchStatus();
      if (!STATIC_PAGES.includes(page) && !document.querySelector('dialog.onboard')) renderPage();
    }
  });
})();
