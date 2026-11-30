// 화면에 보낼 데이터 모양 만들기 — 정적 파일 만들기(build.js)에서 사용
import { db, listEvents, getEvent, articlesForEvent, getAnalysis, getBriefing, getMeta, counts, hypothesisLogFor, hypothesisStats } from './db.js';
import { modeInfo, todayKey, localTitle } from './analyzer/index.js';
import { SOURCES, SOURCE_BY_ID, LANGS, BASE_LANG, countryName, outletName } from './sources.js';
import { guessCategory } from './category.js';
import { placeCodes } from './places.js';
import { cleanSummary } from './textclean.js';
import { guessImpact } from './analyzer/impact.js';
import { MANUAL_HYPOTHESES } from './manual-hypotheses.js';
import { MANUAL_HYPOTHESES_KO } from './manual-hypotheses-ko.js';

// ── 중요도 ──
// 보도한 나라 수는 화제성일 뿐이라, 영어권 매체가 함께 받는 연예·개인 사건이 쉽게 15개국을 넘었음
// → 나라 수 × 사건 유형 가중치. 전쟁·안보·경제·재난은 높게, 개인 재판·연예·스포츠는 낮게
const KIND_WEIGHT = {
  war: 1.2, mideast: 1.2, ukraine: 1.2, nkorea: 1.2,
  cyber: 1.1, spy: 1.0, disaster: 1.1, health: 1.1, rates: 1.1, trade: 1.1, energy: 1.1, markets: 1.0, chips: 1.0,
  us: 0.9, elections: 0.9, climate: 0.9, korea: 0.9, ai: 0.9, migration: 0.9,
  company: 0.8, policy: 0.8, transport: 0.8, accident: 0.8, space: 0.8,
  violence: 0.7, none: 0.7, religion: 0.6, arts: 0.5, sports: 0.5, court: 0.4,
};
const importanceCache = new Map();
export function importanceOf(e) {
  // AI 분석이 매긴 중요도(1~10)가 있으면 그걸 씀. 없으면 '보도한 나라 수 × 사건 종류 가중치' 규칙으로
  const base = getAnalysis(e.id, BASE_LANG);
  const key = `${e.id}:${e.article_count}:${e.country_count}:${base?.created_at || ''}`;
  if (!importanceCache.has(key)) {
    let ai = null;
    if (base?.mode === 'ai') { const n = parse(base.json, {}).importance; if (Number.isInteger(n) && n >= 1 && n <= 10) ai = n; }
    if (ai) {
      // 홈 정렬에 쓰는 점수: 규칙 점수와 섞여도 순서가 맞게 같은 눈금으로 (8점 ↔ 규칙 15점, 5점 ↔ 규칙 7점)
      const score = ai < 5 ? ai * 1.4 : ai < 8 ? 7 + (ai - 5) * (8 / 3) : 15 + (ai - 8) * 5;
      importanceCache.set(key, { kind: 'ai', score, level: ai >= 8 ? 3 : ai >= 5 ? 2 : 1, ai });
    } else {
      const arts = articlesForEvent(e.id);
      const kind = guessImpact(arts, 'ko', guessCategory(arts)).kind;
      const score = e.country_count * (KIND_WEIGHT[kind] ?? 0.7);
      importanceCache.set(key, { kind, score, level: score >= 15 ? 3 : score >= 7 ? 2 : 1 });
    }
  }
  return importanceCache.get(key);
}

const parse = (s, fallback) => { try { return s ? JSON.parse(s) : fallback; } catch { return fallback; } };
export const sinceHours = (h) => new Date(Date.now() - h * 3600 * 1000).toISOString();

// 사이트 아래쪽·약관에 보일 운영자 정보 (환경 변수에서 설정. 비어 있으면 표시하지 않음)
export const SITE_INFO = {
  contact_email: process.env.WORLDLENS_CONTACT_EMAIL || null,
  business_name: process.env.WORLDLENS_BUSINESS_NAME || null,
  owner: process.env.WORLDLENS_BUSINESS_OWNER || null,
  reg_no: process.env.WORLDLENS_BUSINESS_REG_NO || null,
  mail_order_no: process.env.WORLDLENS_MAIL_ORDER_NO || null,
  address: process.env.WORLDLENS_BUSINESS_ADDRESS || null,
};

// 해당 언어 분석 → 없으면 기준 언어 분석 (번역 대기 중)
function analysisFor(eventId, lang) {
  const row = getAnalysis(eventId, lang) || getAnalysis(eventId, BASE_LANG);
  return row ? { data: parse(row.json, null), lang: row.lang, mode: row.mode } : null;
}

