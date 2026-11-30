// 분석 흐름
// 1) 기준 언어(한국어)로 분석: 키가 있으면 Claude, 없으면 데모 분석기
// 2) 나머지 언어로 현지화: AI 분석은 자동 번역(비용 추가 없음), 데모는 언어별 문장 틀로 다시 생성
import * as demo from './demo.js';
import {
  db, listEvents, articlesForEvent, articleTitle, getAnalysis, saveAnalysis, markAnalyzed, saveBriefing, noteAiError,
  hasHypothesisLog, logHypotheses,
} from '../db.js';
import { LANGS, BASE_LANG } from '../sources.js';
import { translateJson, translationEnabled } from '../translator.js';

// AI 제공자: Claude 키가 있으면 Claude, 없고 OpenAI 키가 있으면 OpenAI, 둘 다 없으면 데모
export const PROVIDER = process.env.ANTHROPIC_API_KEY ? 'claude' : process.env.OPENAI_API_KEY ? 'openai' : null;
export const MODE = PROVIDER ? 'ai' : 'demo';
const claude = PROVIDER ? await import(PROVIDER === 'claude' ? './claude.js' : './openai.js') : null;

// AI 비용 안전장치 (5분마다 갱신하므로 꼭 필요)
const MAX_AI_EVENTS = Number(process.env.WORLDLENS_MAX_AI_EVENTS || 4);          // 한 번 갱신에 AI로 분석할 최대 사건 수
const MAX_AI_PER_DAY = Number(process.env.WORLDLENS_MAX_AI_PER_DAY || 120);       // 하루 최대 AI 분석 횟수
const REANALYZE_MIN = Number(process.env.WORLDLENS_REANALYZE_MINUTES || 60);     // 같은 사건을 다시 분석하기까지 최소 간격(분)
const WINDOW_MS = 48 * 3600 * 1000;

function aiCountToday() {
  return Number(db.prepare('SELECT value FROM meta WHERE key = ?').get(`ai_count_${todayKey()}`)?.value || 0);
}
function bumpAiCount() {
  db.prepare(`INSERT INTO meta (key, value) VALUES (?, '1') ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + 1`).run(`ai_count_${todayKey()}`);
}
const OTHER_LANGS = LANGS.filter((l) => l !== BASE_LANG);
// 번역하면 안 되는 값: 매체 id, 가설 종류·확신도 코드, 사건 번호
// (plausibility·importance도 코드값이라 번역하면 화면이 '그럴듯함' 눈금·중요도를 못 읽음)
const KEEP = new Set(['sources', 'source_id', 'kind', 'confidence', 'stance', 'applicable', 'event_id', 'plausibility', 'importance', 'place_codes']);

export function modeInfo() {
  return { mode: MODE, provider: PROVIDER, model: claude?.MODEL ?? null };
}

// 홈에 보이는 사건이 200개를 넘으면서 뒤쪽 사건이 분석되지 않던 문제 → 500개까지 (AI 분석은 따로 한 번에 몇 건으로 제한됨)
const recentEvents = (limit = 500) => listEvents({ sinceIso: new Date(Date.now() - WINDOW_MS).toISOString(), limit });

function needsAnalysis(e) {
  // 'sample' = 직접 넣어 둔 예시 분석 → 자동 분석이 덮어쓰지 않음 (API 키를 넣으면 AI 분석으로 교체)
  if (e.analysis_mode === 'sample' && MODE !== 'ai') return false;
  if (!getAnalysis(e.id, BASE_LANG)) return true;
  if (e.analysis_mode !== MODE) return true;
  if (MODE !== 'ai') return e.article_count > e.analyzed_article_count;
  // 중요도(importance)를 매기기 전에 만든 AI 분석은 한 번 다시 분석 (중요도를 AI 판단으로 바꾸려고)
  if (!Number.isInteger(JSON.parse(getAnalysis(e.id, BASE_LANG).json).importance)) return true;
  // AI: 새 기사가 2건 이상 늘었고, 마지막 분석 뒤 일정 시간이 지났을 때만 다시 분석
  const minutesSince = (Date.now() - Date.parse(e.analyzed_at || 0)) / 60000;
  return e.article_count - e.analyzed_article_count >= 2 && minutesSince >= REANALYZE_MIN;
}

