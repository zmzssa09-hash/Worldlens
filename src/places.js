// 사건이 '일어난' 나라 찾기 (세계 지도용) — 카드의 나라 목록은 '보도한' 나라라서 따로 구함
// 1순위: AI가 적은 place_codes (ISO 3166-1 alpha-2)
// 2순위: 분석의 '어디서'(where) 글에서 나라 이름 찾기 — "리비아 벵가지 항구" → LY
// 3순위: 영어 원문 제목에서 나라 이름·국민 이름 찾기 — "Israeli strike ..." → IL
import { readFileSync } from 'node:fs';

const MAP = JSON.parse(readFileSync(new URL('../public/world-map.json', import.meta.url), 'utf8'));
export const MAP_CODES = new Set([...Object.keys(MAP.paths), ...Object.keys(MAP.dots)]);

const dn = { ko: new Intl.DisplayNames(['ko'], { type: 'region' }), en: new Intl.DisplayNames(['en'], { type: 'region' }) };

// 흔히 쓰는 다른 이름 (Intl 공식 이름과 다른 것들)
const ALIAS_KO = {
  KR: ['한국', '남한', '서울', '부산'], KP: ['북한', '조선민주주의인민공화국'], US: ['미국', '워싱턴', '미 ', '캘리포니아', '뉴욕', '텍사스', '플로리다', '하와이', '알래스카', '시카고'], GB: ['영국', '런던'],
  PS: ['팔레스타인', '가자', '서안', '웨스트뱅크', '요르단강 서안'], CD: ['콩고민주공화국', '민주콩고', '콩고 동부'],
  CG: ['콩고공화국'], TR: ['튀르키예', '터키'], SA: ['사우디'], AE: ['아랍에미리트', 'UAE', '두바이'],
  ZA: ['남아공', '남아프리카'], CZ: ['체코'], TW: ['대만', '타이완'], HK: ['홍콩'], RU: ['러시아', '모스크바'],
  UA: ['우크라이나', '키이우'], CN: ['중국', '베이징'], JP: ['일본', '도쿄'], IR: ['이란', '테헤란'],
  IL: ['이스라엘', '텔아비브'], VA: ['바티칸', '교황청'], MM: ['미얀마'], CI: ['코트디부아르'], NL: ['헤이그', '네덜란드'],
  BE: ['브뤼셀', '벨기에'], CH: ['스위스', '제네바'], FR: ['프랑스', '파리'], DE: ['독일', '베를린'],
};
const ALIAS_EN = {
  US: ['U.S.', 'US', 'USA', 'America', 'American', 'Americans', 'Washington', 'Pentagon', 'White House'],
  GB: ['UK', 'U.K.', 'Britain', 'British', 'England', 'Scotland', 'Scottish', 'Wales', 'Welsh', 'London'],
  PS: ['Gaza', 'West Bank', 'Palestine', 'Palestinian', 'Palestinians'], CD: ['DR Congo', 'DRC', 'Democratic Republic of Congo'],
  KR: ['South Korea', 'South Korean', 'Seoul'], KP: ['North Korea', 'North Korean', 'Pyongyang'],
  RU: ['Russia', 'Russian', 'Russians', 'Kremlin', 'Moscow'], UA: ['Ukraine', 'Ukrainian', 'Ukrainians', 'Kyiv'],
  CN: ['China', 'Chinese', 'Beijing'], JP: ['Japan', 'Japanese', 'Tokyo'], IR: ['Iran', 'Iranian', 'Tehran'],
  IL: ['Israel', 'Israeli', 'Israelis'], IN: ['India', 'Indian'], PK: ['Pakistan', 'Pakistani'], FR: ['France', 'French'],
  DE: ['Germany', 'German'], IT: ['Italy', 'Italian'], ES: ['Spain', 'Spanish'], TR: ['Turkey', 'Turkish', 'Türkiye'],
  SA: ['Saudi', 'Saudi Arabia'], AE: ['UAE', 'Emirati', 'Dubai'], SY: ['Syria', 'Syrian'], LB: ['Lebanon', 'Lebanese'],
  YE: ['Yemen', 'Yemeni', 'Houthi', 'Houthis'], AF: ['Afghanistan', 'Afghan'], MX: ['Mexico', 'Mexican'],
  BR: ['Brazil', 'Brazilian'], CA: ['Canada', 'Canadian'], AU: ['Australia', 'Australian'], TW: ['Taiwan', 'Taiwanese'],
  VE: ['Venezuela', 'Venezuelan'], PL: ['Poland', 'Polish'], NG: ['Nigeria', 'Nigerian'], SD: ['Sudan', 'Sudanese'],
  MM: ['Myanmar', 'Burma'], PH: ['Philippines', 'Philippine', 'Filipino'], VA: ['Vatican'],
};
// 이름이 다른 뜻의 말과 겹쳐 잘못 잡히는 것 (한국어엔 띄어쓰기 경계가 약해서): 인도적·인도주의, 말리다, 오만하다 …
const KO_STOP = { IN: /인도(?:적|주의|양|차이나)/g, ML: /말리(?:다|고|는|지)/g, OM: /오만(?:하|한|함)/g, GE: /조지아주/g, GN: /기니피그/g, NE: /니제르(?:강)/g };
// 영어: 흔한 낱말과 겹치는 이름은 뺌 (Chad = 사람 이름, Georgia = 미국 주, Jordan = 사람 이름, Niger …)
const EN_SKIP = new Set(['TD', 'GE', 'JO', 'NE', 'TG', 'GN', 'GQ', 'DM', 'CW', 'JE']);

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function buildTable(lang) {
  const list = [];
  for (const code of MAP_CODES) {
    if (lang === 'en' && EN_SKIP.has(code)) continue;
    const names = new Set();
    const official = dn[lang].of(code);
    if (official && official !== code) names.add(official.replace(/\s*\(.*\)$/, ''));
    for (const a of (lang === 'ko' ? ALIAS_KO : ALIAS_EN)[code] || []) names.add(a);
    for (const n of names) if (n.length >= 2) list.push([n, code]);
  }
  list.sort((a, b) => b[0].length - a[0].length); // 긴 이름부터: '콩고민주공화국'이 '콩고'보다 먼저, '인도네시아'가 '인도'보다 먼저
  const alt = list.map(([n]) => esc(n)).join('|');
  const re = lang === 'en' ? new RegExp(`(?<![A-Za-z])(?:${alt})(?![A-Za-z])`, 'g') : new RegExp(alt, 'g');
  return { re, byName: new Map(list) };
}
const TABLE = { ko: buildTable('ko'), en: buildTable('en') };

function findIn(text, lang) {
  if (!text) return [];
  let t = String(text);
  if (lang === 'ko') for (const re of Object.values(KO_STOP)) t = t.replace(re, ' ');
  const out = [];
  for (const m of t.matchAll(TABLE[lang].re)) {
    const c = TABLE[lang].byName.get(m[0]);
    if (c && !out.includes(c)) out.push(c);
  }
  return out;
}

const MAX = 3;
// aiData: 기준 언어(ko) 분석 내용, enTitle: 영어 원문 제목
export function placeCodes(aiData, enTitle) {
  const ai = (aiData?.place_codes || []).map((c) => String(c).toUpperCase().trim()).filter((c) => MAP_CODES.has(c));
  if (ai.length) return [...new Set(ai)].slice(0, MAX);
  const fromWhere = findIn(aiData?.where, 'ko');
  if (fromWhere.length) return fromWhere.slice(0, MAX);
  return findIn(enTitle, 'en').slice(0, MAX);
}