// 읽는 시간(분): 한·중·일은 1분에 약 500자, 영어·프랑스어는 약 1,000자(200단어)
function readMinutes(data, lang) {
  if (!data) return null;
  const s = data.story || {};
  const text = [data.one_line, s.background, s.what_happened, s.why_it_matters, s.what_to_watch, data.impact, ...(data.facts || []).map((x) => x.text)].join(' ');
  const perMin = ['ko', 'ja', 'zh'].includes(lang) ? 500 : 1000;
  return Math.max(1, Math.round(text.length / perMin));
}

export function eventCard(e, lang) {
  const a = analysisFor(e.id, lang);
  const arts = articlesForEvent(e.id);
  const countries = [...new Set(arts.map((x) => x.country))];
  return {
    id: e.id,
    title: localTitle(e, lang),
    orig_title: lang === 'en' ? undefined : e.title, // 검색용 (영어 원문 제목)
    one_line: a?.lang === lang ? a.data?.one_line || null : null,
    region: e.region,
    category: guessCategory(arts),
    importance: importanceOf(e).level, // 1 주목 · 2 중요 · 3 매우 중요
    importance_score: importanceOf(e).ai ?? null, // AI가 매긴 1~10 (없으면 null = 규칙으로 계산)
    importance_reason: (importanceOf(e).ai && a?.data?.importance_reason) || null,
    article_count: e.article_count,
    outlet_count: e.outlet_count,
    country_count: e.country_count,
    countries: countries.map((code) => ({ code, name: countryName(code, lang) })),
    places: placeCodes(parse(getAnalysis(e.id, BASE_LANG)?.json, null), e.title), // 사건이 일어난 나라 (세계 지도용, 보도한 나라와 다름)
    first_seen: e.first_seen,
    last_updated: e.last_updated,
    analysis_mode: a?.mode ?? null,
    read_min: readMinutes(a?.data, lang),
  };
}

// 분석 안의 매체 id를 화면에 보일 이름으로 바꿔 줌
// 문장 속 괄호의 매체 id → 매체 이름: '(cgtn)' → '(CGTN 중국국제TV)'. 괄호 안이 전부 매체 id일 때만 바꿈
function idsToNamesFor(lang) {
  return (t) => (typeof t !== 'string' ? t : t.replace(/\(([a-z0-9_]+(?:\s*,\s*[a-z0-9_]+)*)\)/g, (m, inner) => {
    const ids = inner.split(/\s*,\s*/);
    return ids.every((id) => SOURCE_BY_ID[id]) ? `(${ids.map((id) => outletName(id, lang)).join(', ')})` : m;
  }));
}

function localizeAnalysis(data, lang) {
  const idsToNames = idsToNamesFor(lang);
  if (!data) return null;
  const src = (id) => SOURCE_BY_ID[id];
  return {
    ...data,
    facts: (data.facts || []).map((f) => ({ ...f, sources: (f.sources || []).map((id) => outletName(id, lang)) })),
    hypotheses: (data.hypotheses || []).map((h) => ({
      ...h,
      sources: (h.sources || []).filter((id) => src(id)).map((id) => outletName(id, lang)),
      clues: (h.clues || []).map(idsToNames),
      counter: idsToNames(h.counter),
    })),
    perspectives: (data.perspectives || []).filter((p) => src(p.source_id)).map((p) => ({
      ...p,
      outlet: outletName(p.source_id, lang),
      country: countryName(src(p.source_id).country, lang),
      state_media: !!src(p.source_id).stateMedia,
    })),
  };
}

export function statusData() {
  const report = parse(getMeta('last_collect_report'), null);
  return {
    ...modeInfo(),
    ...counts(),
    langs: LANGS,
    running: false,
    phase: null,
    last_collect: getMeta('last_collect'),
    last_refresh: getMeta('last_refresh'),
    sources_total: SOURCES.length,
    sources_ok: report?.ok?.length ?? null,
    sources_failed: report?.failed ?? [],
    translator: process.env.ANTHROPIC_API_KEY ? 'claude' : 'free',
    translation_pending: parse(getMeta('translation_pending'), {}),
    ai_error: parse(getMeta('last_ai_error'), null),
    hyp_stats: hypothesisStats(), // 가설 적중 기록: { hit, miss, pending }
    site: SITE_INFO,
  };
}

export function briefingData(lang) {
  const b = getBriefing(todayKey(), lang);
  if (!b) return null;
  const content = parse(b.content_json, {});
  // 30초 요약용: 각 사건의 한 줄 요약을 붙여 줌
  const items = (content.items || []).map((it) => ({ ...it, one_line: analysisFor(it.event_id, lang)?.data?.one_line || null }));
  return { date: b.date, lang: b.lang, mode: b.mode, created_at: b.created_at, ...content, items };
}