// 1) 기준 언어 분석 (처음 보는 사건을 먼저, 그다음 보도가 많이 늘어난 사건)
export async function analyzePending() {
  // 순서: 분석이 아예 없는 사건 → AI 분석이 아직 없는 사건 → 나머지, 같은 묶음 안에서는 보도한 나라가 많은 순 (중요한 뉴스부터)
  const rank = (e) => (!e.analysis_mode ? 0 : e.analysis_mode !== MODE ? 1 : 2);
  const events = recentEvents().filter(needsAnalysis)
    .sort((a, b) => rank(a) - rank(b) || b.country_count - a.country_count);
  let targets = events;
  if (MODE === 'ai') {
    const left = Math.max(0, MAX_AI_PER_DAY - aiCountToday());
    if (!left && events.length) console.warn(`[분석] 오늘 AI 분석 상한(${MAX_AI_PER_DAY}회)에 도달했어요. 내일 다시 분석해요.`);
    targets = events.slice(0, Math.min(MAX_AI_EVENTS, left));
  }
  let done = 0, failed = 0;
  // '이어진 사건' 후보: 최근 주요 사건 80개의 제목 (AI가 이 목록에서만 고르게 → 없는 사건 번호를 지어내지 않게)
  const pool = MODE === 'ai' ? recentEvents().slice(0, 80).map((x) => ({ id: x.id, title: localTitle(x, BASE_LANG) })) : [];
  const poolIds = new Set(pool.map((x) => x.id));
  const one = async (e) => {
    try {
      const analysis = MODE === 'ai'
        ? await claude.analyzeEvent(e, articlesForEvent(e.id), pool.filter((x) => x.id !== e.id))
        : demo.analyzeEvent(e, articlesForEvent(e.id, BASE_LANG), BASE_LANG);
      if (MODE === 'ai') {
        analysis.related = (analysis.related || []).filter((r) => poolIds.has(r.event_id) && r.event_id !== e.id).slice(0, 3);
        // 처음 세운 가설은 따로 남겨 둠 → 나중 보도로 적중 여부 판정 (다시 분석하면 가설이 바뀌므로)
        if (analysis.hypotheses?.length && !hasHypothesisLog(e.id)) logHypotheses(e.id, analysis.hypotheses);
      }
      saveAnalysis(e.id, BASE_LANG, analysis, MODE);
      markAnalyzed(e.id, MODE, e.article_count);
      if (MODE === 'ai') bumpAiCount();
      done++;
    } catch (err) {
      failed++;
      console.warn(`[분석 실패] 사건 ${e.id}: ${err.message}`);
      if (MODE === 'ai') noteAiError('analyze', err);
    }
  };
  // AI 분석은 몇 건씩 동시에 (한 건에 수십 초 걸려서, 하나씩 하면 20분 간격 안에 다 못 끝냄)
  const PARALLEL = MODE === 'ai' ? Number(process.env.WORLDLENS_AI_PARALLEL || 3) : 1;
  for (let i = 0; i < targets.length; i += PARALLEL) await Promise.all(targets.slice(i, i + PARALLEL).map(one));
  // 데모 분석은 비용이 없으니 기준 언어도 매번 새로 (분석 뒤에 들어온 기사 번역을 바로 반영)
  // AI 모드에서도 아직 AI가 손대지 못한 사건(데모 분석)은 계속 새로 고침
  {
    const fresh = new Set(targets.map((e) => e.id));
    for (const e of recentEvents()) {
      if (fresh.has(e.id) || getAnalysis(e.id, BASE_LANG)?.mode !== 'demo') continue;
      saveAnalysis(e.id, BASE_LANG, demo.analyzeEvent(e, articlesForEvent(e.id, BASE_LANG), BASE_LANG), 'demo');
    }
  }
  return { done, failed, waiting: events.length - targets.length };
}