// 최근 48시간 사건 전부 (지역 거르기는 화면에서)
// 순서: 중요도 점수(나라 수 × 사건 유형 가중치) × 신선도. 12시간 안에 새 보도가 있으면 그대로, 그 뒤로는 서서히 낮춰 48시간이면 절반
// (예전엔 나라 수만 봐서, 이틀 전에 끝난 사건이 방금 터진 사건보다 위에 남아 있었음)
export function shownEvents() {
  const now = Date.now();
  const fresh = (e) => {
    const h = (now - Date.parse(e.last_updated)) / 3600e3;
    return h <= 12 ? 1 : Math.max(0.5, 1 - (h - 12) / 72);
  };
  return listEvents({ sinceIso: sinceHours(48), limit: 500 })
    .map((e) => [e, importanceOf(e).score * fresh(e)])
    .sort((x, y) => y[1] - x[1] || y[0].article_count - x[0].article_count)
    .map(([e]) => e);
}

// ── 과거 뉴스 (날짜별) ──
// 날짜는 한국 시간 기준. 여러 날 이어진 사건은 기사가 나온 날마다 그날 목록에 들어감
//   최근 FULL_DAYS일: 그날 사건 전부 (상세 페이지 전체)
//   그 이전 ~ KEEP_DAYS일: 그날 많이 보도된 사건 OLD_CAP개를 한 줄 요약·원문 링크로 가볍게 보관
//   (Vercel 무료 플랜의 파일 수·용량 한도 안에서 6개월치를 보관하기 위해)
export const FULL_DAYS = 7;
export const KEEP_DAYS = 180;
export const DB_DAYS = 20; // 데이터베이스에 남아 있어 날짜별 목록을 다시 만들 수 있는 기간 (db.pruneOld는 21일)
export const RECENT_CAP = 80;
export const OLD_CAP = 20;
const SLIM_ARTICLES = 4;
const KST_DAY = "date(published_at, '+9 hours')";
export const kstDate = (ms = Date.now()) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);

// 날짜별 목록 후보: 데이터베이스에 남아 있는 여러 매체 사건 (+ 지금 홈에 보이는 사건)
export function poolEvents(shown = shownEvents()) {
  const rows = db.prepare('SELECT * FROM events WHERE outlet_count >= 2 AND last_updated >= ?').all(sinceHours(DB_DAYS * 24));
  const byId = new Map(rows.map((e) => [e.id, e]));
  for (const e of shown) byId.set(e.id, e);
  return [...byId.values()];
}

// { 'YYYY-MM-DD': [{ event, day_countries, day_articles }] } (그날 보도한 나라가 많은 순)
export function archiveDays(events, firstDate) {
  const ids = events.map((e) => e.id);
  const byId = new Map(events.map((e) => [e.id, e]));
  const days = {};
  // SQLite에 한 번에 넘길 수 있는 값 개수에 한계가 있어 500개씩 나눠서 물어봄
  for (let i = 0; i < ids.length; i += 500) {
    const part = ids.slice(i, i + 500);
    const rows = db.prepare(`SELECT event_id, ${KST_DAY} AS d, count(*) AS n, count(DISTINCT country) AS c,
        (SELECT min(${KST_DAY}) FROM articles b WHERE b.event_id = a.event_id) AS first_day
      FROM articles a WHERE event_id IN (${part.map(() => '?').join(',')}) GROUP BY event_id, d`).all(...part);
    for (const r of rows) {
      if (r.d < firstDate) continue;
      // 그날 2개국 이상이 보도했거나, 사건이 처음 나온 날일 때만 그날 목록에 넣음 (기사 한두 건 붙은 날은 빼기)
      if (r.c < 2 && r.d !== r.first_day) continue;
      (days[r.d] ||= []).push({ event: byId.get(r.event_id), day_countries: r.c, day_articles: r.n });
    }
  }
  for (const list of Object.values(days)) {
    list.sort((x, y) => y.day_countries - x.day_countries || y.event.country_count - x.event.country_count || y.day_articles - x.day_articles);
  }
  return days;
}

// 오래 보관할 사건의 원문 링크 몇 개: 그날 기사 중 나라가 겹치지 않게
export function slimArticles(eventId, lang, date) {
  const all = articlesForEvent(eventId, lang);
  const dayOf = (x) => kstDate(Date.parse(x.published_at));
  const ordered = [...all.filter((x) => dayOf(x) === date), ...all.filter((x) => dayOf(x) !== date)];
  const picked = [], seen = new Set();
  for (const x of ordered) {
    if (seen.has(x.country)) continue;
    seen.add(x.country);
    picked.push({ outlet: outletName(x.source_id, lang), country: countryName(x.country, lang), title: x.t_title || x.title, url: x.url, published_at: x.published_at });
    if (picked.length >= SLIM_ARTICLES) break;
  }
  return picked;
}