// 1-2) 가설 적중 판정: 처음 세운 '숨은 이유 추리'를 그 뒤 나온 보도로 판정 (적중·빗나감·판단 보류)
// 가설을 세운 지 24시간이 지났고 그 뒤 기사가 3건 이상 있으면 판정. 판단 보류면 하루 뒤 다시, 14일 지나면 그만
const JUDGE_PER_RUN = Number(process.env.WORLDLENS_JUDGE_PER_RUN || 3);
const DECIDED = new Set(['적중', '빗나감']);
export async function judgePending() {
  if (MODE !== 'ai' || !claude?.judgeHypotheses) return { judged: 0 };
  // 처음 한 번: 이미 있는 AI 분석의 가설을 기록 (기록 기능이 생기기 전에 만든 분석)
  for (const row of db.prepare("SELECT event_id, json, created_at FROM event_analysis WHERE lang = ? AND mode = 'ai'").all(BASE_LANG)) {
    if (hasHypothesisLog(row.event_id)) continue;
    const h = JSON.parse(row.json).hypotheses;
    if (Array.isArray(h) && h.some((x) => x?.title)) logHypotheses(row.event_id, h, row.created_at);
  }
  const now = Date.now();
  const dayAgo = new Date(now - 24 * 3600e3).toISOString();
  const tooOld = new Date(now - 14 * 86400e3).toISOString();
  const open = "(verdict IS NULL OR verdict = '판단 보류')";
  const cands = db.prepare(`SELECT event_id, MIN(created_at) AS created_at FROM hypothesis_log
    WHERE ${open} AND created_at <= ? AND created_at >= ? AND (checked_at IS NULL OR checked_at <= ?) GROUP BY event_id`).all(dayAgo, tooOld, dayAgo);
  const newer = db.prepare('SELECT COUNT(*) AS n FROM articles WHERE event_id = ? AND published_at > ?');
  const left = Math.max(0, MAX_AI_PER_DAY - aiCountToday());
  const picked = cands.map((c) => ({ ...c, n: newer.get(c.event_id, c.created_at).n }))
    .filter((c) => c.n >= 3).sort((a, b) => b.n - a.n).slice(0, Math.min(JUDGE_PER_RUN, left));
  const upd = db.prepare('UPDATE hypothesis_log SET verdict = ?, note = ?, i18n = ?, checked_at = ?, judged_at = ? WHERE id = ?');
  const touch = db.prepare('UPDATE hypothesis_log SET checked_at = ? WHERE id = ?');
  let judged = 0;
  for (const c of picked) {
    const rows = db.prepare(`SELECT * FROM hypothesis_log WHERE event_id = ? AND ${open} ORDER BY id`).all(c.event_id);
    const arts = db.prepare('SELECT * FROM articles WHERE event_id = ? AND published_at > ? ORDER BY published_at').all(c.event_id, c.created_at);
    const stamp = new Date().toISOString();
    try {
      const res = await claude.judgeHypotheses(rows.map((r) => ({ title: r.title, theory: r.theory })), arts);
      bumpAiCount();
      const seen = new Set();
      for (const v of res.verdicts || []) {
        const r = rows[v.index];
        if (!r || seen.has(r.id)) continue;
        seen.add(r.id);
        const i18n = DECIDED.has(v.verdict) ? await translateVerdict(r.title, v.note) : {};
        upd.run(v.verdict, v.note || null, JSON.stringify(i18n), stamp, DECIDED.has(v.verdict) ? stamp : null, r.id);
        if (DECIDED.has(v.verdict)) judged++;
      }
      for (const r of rows) if (!seen.has(r.id)) touch.run(stamp, r.id);
    } catch (err) {
      console.warn(`[가설 판정 실패] 사건 ${c.event_id}: ${err.message}`);
      noteAiError('judge', err);
    }
  }
  // 번역이 막혀 비어 있던 판정 이유는 다음 갱신 때 다시 번역 (한 번에 10건)
  for (const r of db.prepare("SELECT * FROM hypothesis_log WHERE verdict IN ('적중','빗나감') AND i18n = '{}' LIMIT 10").all()) {
    const i18n = await translateVerdict(r.title, r.note);
    if (Object.keys(i18n).length) db.prepare('UPDATE hypothesis_log SET i18n = ? WHERE id = ?').run(JSON.stringify(i18n), r.id);
  }
  return { judged, checked: picked.length };
}
// 판정된 가설의 제목·이유를 다른 언어로 (무료 번역 → 실패하면 그 언어는 비워 두고 나중에 다시)
async function translateVerdict(title, note) {
  const out = {};
  if (!translationEnabled()) return out;
  for (const lang of OTHER_LANGS) {
    try { out[lang] = await translateJson({ title, note: note || '' }, lang); } catch { break; }
  }
  return out;
}

// 2) 다른 언어로 현지화 (기준 분석보다 오래됐거나 없는 것만)
export async function localizeAnalyses(lang) {
  let done = 0;
  for (const e of recentEvents()) {
    const base = getAnalysis(e.id, BASE_LANG);
    if (!base) continue;
    // 데모 분석은 비용이 없으니 매번 새로 (기사 번역이 늘어나면 바로 반영). AI 분석은 기준 분석이 바뀐 것만 번역
    const cur = getAnalysis(e.id, lang);
    if (base.mode !== 'demo' && cur && cur.created_at >= base.created_at && cur.mode === base.mode) continue;
    try {
      let analysis;
      if (base.mode === 'demo') analysis = demo.analyzeEvent(e, articlesForEvent(e.id, lang), lang);
      else if (translationEnabled()) analysis = await translateJson(JSON.parse(base.json), lang, KEEP);
      else continue;
      saveAnalysis(e.id, lang, analysis, base.mode);
      done++;
    } catch (err) {
      if (!err.message.startsWith('무료 번역이 잠시')) console.warn(`[현지화 실패:${lang}] 사건 ${e.id}: ${err.message}`);
      break; // 번역이 막혔으면 다음 갱신 때 이어서
    }
  }
  return { lang, done };
}

export function todayKey() {
  return new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD (현지 시간)
}

// 사건 제목: 해당 언어 분석 제목 → 대표 기사 번역 제목 → 원문
export function localTitle(e, lang) {
  const a = getAnalysis(e.id, lang);
  if (a) { const t = JSON.parse(a.json).title; if (t) return t; }
  return (e.rep_article_id && articleTitle(e.rep_article_id, lang)) || e.title;
}

function briefingEvents(lang) {
  const since = new Date(Date.now() - 36 * 3600 * 1000).toISOString();
  return listEvents({ sinceIso: since, limit: 15 }).map((e) => {
    const a = getAnalysis(e.id, lang);
    return { ...e, title_local: localTitle(e, lang), one_line: a ? JSON.parse(a.json).one_line : '' };
  });
}

export async function buildBriefing() {
  const events = briefingEvents(BASE_LANG);
  if (!events.length) return null;
  let content, mode = MODE;
  try {
    content = MODE === 'ai' ? await claude.makeBriefing(events) : demo.makeBriefing(events, BASE_LANG);
  } catch (err) {
    console.warn(`[브리핑 실패] ${err.message} → 데모 브리핑으로 대체`);
    content = demo.makeBriefing(events, BASE_LANG);
    mode = 'demo';
  }
  // 존재하지 않는 사건 id가 섞이지 않게 정리
  const valid = new Set(events.map((e) => e.id));
  content.items = (content.items || []).filter((it) => valid.has(it.event_id));
  saveBriefing(todayKey(), BASE_LANG, content, mode);
  return content;
}

export async function localizeBriefing(lang) {
  const base = db.prepare('SELECT * FROM briefings WHERE date = ? AND lang = ?').get(todayKey(), BASE_LANG);
  if (!base) return false;
  const cur = db.prepare('SELECT * FROM briefings WHERE date = ? AND lang = ?').get(todayKey(), lang);
  if (base.mode !== 'demo' && cur && cur.created_at >= base.created_at) return false;
  let content;
  if (base.mode === 'demo') {
    // 데모 브리핑은 같은 사건 순서로 언어별 문장 틀을 다시 채움
    const ids = JSON.parse(base.content_json).items.map((it) => it.event_id);
    const byId = new Map(briefingEvents(lang).map((e) => [e.id, e]));
    content = demo.makeBriefing(ids.map((id) => byId.get(id)).filter(Boolean), lang);
  } else if (translationEnabled()) {
    content = await translateJson(JSON.parse(base.content_json), lang, KEEP);
  } else return false;
  saveBriefing(todayKey(), lang, content, base.mode);
  return true;
}

export function hasBriefingToday() {
  return !!db.prepare('SELECT 1 FROM briefings WHERE date = ? AND lang = ? AND mode = ?').get(todayKey(), BASE_LANG, MODE);
}

export { OTHER_LANGS };