export function eventsData(lang, events = shownEvents()) {
  const regionCounts = {};
  for (const e of events) regionCounts[e.region] = (regionCounts[e.region] || 0) + 1;
  return { region_counts: regionCounts, events: events.map((e) => eventCard(e, lang)) };
}

// AI 분석에 가설이 없으면 직접 써 넣은 '숨은 이유 추리'로 채움 (manual-hypotheses.js)
function withManualHypotheses(id, analysis, lang) {
  const m = MANUAL_HYPOTHESES[id] || MANUAL_HYPOTHESES_KO[id];
  if (!m || !analysis || (analysis.hypotheses || []).some((h) => h.title && h.theory)) return analysis;
  const l = m[lang]; // 그 언어로 써 둔 게 없으면 넣지 않음 (한국어만 쓴 사건)
  if (!l) return analysis;
  return { ...analysis, hypotheses: l.hypotheses, hypothesis_summary: l.summary };
}

export function eventDetail(id, lang) {
  const e = getEvent(id);
  if (!e) return null;
  const a = analysisFor(e.id, lang);
  const articles = articlesForEvent(e.id, lang).map((x) => ({
    outlet: outletName(x.source_id, lang),
    country: countryName(x.country, lang),
    state_media: !!x.state_media,
    title: x.t_title || x.title,
    // 영어가 아닌 화면에는 번역된 요약만 (번역 전이면 비워 둠 — 제목은 먼저 번역됨)
    summary: cleanSummary(lang === 'en' ? x.summary : x.t_summary),
    original_title: x.title,
    translated: !!x.t_title && lang !== 'en',
    url: x.url,
    published_at: x.published_at,
  }));
  return {
    ...eventCard(e, lang),
    analysis: withManualHypotheses(e.id, localizeAnalysis(a?.data, lang), lang),
    analysis_lang: a?.lang ?? null,
    related: relatedEvents(e.id, a?.data, lang),
    hypothesis_checks: hypothesisChecks(e.id, lang),
    articles,
  };
}

// 이어진 사건: 이 사건 분석이 고른 것(관계 설명 포함) + 다른 사건 분석이 이 사건을 고른 것(거꾸로)
// 지워졌거나 사이트에 상세 페이지가 없는 사건은 뺌 (builtIds: 이번에 만드는 상세 페이지 목록)
let builtIds = null;
export function setBuiltEventIds(ids) { builtIds = ids; }
function relatedEvents(id, data, lang) {
  const ok = (rid) => rid !== id && (!builtIds || builtIds.has(rid)) && getEvent(rid);
  const card = (rid, relation, back) => {
    const ev = getEvent(rid);
    return { id: rid, title: localTitle(ev, lang), relation: relation || null, back, importance: importanceOf(ev).level, last_updated: ev.last_updated };
  };
  const out = new Map();
  for (const r of data?.related || []) if (ok(r.event_id) && !out.has(r.event_id)) out.set(r.event_id, card(r.event_id, r.relation, false));
  // 거꾸로: 다른 사건 분석의 related에 이 사건 번호가 있는 경우
  const rows = db.prepare(`SELECT event_id, json FROM event_analysis WHERE lang = ? AND mode = 'ai' AND json LIKE ?`).all(BASE_LANG, `%"event_id":${id}%`);
  for (const row of rows) {
    const rid = row.event_id;
    if (out.has(rid) || !ok(rid)) continue;
    if ((parse(row.json, {}).related || []).some((r) => r.event_id === id)) out.set(rid, card(rid, null, true));
  }
  return [...out.values()].slice(0, 5);
}

// 가설 적중 기록: 처음 세운 추리와 판정 (적중·빗나감만, 다른 언어는 옮긴 것이 있을 때만)
function hypothesisChecks(id, lang) {
  const rows = hypothesisLogFor(id);
  if (!rows.length) return null;
  const decided = rows.filter((r) => r.verdict === '적중' || r.verdict === '빗나감').map((r) => {
    const t = lang === BASE_LANG ? r : parse(r.i18n, {})[lang];
    return t?.title ? { title: t.title, note: t.note || '', verdict: r.verdict, created_at: r.created_at, judged_at: r.judged_at } : null;
  }).filter(Boolean);
  return { since: rows[0].created_at, total: rows.length, pending: rows.filter((r) => r.verdict !== '적중' && r.verdict !== '빗나감').length, decided };
}
