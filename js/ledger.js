/* Contest ledger: a record of every slate you load into the Lineup Picker, for backtesting later.

   When a Sim Savant pool is loaded on the Picker together with the projections (or the entries file), the slate
   is saved: date, site, sport, slate (CAR@TB, or "11 games"), the contests and your entry IDs from the entries
   file, the Picker rules in force, and the raw files themselves (pool, projections, entries, and the upload CSV
   once you download it). Loading a newer file of the same kind for the same slate replaces the older one.
   Every DraftKings entries file added on Slate Locks (showdown and classic) also becomes a
   slate once its games are over (importEntries), so slates that never went through the Picker are asked for too.
   From the day after the slate, the Picker tab pulses until the finished DraftKings contest standings
   (contest-standings-<id>.zip or .csv) are added for each contest, or skipped.
   FanDuel entries files become slates too and are asked for the same way (results, pool, projections, sets);
   each FD contest has a tap-to-open results link (fanduel.com/games/<slate>/contests/<slate>-<contest>/scoring).

   Extra contests (DraftKings): a GitHub job (scripts/dk_lobby.py) saves DK's public contest lobby every 2 hours to the
   contest-data branch, since contests leave the lobby at lock. From the day after a DK slate, the ledger finds the
   slate's draft group there by one of your contest IDs and adds every top tournament you didn't enter ($3-$100, $5K+ prizes) (extra: {...},
   no entries) for more backtest data; their standings download is still your own tap (it needs your DK login) and
   DK keeps it for 10 days after the contest, so they're asked for until then (EXTRA_DAYS). Never cash-style
   (Boosters, double ups, 50/50s, multipliers) and never under EXTRA_MIN_FEE ($3).

   Storage: the index (small) lives in localStorage "ledger"; file bytes wait in IndexedDB "dfsLedger" until
   they're uploaded. With Dupe Checker History sync set up (localStorage "dupeSync": a private repo + token),
   the ledger syncs through the same repo:
     ledger/index.json.gz         gzip JSON {format, version, updatedAt, slates, deleted, files}
     ledger/files/<hash>.gz       one raw file, gzip-compressed, named by the SHA-256 of the original bytes.
   Local file copies are dropped once uploaded; downloads come from the repo.
   Merge: per slate, per file kind and per contest result, the newest wins; deletions win over older edits.
*/
(function(root){
'use strict';
const soc = () => (typeof module!=='undefined' && module.exports) ? require('./soccer.js') : root.Soccer;
const KEY = 'ledger', API = 'https://api.github.com', INDEX = 'ledger/index.json.gz', FORMAT = 'dfs-contest-ledger', VERSION = 1;
const DUE_DAYS = 21; // stop asking for results after three weeks
const EXTRA_N = Infinity, EXTRA_DAYS = 9, EXTRA_MIN_FEE = 3, EXTRA_MAX_FEE = 100, EXTRA_MIN_PRIZE = 5000, EXTRA_V = 2; // contests you didn't enter added per DK slate; asked for while DK keeps their standings
const LOBBY = 'https://raw.githubusercontent.com/RelicCK/dfs-slate-scheduler/contest-data/dk/';
const hasDOM = typeof document !== 'undefined';
const LS = {get(k,d){ try{ const v=localStorage.getItem(k); return v==null?d:JSON.parse(v); }catch(e){ return d; } }, set(k,v){ try{ v==null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); return true; }catch(e){ return false; } }};
const esc = x => String(x ?? '').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const etDate = (d=new Date()) => new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
const addDays = (ymd, n) => { const d = new Date(ymd+'T12:00Z'); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10); };
const dayLabel = ymd => new Date(ymd+'T12:00Z').toLocaleDateString('en-US',{weekday:'short', month:'short', day:'numeric', timeZone:'UTC'});
const timeStr = t => new Date(t).toLocaleTimeString('en-US', {hour:'numeric', minute:'2-digit'});
const kb = n => n >= 1e6 ? (n/1e6).toFixed(1)+' MB' : Math.max(1, Math.round(n/1e3))+' KB';
const KINDS = {pool:'Pool', proj:'Projections', entries:'Entries', upload:'Upload CSV', sb_pool:'SaberSim pool', sb_proj:'SaberSim projections', sb_played:'SaberSim lineups', sv_pool:'Savant pool', sv_pool0:'Savant pool (min salary 0)', sv_bal:'Balanced pool'}; // sv_bal: the same slate's pool built again with Balanced diversity (js/diversity.js). // sv_pool: a Sim Savant pool export sorted by Savant Score (Savant Score page; Backtest: Savant Score backtest)
const SB_KINDS = ['sb_pool','sb_proj','sb_played']; // SaberSim lineup pool + projections exports (Backtest: SaberSim analysis) + the entries file with the lineups SaberSim assigned (what you played)
/* Sim Savant lineup sets (DraftKings upload files filled by Sim Savant), kept per slate for backtests. */
const SETS = [['ss_cov','Coverage, no dupe mitigation','Coverage'], ['ss_rec','Coverage + rec dupes','Coverage + rec dupes'],
  ['ss_lowest','Diversified, lowest penalty','Lowest'], ['ss_low','Diversified, low penalty','Low'],
  ['ss_medium','Diversified, medium penalty','Medium'], ['ss_high','Diversified, high penalty','High'], ['ss_highest','Diversified, highest penalty','Highest'],
  // Weighted (added by Sim Savant 2026-12-04): Top 1% / Top 0.1% set cover that re-credits shared winning iterations
  // at 0.75 (Concentrated), 0.5 (Moderate) or 0.25 (Spread) instead of 0
  // (the person tracks the Top 1% versions only)
  ['ss_w1c','Weighted Top 1%, Concentrated','Weighted Conc'], ['ss_w1m','Weighted Top 1%, Moderate','Weighted Mod'], ['ss_w1s','Weighted Top 1%, Spread','Weighted Spread']];
/* The sets the ledger asks for: a slate is done once these are in.
   Showdown: plain Coverage only. "Coverage + rec dupes" stopped being asked 2026-12-07 (backtests: worse than plain
   Coverage in NBA and NFL); it stays optional under "More sets" like the Diversified ones.
   Classic: Coverage and the five Diversified sets (no dupe mitigation on classic, so no "Coverage + rec dupes").
   CORE_SETS keeps ss_rec so the Backtest still compares saved rec dupes files head to head. */
const CORE_SETS = ['ss_cov','ss_rec'];
const SHOWDOWN_ASK = ['ss_cov'];
const CLASSIC_SETS = ['ss_cov','ss_lowest','ss_low','ss_medium','ss_high','ss_highest'];
/* Classic slates that Slate Locks added (PR 50) and that the showdown-only cleanup removed by itself (PR 51, merged
   2026-12-02 14:33 UTC) come back; a classic slate you deleted yourself before that stays deleted. Only deletions in
   this window count as the cleanup's. */
const AUTO_DROP = [Date.parse('2026-12-02T14:33:00Z'), Date.parse('2026-12-02T19:00:00Z')];
/* 'showdown' or 'classic': saved on the slate, else one game = showdown, several = classic. */
// The games list wins when the entries file gave one: one game is always a showdown / single game slate, as no
// DraftKings or FanDuel classic slate has a single game (an FD NBA single game file was once saved as classic).
const formatOf = r => { const n = ((r && r.games) || []).length; return n===1 ? 'showdown' : n > 1 ? 'classic' : (r && r.format) || 'showdown'; };
// the sets the ledger asks for on this slate (older classic slates aren't asked for sets)
// CORE_SETS / CLASSIC_SETS stay the Coverage-style sets the Backtest compares head to head; every slate is also asked
// for the three Top 1% Weighted sets (Sim Savant added them 2026-12-04; older slates ask too, as sets re-run after the
// slate are fine to backtest).
const WEIGHTED_ASK = ['ss_w1c','ss_w1m','ss_w1s'];
/* Sim Savant on hold (person, 2026-12-11: SaberSim only for now). Paused by default on every device: the ledger
   stops asking for Sim Savant sets, pools and projections and hides them, and asks showdown slates for a SaberSim
   pool instead. Nothing saved is deleted; "turn on" brings it all back. */
const SS_PAUSE = 'simSavantPaused';
const ssPaused = () => LS.get(SS_PAUSE, true) !== false;
function setSsPaused(on){ LS.set(SS_PAUSE, !!on); markDue(); if(hasDOM) root.dispatchEvent(new CustomEvent('ledger-change')); paint(); }
const askSets = r => (formatOf(r)==='classic' ? CLASSIC_SETS : SHOWDOWN_ASK).concat(WEIGHTED_ASK);
for(const [k, name] of SETS) KINDS[k] = 'Sim Savant '+name;
/* Which set a Sim Savant file is, from its name ("top_1_diversified_-_low_penalty.csv", "regular_top_1_coverage.csv"). */
function setKind(name){
  const n = String(name||'').toLowerCase().replace(/[^a-z0-9]+/g,' ');
  if(/weight/.test(n)){ const lv = /concentr/.test(n) ? 'c' : /moderat/.test(n) ? 'm' : /spread/.test(n) ? 's' : null;
    return lv && !/\b0 1\b|\b01\b/.test(n) ? 'ss_w1'+lv : null; }
  if(/diversif/.test(n)){ const m = /\b(lowest|low|medium|med|highest|high)\b/.exec(n); return m ? 'ss_'+(m[1]==='med' ? 'medium' : m[1]) : null; }
  if(/\b(no|without|none)\b.*mitigat|mitigat\w*\s+(off|none)/.test(n)) return 'ss_cov';
  if(/recommend|mitigat/.test(n)) return 'ss_rec';
  if(/coverage|regular/.test(n)) return 'ss_cov';
  return null;
}

// ---------- pure helpers (also used by tests) ----------
const empty = () => ({slates:{}, deleted:{}, files:{}});
const norm0 = L => { L = L || {}; return {slates: L.slates||{}, deleted: L.deleted||{}, files: L.files||{}}; };
function norm(L){ return repair(norm0(L)); }
/* One-off data fixes, applied whenever the ledger is read or merged, so a device or synced copy that still has the bad
   data is fixed too (deterministic: the same input always gives the same output, and fixed data passes unchanged).
   2026-12-04: the KC@LAR showdown files (post-lock entries export, Sim Savant pool, projections, Coverage, rec dupes and
   Weighted sets) and 7 KC@LAR contests were saved onto the 2026-11-26 KC@BUF slate. KC@LAR has its own slate with
   those 6 paid contests and newer copies of the files, so they leave KC@BUF; the free contest that only came with that
   entries file moves to KC@LAR. Files are matched by hash, so a KC@BUF file added later is never touched. */
const FIXES = [{from:'2026-11-26|DK|NFL|KC@BUF', to:'2026-12-03|DK|NFL|KC@LAR',
  contests:['198415826','198416483','198416491','198416501','198416510','198416511','198416512'],
  files:{entries:'33544f92b1b5ff292c533dd30e70d4b7', proj:'68b6a6314a5f1664779ff12255039240', pool:'299ce4f71ad7d44938cae5e37a10245c',
    ss_rec:'b914797d56177254965cef2fe23e4bc2', ss_cov:'a419630645b86710277b0f55f43b9c1b', ss_w1c:'bcf1403964ebeb1e3bde24db68a9b280',
    ss_w1m:'a0b878216a35af6ad39ac287d48eb469', ss_w1s:'cd4a737e931c82728c132ddd0af92a48'}}];
function repair(L){
  let slates = L.slates;
  const edit = k => { if(slates===L.slates) slates = {...slates}; const r = slates[k]; return slates[k] = {...r, files: {...(r.files||{})}, contests: {...(r.contests||{})}}; };
  for(const f of FIXES){
    const a = slates[f.from]; if(!a) continue;
    const bad = f.contests.filter(id=>(a.contests||{})[id]), badF = Object.keys(f.files).filter(k=>((a.files||{})[k]||{}).hash===f.files[k]);
    if(!bad.length && !badF.length) continue;
    const src = edit(f.from), to = slates[f.to] && !L.deleted[f.to] ? slates[f.to] : null;
    const move = to ? bad.filter(id=>!(to.contests||{})[id]) : [];
    if(move.length){ const dst = edit(f.to); for(const id of move) dst.contests[id] = src.contests[id]; }
    for(const id of bad) delete src.contests[id];
    for(const k of badF) delete src.files[k];
  }
  return slates===L.slates ? L : {...L, slates};
}
const newer = (a, b) => !a ? b : !b ? a : ((b.at||0) > (a.at||0) ? b : a);
function mergeContest(a, b){
  if(!a) return b; if(!b) return a;
  const base = (b.at||0) > (a.at||0) ? b : a;
  return {...base, result: newer(a.result, b.result) || null, skip: Math.max(a.skip||0, b.skip||0) || 0, opened: Math.max(a.opened||0, b.opened||0) || 0};
}
function mergeRec(a, b){
  if(!a) return b; if(!b) return a;
  const base = (b.updatedAt||0) > (a.updatedAt||0) ? b : a, other = base===a ? b : a;
  const files = {}; for(const k of new Set([...Object.keys(a.files||{}), ...Object.keys(b.files||{})])) files[k] = newer((a.files||{})[k], (b.files||{})[k]);
  // contests: the newer entries file decides which contests belong to the slate; results merge for those
  const contests = {};
  for(const id of Object.keys(base.contests||{})) contests[id] = mergeContest(base.contests[id], (other.contests||{})[id]);
  const later = base.later || other.later;
  return {...base, files, contests, ...(later ? {later} : {}), updatedAt: Math.max(a.updatedAt||0, b.updatedAt||0)};
}
function merge(x, y){
  x = norm(x); y = norm(y);
  const out = empty();
  for(const k of new Set([...Object.keys(x.deleted), ...Object.keys(y.deleted)])) out.deleted[k] = Math.max(x.deleted[k]||0, y.deleted[k]||0);
  for(const k of new Set([...Object.keys(x.slates), ...Object.keys(y.slates)])){
    const r = mergeRec(x.slates[k], y.slates[k]);
    if(out.deleted[k] && out.deleted[k] >= (r.updatedAt||0) && !lastTouch(r, out.deleted[k])) continue;
    out.slates[k] = r;
  }
  Object.assign(out.files, x.files, y.files);
  return out;
}
// a result added after a delete brings the slate back
function lastTouch(r, t){ return Object.values(r.contests||{}).some(c=>(c.result && c.result.at > t) || (c.skip||0) > t); }
const canon = L => { L = norm0(L); const sort = o => o && typeof o==='object' && !Array.isArray(o) ? Object.keys(o).sort().reduce((m,k)=>(m[k]=sort(o[k]),m),{}) : Array.isArray(o) ? o.map(sort) : o; return JSON.stringify(sort(L)); };

/* Slate facts from the entries file text (DraftKings "Game Info" like "CAR@TB 11/30/2026 01:00PM ET"),
   the FanDuel file name date, and the pool file name. */
function slateMeta({site, sport, entText, entName, poolName, today}){
  today = today || etDate();
  const games = new Map(); let first = null;
  const re = /\b([A-Z0-9]{2,5})@([A-Z0-9]{2,5})\s+(\d{2})\/(\d{2})\/(\d{4})\s+(\d{1,2}):(\d{2})\s*(AM|PM)/g;
  let m; const s = soc().atGames(entText);
  while((m = re.exec(s))){
    const g = m[1]+'@'+m[2], ymd = `${m[5]}-${m[3]}-${m[4]}`, hr = (+m[6]%12) + (m[8]==='PM'?12:0), t = ymd+' '+String(hr).padStart(2,'0')+':'+m[7];
    if(!games.has(g) || games.get(g) > t) games.set(g, t);
    if(!first || t < first) first = t;
  }
  // FanDuel entries files list each player's "Game" (LV@CLE) with no start time; Slate Locks may know the times
  if(!games.size) for(const g of fdGames(s)) games.set(g, '');
  if(games.size && !first){ const t = fdFirstTime(s, entName, [...games.keys()]); if(t) first = t; }
  const later = laterGames(s, entName, [...games.keys()]);
  let date = first ? first.slice(0,10) : '';
  if(!date){ const d = /(\d{4}-\d{2}-\d{2})/.exec(String(entName||'')) || /(\d{4}-\d{2}-\d{2})/.exec(String(poolName||'')); if(d) date = d[1]; }
  if(!date) date = today;
  let label;
  if(games.size===1) label = [...games.keys()][0];
  else if(games.size>1 && first){ const h = +first.slice(11,13), mi = first.slice(14,16); label = `${games.size} games from ${(h%12)||12}:${mi} ${h<12?'AM':'PM'}`; }
  else if(games.size>1){ const g = [...games.keys()]; label = `${g.length} games: ${g.slice(0,3).join(', ')}${g.length>3 ? ' +'+(g.length-3) : ''}`; }
  else if(/FanDuel-[A-Za-z]+-\d{4}-\d{2}-\d{2}-(\d+)/.test(String(entName||'')) && !poolName) label = 'FD slate '+/FanDuel-[A-Za-z]+-\d{4}-\d{2}-\d{2}-(\d+)/.exec(entName)[1];
  else label = String(poolName||'slate').replace(/\.[a-z]+$/i,'').replace(/[-_]+/g,' ').trim().slice(0,40);
  return {date, site: site||'', sport: sport||'', label, games:[...games.keys()], ...(later ? {later} : {})};
}
/* Games played on a later day than the slate's first game ({"DAL@WAS":"2026-12-24"}), for slates that run over several
   days (Monday + Thursday NFL). {} = every game is on the first day, null = game times unknown.
   DraftKings: the entries file's game times. FanDuel files have none, so Slate Locks' times stand in. */
function laterGames(text, entName, games, date){
  const days = new Map(), re = /\b([A-Z0-9]{2,5}@[A-Z0-9]{2,5})\s+(\d{2})\/(\d{2})\/(\d{4})\s+\d{1,2}:\d{2}\s*(?:AM|PM)/g; let m;
  text = soc().atGames(text); while((m = re.exec(text))) days.set(m[1], `${m[4]}-${m[2]}-${m[3]}`);
  return days.size ? laterOf(days, date) : fdLater(fdSlateId(text, entName), games, date);
}
// date: the slate's day when it's known (a file exported mid-slate only has times for the games still to come)
function laterOf(days, date){
  const first = date || [...days.values()].sort()[0];
  return Object.fromEntries([...days].filter(([, d])=>d > first));
}
function fdLater(id, games, date){
  const s = id && (LS.get('slates', {}) || {})['FD|'+id], days = new Map();
  for(const g of (s && s.games) || []){ const l = String((g && g.label)||'').toUpperCase(); if(g && g.ms && games.includes(l)) days.set(l, etDate(new Date(g.ms))); }
  return days.size && days.size===games.length ? laterOf(days, date) : null;
}
/* The day of the slate's last game. A slate whose own game times are unknown (FanDuel, on a device whose Slate Locks
   doesn't have it) takes them from another slate of that day and sport with the same game. */
function lastDay(r, slates){
  let days = Object.values(r.later||{});
  if(!r.later && (r.games||[]).length > 1) for(const o of Object.values(slates||{}))
    if(o.later && o.date===r.date && o.sport===r.sport) days = days.concat(r.games.map(g=>o.later[g]).filter(Boolean));
  return days.reduce((a, d)=>d > a ? d : a, r.date);
}
/* Slates saved before the ledger kept later games: read them once. No slate runs longer than a week. */
let latering = null; const laterTried = new Set();
function fillLater(){
  return latering ||= (async()=>{
    let n = 0; const from = addDays(etDate(), -7);
    for(const [k, r] of Object.entries(load().slates)){
      if(r.later || !(r.date >= from) || (r.games||[]).length < 2) continue;
      let later = null; const f = (r.files||{}).entries;
      if(r.site==='FD') later = fdLater((Object.keys(r.contests||{}).map(fdParts).find(Boolean)||[])[1], r.games, r.date);
      else if(f && !laterTried.has(k+f.hash)){
        laterTried.add(k+f.hash);
        try{ later = laterGames(new TextDecoder().decode(await fileBytes(f)), f.name, r.games, r.date); }catch(e){ continue; }
      }
      if(!later) continue;
      const L = load(), cur = L.slates[k]; if(!cur || cur.later) continue;
      L.slates[k] = {...cur, later, updatedAt: Date.now()}; save(L); n++;
    }
    return n;
  })().catch(e=>{ console.warn('ledger later games:', e.message); return 0; }).finally(()=>{ latering = null; });
}
/* Games in a FanDuel entries file: the "Game" column of the player list (header row also has Salary). */
function fdGames(text){
  const lines = String(text||'').split(/\r?\n/), out = new Set(); let gi = -1;
  for(const line of lines){
    const c = splitCsv(line);
    if(gi < 0){ const j = c.indexOf('Game'); if(j >= 0 && c.includes('Salary')) gi = j; continue; }
    const v = String(c[gi]||'').trim().toUpperCase(); if(/^[A-Z0-9]{2,5}@[A-Z0-9]{2,5}$/.test(v)) out.add(v);
  }
  return [...out];
}
const splitCsv = line => { const out = []; let cur = '', q = false;
  for(let i=0;i<line.length;i++){ const ch = line[i];
    if(q){ if(ch==='"'){ if(line[i+1]==='"'){ cur += '"'; i++; } else q = false; } else cur += ch; }
    else if(ch==='"') q = true; else if(ch===','){ out.push(cur); cur = ''; } else cur += ch; }
  out.push(cur); return out; };
/* First start time ("YYYY-MM-DD HH:MM" ET) of a FanDuel slate, from the times Slate Locks looked up (localStorage "slates"). */
const fdSlateId = (text, entName) => (/FanDuel-[A-Za-z]+-\d{4}-\d{2}-\d{2}-(\d+)/.exec(String(entName||''))||[])[1] || (/"?(\d+)-\d+"?/.exec((String(text||'').split(/\r?\n/)[1])||'')||[])[1];
function fdFirstTime(text, entName, games){
  const id = fdSlateId(text, entName);
  const s = id && (LS.get('slates', {}) || {})['FD|'+id];
  const ms = ((s && s.games) || []).filter(g=>g && g.ms && games.includes(String(g.label||'').toUpperCase())).map(g=>g.ms);
  if(!ms.length) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(Math.min(...ms))).map(x=>[x.type,x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}
/* How many different start (lock) times the slate's games have: DK entries files list each game's time; FD ones don't, so
   Slate Locks' times stand in. 0 = unknown. 1 = every game locks together (like showdown: no late swap). */
function lockTimes(text, entName){
  const s = soc().atGames(text), re = /\b([A-Z0-9]{2,5})@([A-Z0-9]{2,5})\s+(\d{2})\/(\d{2})\/(\d{4})\s+(\d{1,2}):(\d{2})\s*(AM|PM)/g, ts = new Set(); let m;
  while((m = re.exec(s))) ts.add(m[5]+m[3]+m[4]+' '+((+m[6]%12) + (m[8]==='PM'?12:0))+':'+m[7]);
  if(ts.size) return ts.size;
  const games = fdGames(s); if(!games.size) return 0;
  const id = (/FanDuel-[A-Za-z]+-\d{4}-\d{2}-\d{2}-(\d+)/.exec(String(entName||''))||[])[1] || (/"?(\d+)-\d+"?/.exec((s.split(/\r?\n/)[1])||'')||[])[1];
  const sl = id && (LS.get('slates', {}) || {})['FD|'+id];
  const ms = ((sl && sl.games) || []).filter(g=>g && g.ms && games.has(String(g.label||'').toUpperCase())).map(g=>g.ms);
  return ms.length ? new Set(ms).size : 0;
}
/* FanDuel slates saved before the ledger read their games ("FD slate 137235", or the pool file name): name them from their entries file. */
let relabeling = null; const relabelTried = new Set();
function relabelFD(){
  return relabeling ||= (async()=>{
    let n = 0;
    for(const [k, r] of Object.entries(load().slates)){
      if(r.site!=='FD' || r.manual || (r.games||[]).length || !(r.files||{}).entries || relabelTried.has(k+r.files.entries.hash)) continue;
      relabelTried.add(k+r.files.entries.hash);
      let text; try{ text = new TextDecoder().decode(await fileBytes(r.files.entries)); }catch(e){ continue; }
      const meta = slateMeta({site:'FD', sport: r.sport, entText: text, entName: r.files.entries.name});
      if(!meta.games.length) continue;
      const L = load(), cur = L.slates[k]; if(!cur || cur.label!==r.label) continue;
      L.slates[k] = {...cur, label: meta.label, games: meta.games, updatedAt: Date.now()}; save(L); n++;
    }
    return n;
  })().catch(e=>{ console.warn('ledger relabel:', e.message); return 0; }).finally(()=>{ relabeling = null; });
}
/* FanDuel contest IDs read "<slate>-<contest>" (137511-281861732); the results page needs no entry ID. */
const fdParts = id => /^(\d+)-(\d+)$/.exec(String(id||'').trim());
const fdLink = id => { const m = fdParts(id); return `https://www.fanduel.com/games/${m[1]}/contests/${m[1]}-${m[2]}/scoring`; };
function contestsFrom(ent){
  const out = {};
  for(const e of (ent && ent.entries) || []){
    const id = String(e.contestId||'').trim() || 'unknown';
    const c = out[id] ||= {id, name: String(e.contest||'').trim(), fee: String(e.fee||'').trim(), entries: []};
    c.entries.push(String(e.id));
  }
  return out;
}
/* Which record does this slate belong to: one sharing a contest ID, else the same date/site/sport/label. */
function findKey(L, meta, contests, poolHash){
  const ids = new Set(Object.keys(contests||{}).filter(i=>i!=='unknown'));
  // the same pool file: the slate saved before its entries file was known
  if(poolHash) for(const [k, r] of Object.entries(norm(L).slates)) if(r.files && r.files.pool && r.files.pool.hash===poolHash && (!ids.size || !Object.keys(r.contests||{}).length || Object.keys(r.contests).some(i=>ids.has(i)))) return k;
  for(const [k, r] of Object.entries(norm(L).slates)) if(r.date===meta.date && r.site===meta.site && Object.keys(r.contests||{}).some(i=>ids.has(i))) return k;
  const k = [meta.date, meta.site, meta.sport, meta.label].join('|');
  return k;
}
/* Entry IDs in a DraftKings contest standings CSV (column EntryId). */
function standingsEntryIds(text, parseCSV){ const s = standingsInfo(text, parseCSV); return s && s.ids; }
/* Entry IDs, entry IDs by user name (without the "(3/20)" suffix), and player names in a standings file. */
function standingsInfo(text, parseCSV){
  const rows = parseCSV(text), h = (rows[0]||[]).map(x=>String(x).trim().toLowerCase());
  const i = h.indexOf('entryid'), iL = h.indexOf('lineup'), iR = h.indexOf('rank'), iN = h.indexOf('entryname'), iP = h.indexOf('player');
  if(i<0 || (iL<0 && iR<0)) return null;
  const ids = new Set(), byUser = new Map(), players = new Set();
  for(let r=1;r<rows.length;r++){ const v = String(rows[r][i]||'').trim();
    if(v){ ids.add(v); if(iN>=0){ const u = baseUser(rows[r][iN]); if(!byUser.has(u)) byUser.set(u, []); byUser.get(u).push(v); } }
    if(iP>=0){ const p = normPlayer(String(rows[r][iP]||'').replace(/\s*\(\d+-\d+\)\s*$/,'')); if(p) players.add(p); } }
  return {ids, byUser, players};
}
const baseUser = n => String(n||'').replace(/\s*\(\d+\s*\/\s*\d+\)\s*$/,'').trim().toLowerCase();
const normPlayer = n => String(n||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9 ]/g,'').replace(/\s+(jr|sr|ii|iii|iv)$/,'').trim();
/* Your DraftKings name, as set on Dupe Checker (first tracked player). */
const myName = () => { const t = LS.get('aTracked', null); return baseUser((t && t.find(x=>x && x.trim())) || 'relicck'); };
/* Classic slates with staggered locks want the Savant pool from the END of the slate (after the games): a pre-slate pool
   can't compete with lineups built with every late swap's information. Showdown and classic slates whose games all lock
   together keep the pool you last used on the Savant Score page. Asked from Dec 18 on, or on any slate holding a pre-slate pool. */
const SV_END_FROM = '2026-12-18';
// late swap only exists on a classic slate whose games lock at different times (unknown lock times count as different)
const lateSwap = r => formatOf(r||{})==='classic' && (r.locks||0)!==1;
const svEndWanted = r => !!r && !r.skipAll && !r.svSkip && lateSwap(r) && !!(r.files||{}).entries && (r.svPre || (!(r.files||{}).sv_pool && r.date >= SV_END_FROM));
/* Slates with contests that still need results (from the day after the slate's last game, up to DUE_DAYS). */
function dueList(L, today){
  today = today || etDate();
  const out = [], slates = norm(L).slates;
  for(const [key, r] of Object.entries(slates)){
    const end = lastDay(r, slates);
    if((r.site!=='DK' && r.site!=='FD') || !(end < today) || end < addDays(today, -DUE_DAYS) || r.sbOnly) continue; // sbOnly: SaberSim tab only
    const cs = Object.values(r.contests||{});
    // saved without an entries file: the contests aren't known, but the results still are wanted
    // (contests added from standings files keep it open until you say you're done with it)
    const own = cs.filter(c=>!c.extra), extraOpen = end >= addDays(today, -EXTRA_DAYS);
    const noContests = (!own.length || own.every(c=>c.fromStandings)) && !r.skipAll;
    const open = (noContests ? cs.filter(c=>c.extra) : cs).filter(c=>!c.result && !c.skip && c.id!=='unknown' && (!c.extra || extraOpen));
    // the sets for its slate type (askSets), until they're added or you skip them
    const setsMissing = ssPaused() || r.skipAll || r.setsSkip ? [] : askSets(r).filter(k=>!(r.files||{})[k]);
    const svWant = svEndWanted(r);
    if(noContests || open.length || setsMissing.length || svWant) out.push({key, rec:r, open, noContests, added: noContests ? own : [], setsMissing, svWant});
  }
  return out.sort((a,b)=>a.rec.date<b.rec.date?-1:1);
}
/* Slates that started before today but still have a game to come (Monday + Thursday NFL): their results aren't asked
   for until the day after the last game. The card names them, so they don't look forgotten. */
function unfinished(L, today){
  today = today || etDate();
  const slates = norm(L).slates;
  return Object.entries(slates).map(([key, r])=>({key, rec: r, end: lastDay(r, slates)}))
    .filter(({rec: r, end})=>(r.site==='DK' || r.site==='FD') && !r.sbOnly && !r.skipAll && r.date < today && end >= today
      && Object.values(r.contests||{}).some(c=>!c.extra && !c.result && !c.skip))
    .sort((a, b)=>a.end < b.end ? -1 : a.end > b.end ? 1 : 0);
}
/* SaberSim tab: showdown slates (DK/FD, the day after the games, up to DUE_DAYS) that still lack any of the five files
   kept per slate: contest standings, the initial entries file, SaberSim projections, SaberSim pool, and the entries
   file with the SaberSim lineups you played. Standings and entries are the same records the Picker ledger uses. */
const SB_FILES = ['entries'].concat(SB_KINDS);
// a slate you didn't play (added on the SaberSim tab) needs no entries file: names come from the SaberSim projections
const sbFilesFor = r => r && r.sbOnly ? ['sb_proj','sb_pool'] : SB_FILES;
/* A slate you didn't play, for the SaberSim tab: no entries file, standings + SaberSim pool and projections only. */
function createSbSlate(o){
  const key = createSlate(o), L = load(), r = L.slates[key];
  if(r && !r.sbOnly && !Object.keys(r.contests||{}).length && !(r.files||{}).entries){ L.slates[key] = {...r, sbOnly: true, updatedAt: Date.now()}; save(L); }
  return key;
}
function sbDueList(L, today){
  today = today || etDate();
  const out = [];
  for(const [key, r] of Object.entries(norm(L).slates)){
    if((r.site!=='DK' && r.site!=='FD') || formatOf(r)!=='showdown' || !(r.date < today) || r.date < addDays(today, -DUE_DAYS) || r.skipAll) continue;
    // a slate you didn't play has only DK lobby contests ("extras"): those are its contests, while DK still has results
    const own = Object.values(r.contests||{}).filter(c=>r.sbOnly || !c.extra);
    const open = own.filter(c=>!c.result && !c.skip && c.id!=='unknown' && !(c.extra && r.date < addDays(today, -10)));
    const missing = r.sbSkip ? [] : sbFilesFor(r).filter(k=>!(r.files||{})[k]);
    if(open.length || missing.length || !own.length) out.push({key, rec:r, open, missing});
  }
  return out.sort((a,b)=>a.rec.date<b.rec.date?-1:1);
}

// ---------- bytes ----------
async function sha(bytes){ const h = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)); return [...h.slice(0,16)].map(b=>b.toString(16).padStart(2,'0')).join(''); }
async function gz(bytes){ return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()); }
async function ungz(bytes){ return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); }
function b64(bytes){ let s = ''; for(let i=0;i<bytes.length;i+=0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i+0x8000)); return btoa(s); }
function unb64(s){ const bin = atob(s), out = new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) out[i] = bin.charCodeAt(i); return out; }
async function unzipFirstCsv(buf){
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1; for(let i=buf.length-22; i>=Math.max(0, buf.length-65557); i--) if(dv.getUint32(i,true)===0x06054b50){ eocd=i; break; }
  if(eocd<0) throw new Error('Not a ZIP file.');
  let p = dv.getUint32(eocd+16,true); const n = dv.getUint16(eocd+10,true);
  for(let k=0;k<n;k++){
    if(dv.getUint32(p,true)!==0x02014b50) break;
    const method = dv.getUint16(p+10,true), csize = dv.getUint32(p+20,true), nl = dv.getUint16(p+28,true), xl = dv.getUint16(p+30,true), cl = dv.getUint16(p+32,true), lho = dv.getUint32(p+42,true);
    const name = new TextDecoder().decode(buf.subarray(p+46, p+46+nl));
    p += 46+nl+xl+cl;
    if(!/\.csv$/i.test(name)) continue;
    const start = lho + 30 + dv.getUint16(lho+26,true) + dv.getUint16(lho+28,true), data = buf.subarray(start, start+csize);
    if(method===0) return {name, text: new TextDecoder().decode(data)};
    if(method===8) return {name, text: await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text()};
    throw new Error('Unsupported ZIP compression in '+name);
  }
  throw new Error('No CSV inside the ZIP.');
}

// ---------- file picker ----------
/* Opens the file chooser. The input stays in the page until a file is chosen: on iPhone a chooser whose
   input was only held by a button that got redrawn (sync repaints the card while Files is open) is
   thrown away, so the pick silently did nothing and had to be repeated. */
let pickIn = null;
function pickFiles(accept, multiple, cb){
  if(pickIn) pickIn.remove();
  const i = pickIn = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = !!multiple;
  i.style.cssText = 'position:fixed;left:-9999px;width:1px;height:1px;opacity:0';
  i.addEventListener('change', ()=>{ const files = [...i.files]; if(pickIn===i) pickIn = null; i.remove(); cb(files); });
  document.body.appendChild(i); i.click();
}

// ---------- local store ----------
const load = () => norm(LS.get(KEY, null));
function save(L, quiet){
  if(!LS.set(KEY, L)) throw new Error('This browser is out of storage for the ledger index.');
  markDue();
  if(hasDOM) root.dispatchEvent(new CustomEvent('ledger-change'));
  if(!quiet) schedule(3000);
}
let dbp = null;
function db(){ return dbp ||= new Promise((res, rej)=>{ const q = indexedDB.open('dfsLedger', 1); q.onupgradeneeded = ()=>q.result.createObjectStore('files'); q.onsuccess = ()=>res(q.result); q.onerror = ()=>rej(q.error); }); }
async function idb(mode, f){ const d = await db(); return new Promise((res, rej)=>{ const t = d.transaction('files', mode), s = t.objectStore('files'), q = f(s); t.oncomplete = ()=>res(q && q.result); t.onerror = ()=>rej(t.error); t.onabort = ()=>rej(t.error || new Error('Storage full?')); }); }
const idbPut = (h, v) => idb('readwrite', s=>s.put(v, h));
const idbGet = h => idb('readonly', s=>s.get(h));
const idbDel = h => idb('readwrite', s=>s.delete(h));
const idbKeys = () => idb('readonly', s=>s.getAllKeys());

async function storeBytes(name, bytes){
  const hash = await sha(bytes);
  if(!load().files[hash] && !(await idbGet(hash))) await idbPut(hash, {gz: await gz(bytes), name});
  return {name, hash, size: bytes.length, at: Date.now()};
}
const enc = t => new TextEncoder().encode(t);

// ---------- recording (called by the Picker) ----------
/* opts: {site, sport, poolName, poolText, projName, projText, entName, entText, ent (parsed), rules}. Returns the slate key. */
async function recordSlate(o){
  const meta = slateMeta({site: o.site || (o.ent && o.ent.site) || 'DK', sport: o.sport, entText: o.entText, entName: o.entName, poolName: o.poolName, today: o.today});
  const contests = contestsFrom(o.ent);
  const add = {};
  if(o.poolText) add.pool = await storeBytes(o.poolName||'pool.csv', enc(o.poolText));
  if(o.svText) add.sv_pool = await storeBytes(o.svName||'savant-pool.csv', enc(o.svText));
  if(o.projText) add.proj = await storeBytes(o.projName||'projections.csv', enc(o.projText));
  if(o.entText) add.entries = await storeBytes(o.entName||'entries.csv', enc(o.entText));
  const L = load(), key = findKey(L, meta, contests, add.pool && add.pool.hash), old = L.slates[key], now = Date.now();
  const r = old ? {...old, files:{...old.files}, contests:{...old.contests}} : {key, ...meta, createdAt: now, files:{}, contests:{}};
  let changed = !old;
  // the entries file pins down the date and matchup better than a file name does
  if(old && meta.games.length && (r.date!==meta.date || r.label!==meta.label)){ r.date = meta.date; r.label = meta.label; r.games = meta.games; changed = true; }
  if(old && meta.later && r.date===meta.date && JSON.stringify(meta.later)!==JSON.stringify(r.later)){ r.later = meta.later; changed = true; }
  for(const [k, f] of Object.entries(add)) if(!r.files[k] || r.files[k].hash!==f.hash){ r.files[k] = f; changed = true; }
  if(Object.keys(contests).length){
    const next = {};
    for(const [id, c] of Object.entries(contests)){ const p = r.contests[id]; const same = p && p.name===c.name && p.fee===c.fee && p.entries.join()===c.entries.join();
      next[id] = same ? p : {...c, result: p ? p.result||null : null, skip: p ? p.skip||0 : 0, at: now}; if(!same) changed = true; }
    for(const [id, c] of Object.entries(r.contests)) if(c.extra && !next[id]) next[id] = c; // contests you didn't enter stay
    if(Object.keys(r.contests).some(id=>!next[id])) changed = true;
    r.contests = next;
  }
  if(meta.sport && r.sport!==meta.sport){ r.sport = meta.sport; changed = true; }
  const fmt = o.ent && (o.ent.slots||[]).length ? (isShowdown(o.ent) ? 'showdown' : 'classic') : o.pool && o.pool.capIdx!=null ? (o.pool.capIdx===0 || /^(CPT|CAPTAIN|MVP|STAR|PRO)\b/i.test(String((o.pool.slots||[])[0]||'').trim()) ? 'showdown' : 'classic') : null;
  if(fmt && r.format!==fmt){ r.format = fmt; changed = true; }
  if(o.entText){ const lk = lockTimes(o.entText, o.entName); if(lk && r.locks!==lk){ r.locks = lk; changed = true; } }
  if(o.rules && JSON.stringify(o.rules)!==JSON.stringify(r.rules||null)){ r.rules = o.rules; changed = true; }
  if(!changed) return key;
  r.updatedAt = now; L.slates[key] = r; delete L.deleted[key];
  save(L);
  return key;
}
async function attachFile(key, kind, name, text, rules){
  const L0 = load(); if(!L0.slates[key]) return;
  const f = await storeBytes(name, enc(text));
  const L = load(), r = L.slates[key]; if(!r) return;
  if(r.files[kind] && r.files[kind].hash===f.hash && JSON.stringify(rules||r.rules||null)===JSON.stringify(r.rules||null)) return;
  L.slates[key] = {...r, files:{...r.files, [kind]: f}, rules: rules || r.rules, updatedAt: Date.now()};
  save(L);
}

/* Add a contest standings file. target {key, cid} when chosen from a row; otherwise matched by the
   contest ID in the file name, then by your entry IDs. Returns a message. o.auto (results folder): a contest that
   already has its results is left alone ({ok, skip}). */
async function addResult(file, target, o={}){
  const P = root.DupeCore && root.DupeCore.parseCSV; if(!P) throw new Error('Reload the page and try again.');
  const nm = /contest-(\d+-\d+)/i.exec(file.name) || /(\d{6,})/.exec(file.name); // FanDuel Contest-<slate>-<contest>.csv
  const have = {ok: true, skip: true, msg: file.name+': already in the ledger.'};
  if(o.auto && nm && Object.values(load().slates).some(r=>((r.contests||{})[nm[1]]||{}).result)) return have; // no need to read it
  const bytes = new Uint8Array(await file.arrayBuffer());
  const zip = bytes[0]===0x50 && bytes[1]===0x4b;
  const notResults = m => Object.assign(new Error(m), {notResults: true});
  let text; try{ text = zip ? (await unzipFirstCsv(bytes)).text : new TextDecoder().decode(bytes); }catch(e){ throw /^No CSV/.test(e.message) ? notResults(e.message) : e; }
  const info = standingsInfo(text, P);
  if(!info) throw notResults(file.name+' is not a contest standings / results file (Rank, EntryId, …, Lineup).');
  const ids = info.ids;
  let L = load(), hit = null;
  const overlap = c => c.entries.filter(e=>ids.has(e)).length;
  // a slate saved without its entries file: add the contest from the standings (ID from the file name, your entries by your DK name)
  const newContest = async key => {
    const mine = info.byUser.get(myName()) || [];
    const cid = nm ? nm[1] : 'f'+(await sha(bytes)).slice(0,10);
    return {key, cid, make: {id: cid, name: 'Contest '+cid, fee: '', entries: mine, result: null, skip: 0, at: Date.now(), fromStandings: true}};
  };
  if(target && !target.cid){ if(!L.slates[target.key]) throw new Error('That slate is gone from the ledger.');
    const pm = await playerMatch(L.slates[target.key], info.players);
    if(pm!==null && pm < 0.5) throw new Error(`${file.name} doesn't look like this slate: most of its players aren't in the slate's projections.`);
    hit = await newContest(target.key); }
  else if(target){ const r = L.slates[target.key], c = r && r.contests[target.cid]; if(!c) throw new Error('That slate is gone from the ledger.');
    if(ids.size && c.entries.length && !overlap(c)) throw new Error(`None of your ${c.entries.length} entries in ${c.name||'this contest'} are in ${file.name}. Is it the right contest?`);
    hit = {key: target.key, cid: target.cid}; }
  else {
    const all = [];
    for(const [k, r] of Object.entries(L.slates)) for(const c of Object.values(r.contests||{})) all.push({key:k, cid:c.id, c});
    const byName = nm && all.find(x=>x.cid===nm[1]);
    if(byName && (!ids.size || !byName.c.entries.length || overlap(byName.c))) hit = byName;
    else { let best = null, bn = 0; for(const x of all){ const n = overlap(x.c); if(n>bn){ bn=n; best=x; } } hit = best; }
    if(!hit){ // a due slate with no contests whose projections hold this file's players
      let bk = null, bs = 0.5;
      for(const d of dueList(L)) if(d.noContests){ const m = await playerMatch(d.rec, info.players); if(m!==null && m > bs){ bs = m; bk = d.key; } }
      if(bk) hit = await newContest(bk);
    }
    if(!hit) return {ok:false, msg: `${file.name}: no saved slate has this contest. Use "Start a slate from standings" in the Contest ledger box to log it.`};
  }
  if(o.auto && ((L.slates[hit.key].contests||{})[hit.cid]||{}).result) return have;
  const f = await storeBytes(file.name, bytes);
  L = load(); const r = L.slates[hit.key]; if(!r) throw new Error('That slate is gone from the ledger.');
  const c = (r.contests||{})[hit.cid] || hit.make;
  const rows = ids.size;
  L.slates[hit.key] = {...r, contests:{...r.contests, [hit.cid]: {...c, result: {...f, entries: rows}, skip: 0}}, updatedAt: Date.now()};
  delete L.deleted[hit.key];
  save(L);
  return {ok:true, msg: `Added results for ${c.name || 'contest '+hit.cid} (${r.label}, ${rows.toLocaleString()} entries).`};
}
/* Several results files at once: each finds its own contest. One bad file doesn't stop the rest. */
async function addResults(files, onStep){
  const added = [], bad = [];
  for(const [i, f] of files.entries()){ if(onStep) onStep(`Reading ${i+1} of ${files.length}: ${f.name}…`);
    try{ const r = await addResult(f); (r.ok ? added : bad).push(r.msg); }catch(e){ bad.push(e.message.includes(f.name) ? e.message : f.name+': '+e.message); } }
  const names = added.map(m=>m.replace(/^Added results for /, '').replace(/\.$/, '')).join(' · ');
  return {ok: added.length, bad: bad.length, msg: [added.length && `Added ${added.length} of ${files.length}: ${names}.`, bad.length && `${bad.length} not added: ${bad.join(' ')}`].filter(Boolean).join(' ')};
}
/* The contest "Get next" opens: the first one waiting that wasn't opened in the last 12 hours (or since "start over"),
   your own contests before the extra ones. due = dueList rows as shown. */
const OPEN_FOR = 12*3600e3;
function nextResult(due, now, since=0){
  const list = due.flatMap(d=>d.open.map(c=>({key: d.key, rec: d.rec, c, url: /^\d+$/.test(c.id) ? dkLink(c.id) : fdParts(c.id) ? fdLink(c.id) : ''}))).filter(x=>x.url);
  list.sort((a, b)=>!!a.c.extra - !!b.c.extra); // stable: keeps the order on screen
  const left = list.filter(x=>!(x.c.opened > Math.max(now - OPEN_FOR, since)));
  return {next: left[0] || null, left: left.length, total: list.length};
}
/* Share of a standings file's players found in the slate's projections file (null when it can't be told). */
async function playerMatch(r, players){
  if(!players || !players.size || !r.files || !r.files.proj) return null;
  let text; try{ text = new TextDecoder().decode(await fileBytes(r.files.proj)); }catch(e){ return null; }
  const P = root.DupeCore.parseCSV(text), h = (P[0]||[]).map(x=>String(x).trim().toLowerCase()), i = h.indexOf('name');
  if(i<0) return null;
  const names = new Set(P.slice(1).map(x=>normPlayer(x[i])).filter(Boolean));
  let n = 0; for(const p of players) if(names.has(p)) n++;
  return n/players.size;
}
/* Slates saved without their entries file: look for it among the entries files on this device and in the
   sync repo (Slate Locks keeps them 4 / 7 days), match it to the slate's pool, and fill in the contests. */
let backfilling = null; const tried = new Set();
function backfill(){
  if(backfilling) return backfilling;
  backfilling = (async()=>{
    const PC = root.PickerCore; if(!PC || !PC.matchSavedEntries) return 0;
    const today = etDate(), todo = Object.entries(load().slates).filter(([k, r])=>!Object.keys(r.contests||{}).length && r.files && r.files.pool && !tried.has(k) && r.date >= addDays(today, -DUE_DAYS));
    if(!todo.length) return 0;
    let files = LS.get('entryFiles', []) || [];
    try{ if(root.EntrySync && root.EntrySync.configured()) files = files.concat(await root.EntrySync.remoteFiles(files.map(x=>x.text), 40)); }catch(e){ console.warn('ledger backfill:', e.message); }
    let n = 0;
    for(const [k, r] of todo){
      tried.add(k);
      let pool; try{ pool = PC.parsePool(new TextDecoder().decode(await fileBytes(r.files.pool))); }catch(e){ continue; }
      const m = PC.matchSavedEntries(pool, files); if(!m) continue;
      const meta = slateMeta({site: m.ent.site, sport: r.sport, entText: m.file.text, entName: m.file.name, poolName: r.files.pool.name});
      const f = await storeBytes(m.file.name, enc(m.file.text));
      const L = load(), cur = L.slates[k]; if(!cur || Object.keys(cur.contests||{}).length) continue;
      const contests = {}; for(const [id, c] of Object.entries(contestsFrom(m.ent))) contests[id] = {...c, result: null, skip: 0, at: Date.now()};
      L.slates[k] = {...cur, site: m.ent.site, ...(meta.games.length ? {date: meta.date, label: meta.label, games: meta.games} : {}), files: {...cur.files, entries: f}, contests, updatedAt: Date.now()};
      save(L); n++;
    }
    return n;
  })().finally(()=>{ backfilling = null; });
  return backfilling;
}
/* Every DraftKings entries file added on Slate Locks becomes a ledger slate once its games are over, so the
   next morning asks for its standings and Sim Savant sets even when the slate never went through the Picker.
   Showdown and classic (classic files were passed over before PR 58 and are looked at again once).
   Looks at the entries files on this device and in the sync repo (Slate Locks keeps them 4 / 7 days).
   A file whose contests are already on a slate only adds the contests that slate lacks. A file is looked at once
   after its games (localStorage "ledgerSeenEntries", hash -> time); a slate you deleted isn't brought back. */
let importing = null, importedAt = 0;
const isShowdown = ent => (ent.slots||[]).some(x=>/^(CPT|CAPTAIN|MVP|STAR|PRO)\b/i.test(String(x).trim())); // FanDuel: "MVP - 1.5X Points", NBA "STAR - 1.5X Points"
/* Before PR 58 only showdown files were taken, and every other file was marked as looked at. Once, those
   marks move to "ledgerSeenPre": a file marked there is looked at again only if it's a classic slate, so no
   showdown slate you deleted comes back. */
function seenMigrate(seen){
  if(LS.get('ledgerClassicV', 0) >= 1) return seen;
  LS.set('ledgerSeenPre', Object.assign(LS.get('ledgerSeenPre', {}) || {}, seen)); LS.set('ledgerSeenEntries', {}); LS.set('ledgerClassicV', 1);
  return {};
}
/* Once per device: FanDuel slates were first (PR 68) only results links, with a "Done with this slate" button
   that hid the slate. They're asked for in full now, so that hide is undone, and the FD files are looked at again. */
const FD_FULL = Date.parse('2026-12-03T17:00:00Z');
function fdMigrate(){
  if(LS.get('ledgerFdV', 0) >= 1) return;
  const L = load(); let n = 0;
  for(const r of Object.values(L.slates)) if(r.site==='FD' && r.skipAll && r.skipAll < FD_FULL){ delete r.skipAll; r.updatedAt = Date.now(); n++; }
  if(n) save(L);
  LS.set('ledgerFdV', 1);
}
function importEntries(){
  if(importing) return importing;
  importing = (async()=>{
    const PC = root.PickerCore; if(!PC || !PC.parseEntries) return 0;
    importedAt = Date.now();
    const today = etDate(), seen = seenMigrate(LS.get('ledgerSeenEntries', {}) || {}), pre = LS.get('ledgerSeenPre', {}) || {};
    // FanDuel files were passed over before; "ledgerSeenFD" has every file looked at since they're taken too
    const seenFD = LS.get('ledgerFdV', 0) >= 1 ? LS.get('ledgerSeenFD', {}) || {} : {}, done = h => seen[h] && seenFD[h];
    fdMigrate();
    for(const h of Object.keys(seen)) if(seen[h] < Date.now()-30*86400e3) delete seen[h];
    for(const h of Object.keys(seenFD)) if(seenFD[h] < Date.now()-30*86400e3) delete seenFD[h];
    for(const h of Object.keys(pre)) if(pre[h] < Date.now()-30*86400e3) delete pre[h];
    LS.set('ledgerSeenPre', pre);
    const local = LS.get('entryFiles', []) || [], files = [];
    for(const f of local) if(f && f.text){ const hash = await sha(enc(f.text)); if(!done(hash)) files.push({...f, hash}); }
    try{ if(root.EntrySync && root.EntrySync.configured()) for(const f of await root.EntrySync.remoteFiles(local.map(x=>x.text), 40, Object.keys(seen).filter(done))) if(!files.some(x=>x.hash===f.hash)) files.push(f); }
    catch(e){ console.warn('ledger import:', e.message); }
    files.sort((a,b)=>(a.at||0)-(b.at||0));
    let n = 0;
    for(const f of files){
      let ent = null; try{ ent = PC.parseEntries(f.text); }catch(e){}
      const site = ent && ent.site==='FD' ? 'FD' : 'DK';
      if(site==='DK' && seen[f.hash]){ seenFD[f.hash] = Date.now(); continue; } // looked at before
      const mark = () => { seen[f.hash] = seenFD[f.hash] = Date.now(); };
      const contests = ent ? contestsFrom(ent) : {}; delete contests.unknown;
      if(site==='FD') for(const id of Object.keys(contests)) if(!fdParts(id)) delete contests[id];
      const ids = Object.keys(contests);
      const fmt = ids.length && isShowdown(ent) ? 'showdown' : 'classic';
      // looked at before classic slates were taken: only classic slates are new
      if(!ids.length || (site==='DK' && pre[f.hash] && fmt==='showdown')){ mark(); continue; }
      const sport = PC.detectSport(f.name, {slots: ent.slots}, ent);
      const meta = slateMeta({site, sport, entText: f.text, entName: f.name, today: etDate(new Date(f.at || Date.now()))});
      if(meta.date >= today) continue; // games not over yet: look again tomorrow
      mark();
      if(meta.date < addDays(today, -DUE_DAYS)) continue;
      const L = load(), now = Date.now();
      let key = Object.keys(L.slates).find(k=>Object.keys(L.slates[k].contests||{}).some(id=>contests[id]));
      if(!key){ key = [meta.date, site, sport, meta.label].join('|');
        const del = L.deleted[key];
        if(del && !(fmt==='classic' && del >= AUTO_DROP[0] && del <= AUTO_DROP[1])) continue; // you deleted it
        if(del){ delete L.deleted[key]; save(L); } // removed by the showdown-only cleanup: bring it back
      }
      const old = L.slates[key];
      const r = old ? {...old, files:{...old.files}, contests:{...old.contests}} : {key, ...meta, site, sport, format: fmt, createdAt: now, files:{}, contests:{}, fromLocks: true};
      if(!r.format) r.format = fmt;
      const add = ids.filter(id=>!r.contests[id]);
      if(old && !add.length){ // FanDuel showdown files were taken for classic before (the "MVP - 1.5X Points" slot)
        if(site==='FD' && old.fromLocks && old.format!==fmt){ const L3 = load(); if(L3.slates[key]){ L3.slates[key] = {...L3.slates[key], format: fmt, updatedAt: now}; save(L3); } }
        continue; }
      for(const id of add) r.contests[id] = {...contests[id], result: null, skip: old && old.skipAll ? now : 0, at: now};
      if(!r.files.entries) r.files.entries = await storeBytes(f.name || 'entries.csv', enc(f.text));
      const L2 = load(); if(old ? !L2.slates[key] : L2.slates[key]){ delete seen[f.hash]; delete seenFD[f.hash]; continue; } // changed meanwhile: next run
      r.updatedAt = now; L2.slates[key] = r; save(L2); n++;
    }
    LS.set('ledgerSeenEntries', seen); LS.set('ledgerSeenFD', seenFD);
    return n;
  })().catch(e=>{ console.warn('ledger import:', e.message); return 0; }).finally(()=>{ importing = null; });
  return importing;
}
/* ---------- extra contests (DraftKings contests you didn't enter, from the saved public lobby) ----------
   Every top tournament in the slate's draft group (person, 2026-12-12): guaranteed, entry fee EXTRA_MIN_FEE ($3) to
   EXTRA_MAX_FEE ($100), total prizes of at least EXTRA_MIN_PRIZE ($5,000), not cash-style, biggest prize pool first.
   group = {c: {id: [name, fee, size, entered, maxPerUser, prize, guaranteed]}}; mine = contest IDs already on the slate. */
const feeNum = f => { const x = parseFloat(String(f||'').replace(/[^0-9.]/g,'')); return isFinite(x) ? x : 0; };
/* Cash-style contests (a big share of the field wins a flat prize: Boosters, double ups, 50/50s, multipliers) aren't
   GPPs, so they're never picked as extras. Extras also need an entry fee of at least EXTRA_MIN_FEE (person, 2026-12-08:
   cheaper contests can't be joined). */
const CASH_RE = /booster|double[\s-]*up|triple[\s-]*up|quadruple|quintuple|50\s*\/\s*50|fifty|multiplier|\b\d+(\.\d+)?x\b|\bcash\b/i;
const isCash = name => CASH_RE.test(String(name||''));
const extraOk = c => !isCash(c.name) && feeNum(c.fee) >= EXTRA_MIN_FEE;
function pickExtras(group, mine, fees, n=EXTRA_N){
  if(!(n > 0)) return [];
  const have = new Set((mine||[]).map(String));
  return Object.entries((group && group.c) || {}).map(([id, a])=>({id, name: a[0], fee: +a[1]||0, size: +a[2]||0, max: +a[4]||1, prize: +a[5]||0, guar: !!a[6]}))
    .filter(c=>!have.has(c.id) && c.guar && extraOk(c) && c.fee <= EXTRA_MAX_FEE && c.prize >= EXTRA_MIN_PRIZE && c.size >= 20)
    .sort((a,b)=>b.prize-a.prize || b.size-a.size || (a.id < b.id ? -1 : 1)).slice(0, n);
}
const lobbyDays = new Map();
function lobbyDay(day){
  if(!lobbyDays.has(day)) lobbyDays.set(day, fetch(LOBBY+day+'.json', {cache:'no-cache'}).then(r=>r.ok ? r.json() : r.status===404 ? {dg:{}} : null).catch(()=>null));
  return lobbyDays.get(day);
}
let extrasRun = null;
function addExtras(today){
  if(extrasRun || typeof fetch!=='function') return extrasRun || Promise.resolve(0);
  extrasRun = (async ()=>{
    today = today || etDate(); let n = 0;
    const todo = Object.entries(load().slates).filter(([, r])=>r.site==='DK' && (!r.extrasAt || (r.extrasV||1) < EXTRA_V) && !r.skipAll && r.date < today && r.date >= addDays(today, -EXTRA_DAYS)
      && (r.dg || Object.values(r.contests||{}).some(c=>!c.extra && /^\d+$/.test(c.id))));
    for(const [key, r] of todo){
      const mine = Object.values(r.contests).filter(c=>!c.extra).map(c=>c.id), kept = Object.values(r.contests).filter(c=>c.extra).map(c=>c.id);
      let group = null, missing = false;
      for(const day of [r.date, addDays(r.date, -1), addDays(r.date, 1)]){ const d = await lobbyDay(day); if(!d){ missing = true; continue; }
        group = (r.dg && d.dg && d.dg[r.dg]) || Object.values(d.dg||{}).find(g=>mine.some(id=>g.c && g.c[id])); if(group) break; }
      if(!group && missing) continue; // couldn't read the saved lobby: try again later
      const picks = group ? pickExtras(group, [...mine, ...kept], Object.values(r.contests).filter(c=>!c.extra).map(c=>c.fee), EXTRA_N) : [];
      const L = load(), cur = L.slates[key]; if(!cur || (cur.extrasAt && (cur.extrasV||1) >= EXTRA_V)) continue;
      const now = Date.now(), contests = {...cur.contests};
      for(const c of picks) if(!contests[c.id]) contests[c.id] = {id: c.id, name: c.name, fee: '$'+c.fee, entries: [], result: null, skip: 0, at: now, extra: {size: c.size, max: c.max, prize: c.prize}};
      L.slates[key] = {...cur, contests, extrasAt: now, extrasV: EXTRA_V, updatedAt: now}; save(L); n += picks.length;
    }
    return n;
  })().catch(e=>{ console.warn('ledger extras:', e.message); return 0; }).finally(()=>{ extrasRun = null; });
  return extrasRun;
}
/* Extras added before the cash-style and $3 rules: drop them (results too: they aren't evaluated), and let slates
   still in the asking window pick replacements. Your own contests are never touched. */
function pruneExtras(today){
  today = today || etDate(); const L = load(); let n = 0;
  for(const [key, r] of Object.entries(L.slates)){
    const bad = Object.entries(r.contests||{}).filter(([, c])=>c.extra && !extraOk(c)); if(!bad.length) continue;
    const contests = {...r.contests}; for(const [id] of bad) delete contests[id];
    L.slates[key] = {...r, contests, ...(r.date >= addDays(today, -EXTRA_DAYS) ? {extrasAt: 0} : {}), updatedAt: Date.now()}; n += bad.length;
  }
  if(n) save(L);
  return n;
}
function skipExtras(key){ const L = load(), r = L.slates[key]; if(!r) return; const now = Date.now(), contests = {...r.contests};
  for(const [id, c] of Object.entries(contests)) if(c.extra && !c.result && !c.skip) contests[id] = {...c, skip: now};
  L.slates[key] = {...r, contests, updatedAt: now}; save(L); }
/* On pages with the Picker core (Slate Locks, Picker): match Picker slates to their entries files, then add the rest. */
function catchUp(){ return backfill().then(()=>importEntries()).then(n=>{ const p = pruneExtras(); return addExtras().then(x=>relabelFD().then(async m=>{ m += await fillLater(); if(n || m || x || p) paint(); return n; })); }); }
/* A slate that wasn't saved from the Picker, started by hand (from its standings files). */
function createSlate({date, sport, label, site}){
  date = /^\d{4}-\d{2}-\d{2}$/.test(date||'') ? date : addDays(etDate(), -1);
  site = site || 'DK'; sport = soc().norm(sport); label = String(label||'').trim().toUpperCase().replace(/\s*@\s*/g,'@') || 'Slate';
  const L = load(), key = [date, site, sport, label].join('|'), now = Date.now();
  if(!L.slates[key]) L.slates[key] = {key, date, site, sport, label, games: /@/.test(label) ? [label] : [], createdAt: now, files:{}, contests:{}, manual: true, updatedAt: now};
  delete L.deleted[key]; save(L);
  return key;
}
/* Add a pool, projections or entries file to a saved slate (e.g. re-exported from Sim Savant afterwards).
   An entries file also fills in contest names, fees and your entry IDs. */
const sbc = () => root.SaberSimCore;
/* An older Sim Savant pool sorted by Top 1% (Top 1% column filled, no Savant Score column): never saved as a Savant
   pool, so it can't reach the Savant Score backtest. Savant Score exports leave Top 1% empty. */
function isTop1Pool(t){ const S = root.SsScoreCore; if(S && S.isTop1Pool) return S.isTop1Pool(t);
  const rows = root.DupeCore.parseCSV(String(t||'').split(/\r?\n/).slice(0, 201).join('\n')), h = (rows[0]||[]).map(x=>String(x).trim());
  if(h.some(x=>/savant\s*score/i.test(x))) return false; const j = h.findIndex(x=>/^top\s*1\s*%/i.test(x)); if(j<0) return false;
  const d = rows.slice(1).filter(r=>r.some(c=>String(c).trim()!=='')); return d.length>0 && d.filter(r=>{ const v = String(r[j]==null?'':r[j]).replace(/[%,\s]/g,''); return v!=='' && !isNaN(v); }).length >= d.length/2; }
const KIND_CHECK = {sb_pool: t=>!sbc() || sbc().isPool(t), sb_proj: t=>!sbc() || sbc().isProj(t), sb_played: t=>!!setEntryIds(t) || (!!sbc() && sbc().isPool(t)), pool: t=>/Top\s*1\s*%/i.test(t.slice(0,3000)), sv_pool0: t=>KIND_CHECK.sv_pool(t), sv_bal: t=>KIND_CHECK.sv_pool(t), sv_pool: t=>{ const h = t.split(/\r?\n/)[0]||''; return (/savant\s*score/i.test(h) || (/(^|,)\s*proj/i.test(h) && /iterscore|top\s*1\s*%/i.test(h))) && !isTop1Pool(t); }, proj: t=>/\bOwn\b/i.test(t.split(/\r?\n/)[0]||''), entries: t=>/entry[\s_]*id/i.test(t.split(/\r?\n/)[0]||'')};
async function addSlateFile(key, kind, file){
  const text = await soc().readText(file);
  if(KIND_CHECK[kind] && !KIND_CHECK[kind](text)) throw new Error(`${file.name} doesn't look like a ${({pool:'Sim Savant lineup pool (Top 1% column)', proj:'Sim Savant projections file (Own columns)', entries:'DraftKings entries file (Entry ID column)', sb_pool:'SaberSim lineup pool export', sb_proj:'SaberSim projections export (DFS ID, My Own)', sb_played:'SaberSim lineups export (pool format) or entries file with lineups filled in', sv_pool:'Sim Savant lineup pool export (sorted by Savant Score)', sv_pool0:'Sim Savant lineup pool export (sorted by Savant Score)', sv_bal:'Sim Savant lineup pool export (sorted by Savant Score)'})[kind]}.`);
  const f = await storeBytes(file.name, enc(text));
  const L = load(), r = L.slates[key]; if(!r) throw new Error('That slate is gone from the ledger.');
  const out = {...r, files:{...r.files, [kind]: f}, updatedAt: Date.now()};
  if(kind==='entries' && root.PickerCore){
    const ent = root.PickerCore.parseEntries(text), cs = {...(out.contests||{})};
    for(const [id, c] of Object.entries(contestsFrom(ent))){ const p = cs[id];
      cs[id] = p ? {...p, name: c.name || p.name, fee: c.fee || p.fee, entries: c.entries.length ? c.entries : p.entries, fromStandings: false, at: Date.now()} : {...c, result: null, skip: 0, at: Date.now()}; }
    out.contests = cs; if(ent.site) out.site = ent.site;
    const meta = slateMeta({site: out.site, sport: out.sport, entText: text, entName: file.name});
    if(meta.games.length){ out.date = meta.date; out.label = meta.label; out.games = meta.games; }
  }
  L.slates[key] = out; save(L);
  return `${(r.files||{})[kind] ? 'Replaced the' : 'Added'} ${KINDS[kind].toLowerCase()} ${(r.files||{})[kind] ? 'on' : 'to'} ${out.label}.`;
}
/* Add a Sim Savant set to a slate. kind: one of SETS, or null to tell it from the file name.
   The file must be a DraftKings upload / entries file holding your entry IDs on that slate. */
async function addSet(key, kind, file){
  const text = await soc().readText(file);
  kind = kind || setKind(file.name);
  if(!kind) throw new Error(`Couldn't tell which Sim Savant set ${file.name} is from its name. Use that set's button.`);
  const ids = setEntryIds(text);
  if(!ids) throw new Error(`${file.name} isn't a DraftKings upload file (Entry ID column with lineups).`);
  const L0 = load(), r0 = L0.slates[key]; if(!r0) throw new Error('That slate is gone from the ledger.');
  const mine = new Set(Object.values(r0.contests||{}).flatMap(c=>c.entries||[]));
  // entry IDs the slate doesn't know yet (entries added after its entries file was saved) are taken when the
  // set's contest IDs are on the slate, and added to those contests
  const byContest = setContestIds(text), known = Object.keys(r0.contests||{});
  const extra = {}; for(const [e, c] of byContest) if(ids.has(e) && !mine.has(e) && known.includes(c)) (extra[c] ||= []).push(e);
  if(mine.size && ![...ids].some(i=>mine.has(i)) && !Object.keys(extra).length) throw new Error(`None of the entry IDs or contest IDs in ${file.name} are on ${r0.label}. Is it the right slate?`);
  const f = await storeBytes(file.name, enc(text));
  const L = load(), r = L.slates[key]; if(!r) throw new Error('That slate is gone from the ledger.');
  const had = (r.files||{})[kind];
  const contests = {...r.contests}; for(const [c, es] of Object.entries(extra)) if(contests[c]) contests[c] = {...contests[c], entries: [...new Set([...(contests[c].entries||[]), ...es])], at: Date.now()};
  L.slates[key] = {...r, contests, files:{...r.files, [kind]: f}, updatedAt: Date.now()}; save(L);
  return `${had ? 'Replaced' : 'Added'} ${KINDS[kind]} ${had ? 'on' : 'to'} ${r.label}.`;
}
// entry IDs of the filled lineups in a DraftKings or FanDuel upload file (null when it isn't one); FD player cells
// are '<slate>-<player>' or '<slate>-<player>:<name>'
function setEntryIds(text){
  const rows = String(text).split(/\r?\n/), h = (rows[0]||'').split(',').map(x=>x.trim().toLowerCase().replace(/"/g,''));
  const i = h.findIndex(x=>/^entry[\s_]*id$/.test(x)); if(i<0) return null;
  // lineup cells only: stop at the blank column before DraftKings' / FanDuel's instructions and player list
  let end = h.findIndex((x,j)=>j>i && (!x || /instructions/.test(x))); if(end<0) end = h.length;
  const ids = new Set(); for(const line of rows.slice(1)){ const c = line.split(','); const v = String(c[i]||'').replace(/"/g,'').trim(); if(/^\d+$/.test(v) && c.some((x,j)=>j>i && j<end && !/contest|fee/.test(h[j]||'') && /^\d{5,}$|^\d+-\d+(:|$)|\(\d{5,}\)$/.test(String(x).replace(/"/g,'').trim()))) ids.add(v); }
  return ids.size ? ids : null;
}
// entry ID -> contest ID for every row of an upload file that has both
function setContestIds(text){
  const P = root.DupeCore && root.DupeCore.parseCSV, rows = P ? P(String(text)) : String(text).split(/\r?\n/).map(l=>l.split(",").map(x=>x.replace(/"/g,""))), h = (rows[0]||[]).map(x=>String(x).trim().toLowerCase());
  const i = h.findIndex(x=>/^entry[\s_]*id$/.test(x)), j = h.findIndex(x=>/^contest[\s_]*id$/.test(x)), out = new Map();
  if(i<0 || j<0) return out;
  for(const c of rows.slice(1)){ const e = String(c[i]||'').trim(), k = String(c[j]||'').trim(); if(e && k) out.set(e, k); }
  return out;
}
/* A dropped file named like a Sim Savant set: find its slate by your entry IDs. null when it isn't one. */
/* Sim Savant names its set files arbitrarily, so a set is never taken from its name alone: files wait in
   `pending` with a "which set?" dropdown on their slate (pre-chosen when the name happens to say it). */
let pending = []; // [{key, file, kind}]
function queueSets(key, files){
  for(const f of files){ pending = pending.filter(p=>!(p.key===key && p.file.name===f.name && p.file.size===f.size)); pending.push({key, file: f, kind: setKind(f.name) || ''}); }
  paint();
}
/* A dropped DraftKings upload file: if its entry IDs are on a slate from an earlier day that still lacks sets
   (or the name says it's a set), queue it there. null when it isn't one (then it's an entries file for the Picker). */
async function addSetAuto(file){
  const ids = setEntryIds(await soc().readText(file)); if(!ids) return null;
  let best = null, bn = 0;
  for(const [k, r] of Object.entries(load().slates)){ let n = 0; for(const c of Object.values(r.contests||{})) for(const e of c.entries||[]) if(ids.has(e)) n++; if(n > bn || (n===bn && n && r.date > best[1].date)){ bn = n; best = [k, r]; } }
  const named = !!setKind(file.name);
  if(ssPaused()) return named ? {ok:false, msg:`${file.name}: Sim Savant is paused, so its sets aren't saved (turn it on in the Contest ledger box).`} : null;
  if(!best){ return named ? {ok:false, msg:`${file.name}: no saved slate has these entry IDs, so the Sim Savant set wasn't added.`} : null; }
  const r = best[1], missing = SETS.some(([k])=>!(r.files||{})[k]);
  if(!named && !(r.date < etDate() && missing)) return null; // today's entries file: the Picker uses it
  queueSets(best[0], [file]);
  return {ok:true, msg:`${file.name}: choose which Sim Savant set it is under ${r.label} in the Contest ledger box, then Save sets.`};
}
async function savePending(key){
  const mine = pending.filter(p=>p.key===key), msgs = []; let bad = false;
  const kinds = mine.map(p=>p.kind).filter(Boolean);
  if(kinds.length !== new Set(kinds).size){ say('Two files are set to the same Sim Savant set. Pick a different set for one of them.', true); return; }
  for(const p of mine){ if(!p.kind) continue;
    try{ msgs.push(await addSet(key, p.kind, p.file)); pending = pending.filter(x=>x!==p); }catch(err){ msgs.push(err.message); bad = true; } }
  const left = pending.filter(p=>p.key===key).length;
  if(left) msgs.push(`${left} file${left===1?'':'s'} still need${left===1?'s':''} a set chosen.`);
  say(msgs.join(' ') || 'Choose a set for each file.', bad || !!left);
}
/* SaberSim files for any saved slates: each file goes to the slate whose entries file lists its player IDs (DraftKings
   and FanDuel IDs are unique to a slate). Slates closest to the date in the file name are checked first. */
const idCache = new Map(); // entries file hash -> Set of player IDs
async function slatePlayerIds(r){
  // the entries file's player list, else (a slate you didn't play) the SaberSim projections or pool already on it
  const fs = r.files||{}, f = fs.entries || fs.sb_proj || fs.sb_pool; if(!f) return null;
  if(!idCache.has(f.hash)){ let ids = null; try{ const t = new TextDecoder().decode(await fileBytes(f)); ids = f===fs.entries ? new Set(root.PickerCore.parseEntries(t).idName.keys()) : sbc().fileIds(t); }catch(e){}
    idCache.set(f.hash, ids); }
  return idCache.get(f.hash);
}
const pad2 = x => String(x).padStart(2, '0');
// date in a file name: 2026-12-10, or SaberSim's 12-6-2026 / 12-10-2026
function nameDate(name){ const n = String(name||''); let m = /(20\d\d)-(\d\d)-(\d\d)/.exec(n); if(m) return m[1]+'-'+m[2]+'-'+m[3];
  m = /(?:^|[^\d])(\d{1,2})-(\d{1,2})-(20\d\d)/.exec(n); return m ? m[3]+'-'+pad2(m[1])+'-'+pad2(m[2]) : null; }
/* What a SaberSim file's name says about its slate: site, sport, date, start time ("100pm" -> "13:00") and the game
   (projections exports: NFL_2026-12-10-815pm_DK_SHOWDOWN_MIN--NE.csv, NBA_..._SAS-vs-BOS.csv; first team = away). */
function nameSlate(name){
  const n = String(name||''), site = /(^|[_\-\s])fd([_\-\s.]|$)|fanduel/i.test(n) ? 'FD' : /(^|[_\-\s])dk([_\-\s.]|$)|draftkings/i.test(n) ? 'DK' : '';
  const sp = /(?:^|[_\-\s])(nfl|nba|nhl|mlb|wnba|cfb|cbb|pga|soc|soccer|epl|mls|ucl|uel|mma)(?=[_\-\s.]|$)/i.exec(n), t = /(?:^|[_\-\s])(\d{1,2})(\d\d)?\s*(am|pm)(?=[_\-\s.(]|$)/i.exec(n);
  let time = null; if(t){ let h = +t[1] % 12; if(/pm/i.test(t[3])) h += 12; time = pad2(h)+':'+(t[2]||'00'); }
  const g = /_([A-Z]{2,4})(?:--|-vs-|-at-|-@-|@)([A-Z]{2,4})(?=[_.\s(]|$)/.exec(n);
  return {site, sport: sp ? soc().norm(sp[1]) : '', date: nameDate(n), time, label: g ? g[1]+'@'+g[2] : ''};
}
const timeLabel = hm => { const [h, m] = hm.split(':').map(Number); return (h%12||12)+':'+pad2(m)+(h<12 ? ' AM' : ' PM'); };
/* DraftKings slate of a SaberSim file nobody saved yet: the saved lobby for that day (contest-data branch) lists its
   showdown draft groups; DK's public draftables API says which one holds these player IDs, and its game. */
const DK_DG = 'https://api.draftkings.com/draftgroups/v1/draftgroups/';
async function dkSlateOf(ids, info){
  if(typeof fetch!=='function' || !info.date) return null;
  const want = [...ids].filter(x=>/^\d+$/.test(x)).slice(0, 60); if(want.length < 5) return null;
  for(const day of [info.date, addDays(info.date, -1), addDays(info.date, 1)]){
    const d = await lobbyDay(day); if(!d) continue;
    const et = ms => new Intl.DateTimeFormat('en-GB', {timeZone:'America/New_York', hour:'2-digit', minute:'2-digit', hour12:false}).format(new Date(ms));
    const gs = Object.entries(d.dg||{}).filter(([, g])=>/showdown|single game|captain/i.test(g.type||'') && (!info.sport || g.sport===info.sport))
      .sort((a, b)=>(info.time && et(a[1].start)===info.time ? 0 : 1) - (info.time && et(b[1].start)===info.time ? 0 : 1));
    for(const [dg] of gs.slice(0, 12)){
      try{ const r = await fetch(DK_DG+dg+'/draftables'); if(!r.ok) continue; const j = await r.json();
        const have = new Set((j.draftables||[]).map(x=>String(x.draftableId))); if(want.filter(x=>have.has(x)).length < want.length*0.8) continue;
        const c = (j.competitions||[])[0], away = c && c.awayTeam && c.awayTeam.abbreviation, home = c && c.homeTeam && c.homeTeam.abbreviation;
        return {dg, label: away && home ? away+'@'+home : '', sport: (d.dg[dg]||{}).sport || info.sport};
      }catch(e){}
    }
  }
  return null;
}
/* A SaberSim pool or projections file that matches no saved slate starts one (a slate you didn't play, like "Add a
   slate you didn't play"): date, site, sport and game from the file name, or for DraftKings from the saved lobby +
   DK's draftables (which also links the slate's draft group, so its big contests are offered for standings).
   Returns the new slate's key, or null when the file name doesn't say enough. */
async function startSbSlate(file, text, ids, fd){
  const info = nameSlate(file.name), site = fd ? 'FD' : 'DK';
  if(!info.date || !info.sport) return null;
  let label = info.label, dg = null, sport = info.sport;
  if(site==='DK'){ const k = await dkSlateOf(ids, info).catch(()=>null); if(k){ dg = k.dg; if(k.label) label = k.label; sport = k.sport || sport; } }
  // projections: Team / Opp of the first player (order unknown, so only when the name gave nothing)
  if(!label && sbc().isProj(text)){ try{ const rows = root.DupeCore ? root.DupeCore.parseCSV(text) : null; const h = rows && rows[0].map(x=>String(x).trim());
    const iT = h ? h.indexOf('Team') : -1, iO = h ? h.indexOf('Opp') : -1; if(iT>=0 && iO>=0 && rows[1]) label = String(rows[1][iT]).trim()+'@'+String(rows[1][iO]).replace(/^@/,'').trim(); }catch(e){} }
  const auto = !label || !/@/.test(label);
  if(auto) label = sport+' '+(info.time ? timeLabel(info.time) : 'showdown');
  // never reuse a saved slate: two Sunday 1 PM showdowns without known games get "NFL 1:00 PM" and "NFL 1:00 PM #2"
  const base = String(label).toUpperCase(), taken = l => !!load().slates[[info.date, site, sport.toUpperCase(), l].join('|')];
  let k = 1; while(taken(k===1 ? base : base+' #'+k)) k++; label = k===1 ? base : base+' #'+k;
  const key = createSbSlate({date: info.date, site, sport, label});
  const L = load(), r = L.slates[key];
  if(r){ L.slates[key] = {...r, sbOnly: true, format: 'showdown', ...(dg ? {dg} : {}), ...(auto ? {sbAutoLabel: true} : {}), ...(info.time ? {sbTime: info.time} : {}), updatedAt: Date.now()}; save(L); }
  return key;
}
const SB_PLAYED_MAX = 1000;
const sbRowCount = t => { let n = 0; for(const l of String(t).split(/\r?\n/).slice(1)) if(l.replace(/[,\s"]/g,'')) n++; return n; };
/* A slate keeps the Savant Score pool you played from (sv_pool). The Savant Score page saves the pool you last used there
   on the slate (o.latest: always sv_pool, replacing the one before). Min salary 0 pools (sv_pool0) are no longer asked for
   (Dec 18: the default pool beat them in every backtest); older slates keep theirs. Files added by hand on older slates
   are still told apart by the lowest lineup salary: a lower minimum than the pool already there is the min-salary-0 one;
   a higher minimum makes the one already there min salary 0; the same minimum replaces it. */
function poolMinSal(text){
  const rows = root.DupeCore.parseCSV(String(text||'').split(/\r?\n/).slice(0, 20001).join('\n')), h = (rows[0]||[]).map(x=>String(x).trim()), j = h.findIndex(x=>/^salary$/i.test(x));
  if(j<0) return null; let m = Infinity; for(const r of rows.slice(1)){ const v = Number(String(r[j]==null?'':r[j]).replace(/[$,\s]/g,'')); if(String(r[j]||'').trim() && isFinite(v) && v < m) m = v; }
  return isFinite(m) ? m : null;
}
/* Balanced vs Maximum diversity (Dec 29, 2026): NBA showdowns were built with Maximum diversity until Dec 28 and with
   Balanced from BAL_FROM on. For the earlier slates a second pool, built again with Balanced, is kept next to the first
   one as sv_bal and never replaces it. balWanted = a slate that comparison can use (needs a Balanced pool or has one). */
const BAL_FROM = '2026-12-29';
const balWanted = r => !!r && String(r.sport||'').toUpperCase()==='NBA' && formatOf(r)==='showdown' && r.date < BAL_FROM && !!(r.files||{}).entries && !!(r.files||{}).sv_pool && Object.values(r.contests||{}).some(c=>c.result);
// each lineup of a pool file as one key (captain, then the rest in any order) -> its projection
function poolLineups(text){
  const rows = root.DupeCore.parseCSV(String(text||'')), h = (rows[0]||[]).map(x=>String(x).trim()), n = h.findIndex(x=>/^proj/i.test(x)), out = new Map(); if(n < 2) return out;
  for(const r of rows.slice(1)){ const c = r.slice(0, n).map(x=>String(x==null?'':x).trim()); if(c.some(x=>!x)) continue; out.set(c[0]+'|'+c.slice(1).sort().join(), Number(r[n])); }
  return out;
}
async function placeBalanced(key, file){
  const text = await soc().readText(file), r = load().slates[key]; if(!r) throw new Error('That slate is gone from the ledger.');
  if(isTop1Pool(text) || !KIND_CHECK.sv_bal(text)) throw new Error(`${file.name} doesn't look like a Sim Savant lineup pool export.`);
  if(!balWanted(r)) throw new Error(`${r.label} (${dayLabel(r.date)}) isn't one of the NBA showdowns that need a Balanced pool.`);
  const fs = r.files, h = await sha(enc(text));
  if(fs.sv_pool.hash===h || (fs.sv_pool0 && fs.sv_pool0.hash===h)) throw new Error(`${file.name} is the pool already saved on ${r.label}, not a new Balanced one.`);
  if(fs.sv_bal && fs.sv_bal.hash===h) return {kind:'sv_bal', same: true, msg: `${file.name} is already on ${r.label}.`};
  const ids = await slatePlayerIds(r), mine = poolLineups(text); if(!mine.size) throw new Error(`${file.name}: no lineups.`);
  if(ids && ids.size){ const seen = new Set(); for(const k of mine.keys()) for(const x of k.split(/[|,]/)) seen.add(x);
    let n = 0; for(const x of seen) if(ids.has(x)) n++; if(n/seen.size < 0.95) throw new Error(`${file.name} is from another slate: its players aren't on ${r.site} ${r.label}.`); }
  let warn = ''; try{ const old = poolLineups(new TextDecoder().decode(await fileBytes(fs.sv_pool))); let n = 0; for(const k of mine.keys()) if(old.has(k)) n++;
    if(n >= 0.95*mine.size && n >= 0.95*old.size) warn = ' It has almost the same lineups as the first pool. Was diversity set to Balanced?'; }catch(e){}
  return {kind:'sv_bal', warn: !!warn, msg: await addSlateFile(key, 'sv_bal', new File([text], file.name)) + warn};
}
function skipBalanced(key, on=true){ const L = load(), r = L.slates[key]; if(!r) return; L.slates[key] = {...r, balSkip: on ? Date.now() : 0, updatedAt: Date.now()}; save(L); }
async function placeSavant(key, file, o={}){
  const text = await soc().readText(file); if(isTop1Pool(text)) throw new Error(`${file.name} is a Top 1% pool (Top 1% column filled, no Savant Score column), not a Savant Score export, so it isn't saved for the Savant Score backtest.`); if(!KIND_CHECK.sv_pool(text)) throw new Error(`${file.name} doesn't look like a Sim Savant lineup pool export.`);
  const r = load().slates[key]; if(!r) throw new Error('That slate is gone from the ledger.');
  // a past slate opened again on the Savant Score page (to export a Balanced pool, say): its own pool stays
  if(o.latest && balWanted(r) && r.date < etDate()) return {kind:'sv_pool', same: true, kept: true, msg: `${r.label} keeps the pool it was played with.`};
  const fs = r.files||{}, mine = poolMinSal(text);
  const h = await sha(enc(text)); for(const k of ['sv_pool','sv_pool0']) if(fs[k] && fs[k].hash===h) return {kind: k, same: true, msg: `${file.name} is already on ${r.label}.`};
  const minOf = async f => { try{ return poolMinSal(new TextDecoder().decode(await fileBytes(f))); }catch(e){ return null; } };
  const cur = fs.sv_pool ? await minOf(fs.sv_pool) : null, zero = fs.sv_pool0 ? await minOf(fs.sv_pool0) : null;
  let kind = 'sv_pool', note = '';
  if(o.latest || r.svPre){} // the pool you last used on the Savant Score page (or the end-of-slate pool replacing it): always the slate's pool
  else if(mine!=null && zero!=null && mine <= zero) kind = 'sv_pool0';
  else if(mine!=null && cur!=null && mine < cur) kind = 'sv_pool0';
  else if(mine!=null && cur!=null && mine > cur && !fs.sv_pool0){ // the pool already there is the min-salary-0 one
    const L = load(), x = L.slates[key]; L.slates[key] = {...x, files:{...x.files, sv_pool0: x.files.sv_pool}, updatedAt: Date.now()}; save(L); note = ' (the earlier pool, lower salaries, is now the min salary 0 one)'; }
  const msg = await addSlateFile(key, kind, new File([text], file.name));
  // classic: a pool saved on the Savant Score page by the slate's day is pre-slate; the backtest wants the end-of-slate pool
  // (exported after the games, with every late swap's information), so the ledger keeps asking for it (svPre)
  if(kind==='sv_pool'){ const pre = !!o.latest && lateSwap(load().slates[key]) && etDate() <= r.date, L2 = load(), x = L2.slates[key];
    if(x && !!x.svPre!==pre){ L2.slates[key] = {...x, svPre: pre, updatedAt: Date.now()}; save(L2); } }
  return {kind, msg: msg + note + (mine!=null ? ` Lowest lineup salary ${mine.toLocaleString()}.` : '')};
}
/* Savant Score pools for saved slates, many at once: each file goes to the slate whose entries file lists (nearly) all
   its player IDs, nearest the date in the file name; a slate with standings wins a tie. Returns {ok, bad, msgs}. */
async function addSavantPools(files, onStep, o={}){ // o.balanced: Balanced diversity pools (placeBalanced)
  const PC = root.PickerCore; if(!PC || !root.DupeCore) throw new Error('Reload the page and try again.');
  const msgs = []; let ok = 0, bad = 0;
  for(let fi=0; fi<files.length; fi++){ const file = files[fi];
    if(onStep) onStep(`Matching ${file.name} (${fi+1} of ${files.length})…`);
    const text = await soc().readText(file);
    if(isTop1Pool(text)){ msgs.push(`${file.name}: a Top 1% pool, not a Savant Score export (skipped).`); bad++; continue; }
    if(!KIND_CHECK.sv_pool(text)){ msgs.push(`${file.name}: not a Sim Savant lineup pool export.`); bad++; continue; }
    const ids = new Set(); { const rows = root.DupeCore.parseCSV(text), h = (rows[0]||[]).map(x=>String(x).trim()); let n = h.findIndex(x=>/^proj/i.test(x)); if(n<0) n = 6;
      for(const r of rows.slice(1, 3001)) for(let j=0;j<n;j++){ const v = String(r[j]==null?'':r[j]).trim(); if(v) ids.add(v); } }
    if(!ids.size){ msgs.push(`${file.name}: no lineups.`); bad++; continue; }
    const day = nameDate(file.name), dist = r => day ? Math.abs(new Date(r.date+'T12:00Z') - new Date(day+'T12:00Z')) : 0;
    const hasRes = r => Object.values(r.contests||{}).some(c=>c.result);
    const cands = Object.entries(load().slates).filter(([, r])=>(r.files||{}).entries).sort((a,b)=>dist(a[1])-dist(b[1]) || (hasRes(b[1])?1:0)-(hasRes(a[1])?1:0) || (b[1].date > a[1].date ? 1 : -1));
    let hit = null;
    for(const [k, r] of cands){ const have = await slatePlayerIds(r); if(!have || !have.size) continue;
      let n = 0; for(const x of ids) if(have.has(x)) n++; if(n/ids.size >= 0.95){ hit = [k, r]; break; } }
    if(!hit){ msgs.push(`${file.name}: no saved slate's entries file has these players.`); bad++; continue; }
    if(o.balanced){ try{ const pl = await placeBalanced(hit[0], file); ok++; msgs.push(`${file.name} → ${dayLabel(hit[1].date)} ${hit[1].site} ${hit[1].label}${pl.same ? ' (already there)' : pl.warn ? ' (almost the same lineups as the first pool; was diversity set to Balanced?)' : ''}`); }
      catch(e){ msgs.push(/\.csv/i.test(e.message) ? e.message : `${file.name}: ${e.message}`); bad++; } continue; }
    try{ const pl = await placeSavant(hit[0], file); ok++; msgs.push(`${file.name} → ${dayLabel(hit[1].date)} ${hit[1].site} ${hit[1].label}${pl.kind==='sv_pool0' ? ' (min salary 0)' : ''}`); }
    catch(e){ msgs.push(`${file.name}: ${e.message}`); bad++; }
  }
  return {ok, bad, msgs};
}
async function addSaberSimFiles(files, onStep){
  const SBC = sbc(); if(!SBC || !root.PickerCore) throw new Error('Reload the page and try again.');
  const msgs = []; let ok = 0, bad = 0, started = 0;
  for(let fi=0; fi<files.length; fi++){ const file = files[fi];
    if(onStep) onStep(`Matching ${file.name} (${fi+1} of ${files.length})…`);
    // a pool-format export with only a few hundred lineups is the lineups you played (SaberSim exports the chosen
    // lineups with the same columns as the pool, which is 5,000)
    const text = await soc().readText(file), kind = SBC.isPool(text) ? (sbRowCount(text) <= SB_PLAYED_MAX ? 'sb_played' : 'sb_pool') : SBC.isProj(text) ? 'sb_proj' : null;
    if(!kind && /entry[\s_]*id/i.test(text.split(/\r?\n/)[0]||'')){
      // an entries file: with lineups filled in = the lineups SaberSim assigned (what you played), matched by entry IDs
      // (else contest IDs); empty = the initial entries file, which starts or updates its slate
      const eids = setEntryIds(text);
      if(!eids){ try{ msgs.push(await startFromEntries(file)); ok++; }catch(e){ msgs.push(e.message); bad++; } continue; }
      const cids = new Set(setContestIds(text).values()); let best = null, bn = 0;
      for(const [k, r] of Object.entries(load().slates)){ let n = 0;
        for(const [cid, c] of Object.entries(r.contests||{})){ if(cids.has(cid)) n += 0.5; for(const e of c.entries||[]) if(eids.has(e)) n++; }
        if(n > bn){ bn = n; best = [k, r]; } }
      if(!best){ msgs.push(`${file.name}: no saved slate has these entry or contest IDs. Add the slate's initial entries file first.`); bad++; continue; }
      try{ await addSlateFile(best[0], 'sb_played', file); ok++; msgs.push(`${file.name} → ${dayLabel(best[1].date)} ${best[1].site} ${best[1].label} (SaberSim lineups you played)`); }
      catch(e){ msgs.push(`${file.name}: ${e.message}`); bad++; }
      continue; }
    if(!kind){ msgs.push(`${file.name}: not a SaberSim lineup pool, projections export or entries file.`); bad++; continue; }
    let ids; try{ ids = SBC.fileIds(text); }catch(e){ msgs.push(`${file.name}: ${e.message}`); bad++; continue; }
    const fd = [...ids].slice(0, 20).some(x=>/-/.test(x)), day = nameDate(file.name);
    const dist = r => day ? Math.abs(new Date(r.date+'T12:00Z') - new Date(day+'T12:00Z')) : 0;
    const cands = Object.entries(load().slates).filter(([, r])=>((r.files||{}).entries || (r.sbOnly && ((r.files||{}).sb_proj || (r.files||{}).sb_pool))) && (r.site==='FD')===fd).sort((a,b)=>dist(a[1])-dist(b[1]) || (b[1].date > a[1].date ? 1 : -1));
    let hit = null;
    for(const [k, r] of cands){ const have = await slatePlayerIds(r); if(!have || !have.size) continue;
      let n = 0; for(const x of ids) if(have.has(x)) n++;
      // a slate you didn't play knows only its pool or projections: the pool's players are a subset of the
      // projections' (which list everyone), so either file covering the other counts
      const of = r.sbOnly && !(r.files||{}).entries ? Math.min(ids.size, have.size) : ids.size;
      if(n/of >= 0.95){ hit = [k, r]; break; } }
    if(!hit && kind!=='sb_played'){ // no saved slate: start one you didn't play from the file itself
      let key = null; try{ key = await startSbSlate(file, text, ids, fd); }catch(e){ console.warn('ledger sb start:', e); }
      if(key){ const r0 = load().slates[key]; hit = [key, r0]; started++;
        msgs.push(`${file.name}: no saved slate had these players, so it started ${dayLabel(r0.date)} ${r0.site} ${r0.label} (a slate you didn't play)${r0.dg ? '; its DraftKings contests are listed for standings' : ''}.`); } }
    if(!hit){ msgs.push(`${file.name}: no saved slate's entries file has these players, and the file name doesn't give the date and sport to start one. Add that slate's DraftKings or FanDuel entries file first, or use "Add a slate you didn't play".`); bad++; continue; }
    // a slate started from a pool before its game was known takes the game from a projections file name
    if(hit[1].sbAutoLabel && kind==='sb_proj'){ const nl = nameSlate(file.name).label; if(nl){ const L = load(), cur = L.slates[hit[0]]; if(cur){ L.slates[hit[0]] = {...cur, label: nl, games: [nl], sbAutoLabel: false, updatedAt: Date.now()}; save(L); hit = [hit[0], L.slates[hit[0]]]; } } }
    try{ await addSlateFile(hit[0], kind, file); ok++; msgs.push(`${file.name} → ${dayLabel(hit[1].date)} ${hit[1].site} ${hit[1].label} (${kind==='sb_played' ? 'SaberSim lineups you played' : KINDS[kind].toLowerCase()})`); }
    catch(e){ msgs.push(`${file.name}: ${e.message}`); bad++; }
  }
  // slates just started from a DraftKings file: list their big contests for standings now (DK keeps results 10 days)
  if(started){ try{ if(extrasRun) await extrasRun; await addExtras(); }catch(e){} }
  return {ok, bad, msgs};
}
function skipSaberSim(key, on=true){ const L = load(), r = L.slates[key]; if(!r) return; L.slates[key] = {...r, sbSkip: on ? Date.now() : 0, updatedAt: Date.now()}; save(L); }
function skipSets(key, on=true){ const L = load(), r = L.slates[key]; if(!r) return; L.slates[key] = {...r, setsSkip: on ? Date.now() : 0, updatedAt: Date.now()}; save(L); }
/* Start (or update) a slate from a DraftKings / FanDuel entries file, for slates never loaded on the Picker:
   date and matchup from the file's Game Info (FanDuel: the date in the file name), sport from the file name or
   contest names, contests and your entry IDs from the rows. It then asks for standings, pool, projections and
   the Sim Savant sets like any other slate. */
async function startFromEntries(file){
  const PC = root.PickerCore; if(!PC) throw new Error('Reload the page and try again.');
  const text = await soc().readText(file); let ent;
  try{ ent = PC.parseEntries(text); }catch(e){ throw new Error(file.name+': '+e.message); }
  if(!ent.entries.length) throw new Error(file.name+' has no entries in it.');
  const sport = PC.detectSport(file.name, {slots: ent.slots}, ent);
  const key = await recordSlate({site: ent.site, sport, entName: file.name, entText: text, ent, today: addDays(etDate(), -1)});
  const r = load().slates[key], n = Object.keys(r.contests||{}).length;
  return `Saved ${r.label} (${dayLabel(r.date)}, ${r.site}${r.sport?' '+r.sport:''}): ${n} contest${n===1?'':'s'}, ${ent.entries.length} entries.`+(r.site!=='DK' ? ' Add its pool and projections under Show all slates.' : r.date < etDate() ? ' Add its standings, pool, projections and Sim Savant sets above.' : ' It will ask for the results the day after the games.');
}
// Backtest's "Add Savant Score pools" list: Skip takes a slate off that list without adding pools (on=false brings it back)
function skipSavant(key, on=true){ const L = load(), r = L.slates[key]; if(!r) return; L.slates[key] = {...r, svSkip: on ? Date.now() : 0, updatedAt: Date.now()}; save(L); }
function skipSlate(key){ const L = load(), r = L.slates[key]; if(!r) return; L.slates[key] = {...r, skipAll: Date.now(), updatedAt: Date.now()}; save(L); }
function skipContest(key, cid, on=true){ const L = load(), r = L.slates[key]; if(!r || !r.contests[cid]) return;
  r.contests[cid] = {...r.contests[cid], skip: on ? Date.now() : 0}; r.updatedAt = Date.now(); save(L); }
function removeSlate(key){ const L = load(); delete L.slates[key]; L.deleted[key] = Date.now(); save(L); }

/* Files downloaded from the sync repo stay in this browser's Cache Storage, so a backtest reads saved slates locally
   instead of downloading every pool and standings file again each visit. Files are named by their content hash, so a
   cached copy is never out of date. Best effort: no Cache Storage, full storage or a bad copy = download as before. */
const FILE_CACHE = 'dfsLedgerFiles', fileUrl = h => '/ledger-file-cache/'+h;
async function cacheGet(h){ try{ if(!root.caches) return null; const r = await (await root.caches.open(FILE_CACHE)).match(fileUrl(h)); return r ? new Uint8Array(await r.arrayBuffer()) : null; }catch(e){ return null; } }
async function cachePut(h, gzBytes){ try{ if(root.caches) await (await root.caches.open(FILE_CACHE)).put(fileUrl(h), new Response(gzBytes)); }catch(e){} }
async function cacheDel(h){ try{ if(root.caches) await (await root.caches.open(FILE_CACHE)).delete(fileUrl(h)); }catch(e){} }
async function fileBytes(f){
  const local = await idbGet(f.hash).catch(()=>null);
  if(local) return ungz(local.gz);
  const hit = await cacheGet(f.hash);
  if(hit){ try{ return await ungz(hit); }catch(e){ await cacheDel(f.hash); } }
  const c = syncCfg(); if(!c) throw new Error('That file is on your other device. Turn on sync to fetch it.');
  const r = await gh(contentsPath(c.repo, `ledger/files/${f.hash}.gz`), {raw:true});
  const gzBytes = new Uint8Array(await r.arrayBuffer()), bytes = await ungz(gzBytes);
  cachePut(f.hash, gzBytes); // not awaited: the backtest doesn't wait on the write
  return bytes;
}
async function download(f){
  const bytes = await fileBytes(f);
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes])); a.download = f.name;
  document.body.appendChild(a); a.click(); setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}

// ---------- GitHub sync (same private repo + token as Dupe Checker History) ----------
const syncCfg = () => { const c = LS.get('dupeSync', null); return c && c.token && c.repo ? c : null; };
class GHError extends Error { constructor(status, msg){ super(msg); this.status = status; } }
async function gh(path, {method='GET', body, raw}={}){
  const c = syncCfg(); let r;
  try{ r = await fetch(API+path, {method, cache:'no-store', body: body ? JSON.stringify(body) : undefined,
    headers: {Authorization: 'Bearer '+c.token, Accept: raw ? 'application/vnd.github.raw' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(body ? {'Content-Type':'application/json'} : {})}}); }
  catch(e){ throw new GHError(0, 'No connection to GitHub.'); }
  if(r.ok) return r;
  let m = ''; try{ m = (await r.json()).message || ''; }catch(e){}
  if(r.status===401) throw new GHError(401, 'GitHub rejected the sync token. Set up sync again on Dupe Checker, History.');
  throw new GHError(r.status, `GitHub ${r.status}${m ? ': '+m : ''}`);
}
const contentsPath = (repo, p) => `/repos/${repo}/contents/${p.split('/').map(encodeURIComponent).join('/')}`;
async function readIndex(repo){
  let r; try{ r = await gh(contentsPath(repo, INDEX)); }catch(e){ if(e.status===404) return {sha:null, data:null}; throw e; }
  const j = await r.json();
  const bytes = j.encoding==='base64' && j.content ? unb64(j.content.replace(/\s/g,'')) : new Uint8Array(await (await gh(`/repos/${repo}/git/blobs/${j.sha}`, {raw:true})).arrayBuffer());
  const data = JSON.parse(new TextDecoder().decode(await ungz(bytes)));
  if(data.format!==FORMAT) throw new Error('The sync repo holds something else at '+INDEX+'.');
  if(data.version > VERSION) throw new Error('Another device has a newer version of this page. Reload to update.');
  return {sha: j.sha, data};
}
const putFile = (repo, p, bytes, message, sha) => gh(contentsPath(repo, p), {method:'PUT', body:{message, content: b64(bytes), ...(sha ? {sha} : {})}});
const referenced = L => { const s = new Set(); for(const r of Object.values(L.slates)){ for(const f of Object.values(r.files||{})) if(f) s.add(f.hash); for(const c of Object.values(r.contests||{})) if(c.result) s.add(c.result.hash); } return s; };

let syncState = {text:'', bad:false}, running = null, again = false, timer = null;
async function once(repo){
  const {sha, data: remote} = await readIndex(repo);
  let L = merge(load(), remote); save(L, true);
  const need = referenced(L), keys = await idbKeys().catch(()=>[]);
  const up = keys.filter(h=>need.has(h) && !L.files[h]);
  let n = 0;
  for(const h of up){
    syncState = {text:`Uploading ledger files (${++n} of ${up.length})…`, bad:false}; paint();
    const v = await idbGet(h); if(!v) continue;
    try{ await putFile(repo, `ledger/files/${h}.gz`, v.gz, `Ledger file ${v.name}`); }
    catch(e){ if(e.status!==422) throw e; } // already there
    L = load(); L.files[h] = v.gz.length; save(L, true);
  }
  L = load();
  if(!remote || canon(L)!==canon(remote)){
    const out = {format: FORMAT, version: VERSION, updatedAt: Date.now(), ...L};
    try{ await putFile(repo, INDEX, await gz(enc(JSON.stringify(out))), `Ledger: ${Object.keys(L.slates).length} slates`, sha); }
    catch(e){ if(e.status===409 || (e.status===422 && !sha)) return 'conflict'; throw e; }
  }
  // local copies that are safely in the repo, or no longer referenced by any slate, can go
  // (re-read: a file added while this sync ran is referenced now and must stay)
  const cur = load(), still = referenced(cur);
  for(const h of keys) if(cur.files[h] || !still.has(h)) await idbDel(h).catch(()=>{});
  return 'ok';
}
function syncNow(){
  const c = syncCfg(); if(!c) return Promise.resolve(null);
  if(running){ again = true; return running; }
  running = (async()=>{
    try{
      let r; for(let i=0;i<4;i++){ r = await once(c.repo); if(r!=='conflict') break; }
      if(r==='conflict') throw new Error('Other devices kept writing at the same time; will try again shortly.');
      LS.set('ledgerSync', {at: Date.now()}); if(hasDOM) root.dispatchEvent(new CustomEvent('ledger-synced')); syncState = {text:`Synced at ${timeStr(Date.now())}.`, bad:false};
    }catch(e){ console.error(e); syncState = {text:'Ledger sync failed: '+e.message+' Everything is kept on this device until it works.', bad:true}; if(e.status!==401) schedule(90e3); }
    finally{ running = null; paint(); if(again){ again = false; schedule(1500); } }
  })();
  return running;
}
function schedule(ms){ if(!hasDOM || !syncCfg()) return; clearTimeout(timer); timer = setTimeout(syncNow, ms); }

// ---------- Picker tab badge (every page) ----------
function markDue(){
  if(!hasDOM) return;
  const d = dueList(load()), n = d.reduce((s,x)=>s+(x.noContests ? 1 : x.open.length)+(x.setsMissing.length ? 1 : 0)+(x.svWant ? 1 : 0), 0);
  // the Picker tab opens the Savant Score Picker; its "Contest ledger" link (data-ledger) leads on to the ledger
  document.querySelectorAll('a[data-ledger]').forEach(a=>{ a.classList.toggle('due', n>0); a.textContent = 'Contest ledger'+(n ? ` (${n} due)` : ''); });
  document.querySelectorAll('.apptabs a[href="ss-score.html"]').forEach(a=>{ a.classList.toggle('due', n>0); a.title = n ? `Add finished contest results${ssPaused() ? '' : ' and Sim Savant sets'} (${n})` : ''; });
}

// ---------- ledger card on the Picker ----------
let box = null, showAll = false, showNew = false, note = {text:'', bad:false};
// due-window view, per device (localStorage "ledgerView"): open/collapsed and the sport, DK/FD and Showdown/Classic filters
const view = () => ({open: true, sport: '', site: '', fmt: '', ...LS.get('ledgerView', {})});
const setView = o => { LS.set('ledgerView', {...view(), ...o}); paint(); };
const NO_SPORT = 'OTHER'; // slates saved without a sport
const sportKey = r => r.sport || NO_SPORT;
const filtered = v => !!(v.sport || v.site || v.fmt);
const passes = (r, v) => (!v.sport || sportKey(r)===v.sport) && (!v.site || r.site===v.site) && (!v.fmt || formatOf(r)===v.fmt);
// sports in the ledger, the main three first; a picked sport stays listed so it can always be turned off
function sportsIn(recs, picked){
  const main = ['NFL','NBA','NHL'], rank = s => s===NO_SPORT ? 99 : main.includes(s) ? main.indexOf(s) : 50;
  return [...new Set(recs.map(sportKey).concat(picked || []))].sort((a,b)=>rank(a)-rank(b) || (a<b ? -1 : 1));
}
function filterBar(v, sports){
  const b = (k, val, label) => `<button class="sm chip${v[k]===val?' on':''}" data-lgf="${k}|${esc(val)}" aria-pressed="${v[k]===val}">${esc(label)}</button>`;
  const sp = sports.length > 1 || v.sport ? `<span class="lggrp lgsport">${b('sport','','All sports')}${sports.map(s=>b('sport', s, s===NO_SPORT ? 'Other' : s)).join('')}</span>` : '';
  return `<div class="row lgfilt">${sp}<span class="lggrp">${b('site','','All sites')}${b('site','DK','DK')}${b('site','FD','FD')}</span><span class="lggrp">${b('fmt','','All types')}${b('fmt','showdown','Showdown')}${b('fmt','classic','Classic')}</span></div>`;
}
function mount(el){ box = el; root.addEventListener('ledger-change', ()=>paint()); paint();
  if(root.ResultsFolder) root.ResultsFolder.start({paint, say, add: f=>addResult(f, null, {auto: true}),
    sig: ()=>Object.values(load().slates).reduce((n, r)=>n+1+Object.keys(r.contests||{}).length, 0)}); }
function say(text, bad){ note = {text, bad}; paint(); }
const dkLink = cid => `https://www.draftkings.com/contest/exportfullstandingscsv/${encodeURIComponent(cid)}`;
function contestRow(key, c, due){
  const st = c.result ? `<span class="good">✓ ${esc(kb(c.result.size))}</span> <a href="#" data-dl="${esc(key)}|r|${esc(c.id)}">download</a>`
    : c.skip ? `<span class="muted">skipped</span> <a href="#" data-unskip="${esc(key)}|${esc(c.id)}">undo</a>` : '';
  const acts = c.result || c.skip ? '' : `<button class="sm${due?' primary':''}" data-add="${esc(key)}|${esc(c.id)}">Add results</button>${/^\d+$/.test(c.id) ? ` <a class="small" href="${dkLink(c.id)}" target="_blank" rel="noopener" data-fdopen="${esc(key)}|${esc(c.id)}">${c.opened ? 'Get from DK ✓' : 'Get from DK'}</a>` : fdParts(c.id) ? ` <a class="small" href="${fdLink(c.id)}" target="_blank" rel="noopener" data-fdopen="${esc(key)}|${esc(c.id)}">${c.opened ? 'Open on FanDuel ✓' : 'Open on FanDuel'}</a>` : ''} <button class="sm" data-skip="${esc(key)}|${esc(c.id)}">Skip</button>`;
  const who = c.extra ? `not entered · ${(c.extra.size||0).toLocaleString()} spots${c.extra.max===1 ? ' · single entry' : c.extra.max ? ' · max '+c.extra.max : ''}` : `${c.entries.length} ${c.entries.length===1?'entry':'entries'}`;
  return `<div class="lgc"><div class="lgn"><span>${esc(c.name || 'Contest '+c.id)}</span> <span class="muted tiny">${esc(c.fee)}${c.fee?' · ':''}${esc(who)}</span></div><div class="row">${st}${acts}</div></div>`;
}
function openedContest(key, cid){ const L = load(), r = L.slates[key]; if(!r || !r.contests[cid]) return;
  r.contests[cid] = {...r.contests[cid], opened: Date.now()}; r.updatedAt = Date.now(); save(L); }
// the steps that cover every waiting contest at once: get the next file, add all files, watch a folder
function toolsRow(due){
  const n = nextResult(due, Date.now(), LS.get('ledgerRestart', 0)), x = n.next;
  const get = x ? `<a class="lgnext" href="${x.url}" target="_blank" rel="noopener" data-fdopen="${esc(x.key)}|${esc(x.c.id)}">Get next</a>`
    : n.total ? `<button class="lgnext" id="lgAgain">Start over</button>` : '';
  const line = x ? `<b>${esc(x.rec.site)} ${esc(titleOf(x.rec))}</b> · ${esc(x.c.name || 'Contest '+x.c.id)}` : 'You opened every contest here.';
  const sub = x ? `${n.left} left to get${x.rec.site==='FD' ? ' · opens on FanDuel, download the results there' : ''}` : `${n.total} still waiting for ${n.total===1 ? 'its file' : 'their files'}`;
  return `<div class="lgtools">${n.total ? `<div class="lgget">${get}<div class="lgwhat"><div>${line}</div><div class="muted tiny">${sub}</div></div></div>` : ''}
    <div class="lgfold"><button class="sm" id="lgMany">Add all files</button> <span class="muted tiny">Pick every results file at once. Each one finds its contest.</span></div>
    ${folderHtml()}${noteHtml()}</div>`;
}
const noteHtml = () => note.text ? `<div class="msg ${note.bad?'warn':'good'}" style="margin-top:2px">${esc(note.text)}</div>` : '';
const folderHtml = () => root.ResultsFolder ? root.ResultsFolder.html(esc) : '';
function pendingRows(key){
  const mine = pending.map((p,i)=>({p,i})).filter(x=>x.p.key===key);
  if(!mine.length) return '';
  const r = load().slates[key], classic = formatOf(r)==='classic';
  const opts = cur => `<option value="">Which set?</option>`+SETS.filter(([k])=>!classic || k!=='ss_rec' || k===cur).map(([k, name])=>[k, classic && k==='ss_cov' ? 'Coverage' : name]).map(([k, name])=>`<option value="${k}"${k===cur?' selected':''}>${esc(name)}</option>`).join('');
  return `<div class="lgpend">${mine.map(({p,i})=>`<div class="row" style="gap:6px;margin-top:4px"><span class="tiny" style="flex:1 1 140px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(p.file.name)}">${esc(p.file.name)}</span>
      <select data-pk="${i}" style="font:inherit;font-size:13px;padding:4px 6px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink);max-width:100%">${opts(p.kind)}</select><a href="#" class="small" data-pdrop="${i}">remove</a></div>`).join('')}
    <div class="row" style="margin-top:6px"><button class="sm primary" data-psave="${esc(key)}">Save sets</button></div></div>`;
}
function setsRow(key, r, due){
  const has = k => !!(r.files||{})[k], classic = formatOf(r)==='classic';
  // classic: Coverage + the five Diversified sets; "Coverage + rec dupes" only shows if one was saved before
  const ask = askSets(r);
  const core = SETS.filter(([k])=>ask.includes(k)).map(x=>classic && x[0]==='ss_cov' ? ['ss_cov','Coverage','Coverage'] : x);
  const extra = SETS.filter(([k])=>!ask.includes(k) && (!classic || k!=='ss_rec' || has(k)));
  const have = core.filter(([k])=>has(k)).length, extraHave = extra.filter(([k])=>has(k)).length, coreDone = have === core.length;
  const chip = ([k, name, short]) => has(k)
    ? `<span class="chipw"><button class="sm chip ok" data-set="${esc(key)}|${k}" title="${esc(name)}: ${esc(r.files[k].name)}. Tap to replace it with a newer file.">✓ ${esc(short)}</button><a href="#" class="chipdl" data-dl="${esc(key)}|f|${k}" title="Download ${esc(name)}" aria-label="Download ${esc(name)}">↓</a></span>`
    : `<button class="sm chip" data-set="${esc(key)}|${k}" title="Add ${esc(name)}">+ ${esc(short)}</button>`;
  const anyMissing = core.concat(extra).some(([k])=>!has(k));
  return `<div class="lgc"><div class="lgn"><span>Sim Savant sets</span> <span class="muted tiny">${classic ? 'classic · ' : ''}${have} of ${core.length}${extraHave ? ' · +'+extraHave+' more' : ''}${r.setsSkip && !coreDone ? ' · skipped' : ''}${have || extraHave ? ' · tap a ✓ set to replace it, ↓ to download' : ''}</span></div></div>
    <div class="row" style="gap:4px">${core.map(chip).join('')}</div>
    ${extra.length ? `<details class="lgmore"${extraHave ? ' open' : ''}><summary class="tiny muted">More sets (optional)</summary><div class="row" style="gap:4px;margin-top:4px">${extra.map(chip).join('')}</div></details>` : ''}
    ${pendingRows(key)}
    <div class="row" style="margin-top:4px">${anyMissing ? `<button class="sm${due && !coreDone && !pending.some(p=>p.key===key)?' primary':''}" data-sets="${esc(key)}">Add several</button>` : ''}${due && !coreDone ? `<button class="sm" data-skipsets="${esc(key)}">Skip sets</button>` : ''}${r.setsSkip && !coreDone ? `<a href="#" class="small" data-unskipsets="${esc(key)}">ask again</a>` : ''}</div>`;
}
// Savant Score pools: a min salary 0 pool is only wanted on 1-2 game slates; 3+ game slates take the default pool alone
const slateGames = r => ((r && r.games) || []).length || Number((/(\d+)\s+games/i.exec((r && r.label) || '') || [])[1]) || 0;
// Dec 18: min salary 0 pools are no longer wanted on any slate (the default pool beat them in every backtest), so every
// slate takes one Savant pool: the one you last used on the Savant Score page (saved there automatically).
const ZERO_POOL = false;
const needsZeroPool = r => ZERO_POOL && slateGames(r) < 3;
const savantPoolHint = r => lateSwap(r||{})
  ? (r && r.svPre ? 'Pre-slate Savant pool saved. After the games, export the end-of-slate pool and tap Savant pool (or load it on the Savant Score page) to replace it'
    : r && (r.files||{}).sv_pool ? 'End-of-slate Savant pool saved' : 'Late-swap slate: add the Savant pool exported after the games (end of slate)')
  : r && (r.files||{}).sv_pool ? 'Savant pool saved (the one you last used on the Savant Score page)' : '1 Savant pool: the Savant Score page saves the one you use';
function filesRow(key, r, standings){
  const one = !needsZeroPool(r), kinds = (ssPaused() ? ['entries','sv_pool','sv_pool0'] : ['pool','proj','entries','sv_pool','sv_pool0']).filter(x=>!(one && x==='sv_pool0' && !(r.files||{}).sv_pool0)).concat((r.files||{}).sv_bal ? ['sv_bal'] : []); // SaberSim files: SaberSim tab. Savant pool: the Savant Score page saves it; + here for a file exported before that
  return `<div class="row" style="gap:4px;margin-top:2px">${kinds.map(x=>{ const f = (r.files||{})[x];
      return f ? `<span class="chipw"><button class="sm chip ok" data-addf="${esc(key)}|${x}" title="${esc(f.name)} (${esc(kb(f.size))}). Tap to replace it with another file.">✓ ${esc(KINDS[x])}</button><a href="#" class="chipdl" data-dl="${esc(key)}|f|${x}" title="Download ${esc(f.name)}" aria-label="Download ${esc(KINDS[x])}">↓</a></span>`
        : `<button class="sm chip" data-addf="${esc(key)}|${x}">+ ${esc(KINDS[x])}</button>`; }).join('')}${(r.files||{}).upload ? `<a href="#" class="small" data-dl="${esc(key)}|f|upload" title="${esc(r.files.upload.name)}" style="margin-left:4px">Upload CSV ↓</a>` : ''}</div>
    <div class="tiny ${svEndWanted(r) ? 'warn' : 'muted'}" style="margin-top:2px">${esc(savantPoolHint(r))}.</div>
    <div class="tiny muted" style="margin-top:2px">Tap a ✓ file to replace it, ↓ to download.${standings && Object.values(r.contests||{}).length ? ` <a href="#" data-add="${esc(key)}|">+ contest standings</a>` : ''}</div>`;
}
// "After Hours · 3 games from 10:00 PM": the site's name for the slate in front of its label (js/slate-names.js)
const titleOf = r => root.SlateNames ? root.SlateNames.withName(root.SlateNames.ofLedger(r), r.label) : r.label;
const slateTitle = r => `${esc(dayLabel(r.date))} · ${esc(r.site)}${r.sport?' '+esc(r.sport):''} · <b>${esc(titleOf(r))}</b>`;
function paint(){
  markDue();
  if(!box || !box.isConnected) return;
  let L = load(), due = dueList(L), all = Object.entries(L.slates).sort((a,b)=>(b[1].date+b[1].updatedAt) > (a[1].date+a[1].updatedAt) ? 1 : -1);
  const c = syncCfg(), ls = LS.get('ledgerSync', null);
  const syncLine = c ? (syncState.text ? `<span class="${syncState.bad?'warn':'muted'}">${esc(syncState.text)}</span>` : `<span class="muted">Syncing through ${esc(c.repo)}${ls ? ', last '+esc(timeStr(ls.at)) : ''}.</span>`)
    : `<span class="muted">Kept in this browser only. To have it on your phone and computer and safe in your private repo, set up sync on Dupe Checker, History (the same sync covers the ledger).</span>`;
  let h = `<h3>Contest ledger <span class="muted tiny" style="font-weight:400">${all.length} slate${all.length===1?'':'s'}</span></h3>`;
  const v = view(), dueAll = due.length, sports = sportsIn(all.map(x=>x[1]), v.sport);
  if(filtered(v)){ due = due.filter(d=>passes(d.rec, v)); all = all.filter(([, r])=>passes(r, v)); }
  if(dueAll || showAll || filtered(v)) h += filterBar(v, sports);
  if(dueAll && !v.open) h += `<div class="lgdue"><a href="#" class="lgtog" id="lgTog"><span class="lgcar">▸</span> <b>Add yesterday's finished contests</b></a> <span class="muted tiny">${due.length} slate${due.length===1?'':'s'} waiting${due.length < dueAll ? ` (${dueAll - due.length} more hidden by the filters)` : ''}</span></div>`;
  else if(dueAll && !due.length) h += `<div class="lgdue"><a href="#" class="lgtog" id="lgTog"><span class="lgcar">▾</span> <b>Add yesterday's finished contests</b></a><div class="note" style="margin:4px 0 0">No waiting slates match these filters (${dueAll} hidden). <a href="#" data-lgf="clear|">Show all</a></div></div>`;
  if(due.length && v.open){
    h += `<div class="lgdue"><a href="#" class="lgtog" id="lgTog"><span class="lgcar">▾</span> <b>Add yesterday's finished contests</b></a> <span class="muted tiny">${due.length} slate${due.length===1?'':'s'}${due.length < dueAll ? ` (${dueAll - due.length} hidden by the filters)` : ''}</span>${toolsRow(due)}<details class="tiny muted" style="margin:6px 0"><summary style="cursor:pointer">How this works</summary>${ssPaused() ? `Download each contest's standings (DraftKings: Get from DK, or My Contests, contest, Export; FanDuel: Open on FanDuel, then download the results CSV) and add the zip or CSV here. SaberSim files (projections, pool, the lineups you played) go on the SaberSim tab, which shares these standings and entries. Sim Savant is paused, so its sets, pools and projections aren't asked for or shown here.` : `Download each contest's standings (DraftKings: Get from DK, or My Contests, contest, Export; FanDuel: Open on FanDuel, then download the results CSV) and add the zip or CSV here, plus the slate's Sim Savant sets. Showdown: Top 1% Coverage with no dupe mitigation and with recommended dupe mitigation (the Diversified sets are optional, under More sets). Classic: Top 1% Coverage and the five Diversified sets (lowest to highest penalty). Both: the three Top 1% Weighted sets (Concentrated, Moderate, Spread). You can also drop several files anywhere on this page: standings are matched by contest ID and your entry IDs, sets go to the slate holding their entry IDs and you pick which set each file is (Sim Savant's file names don't say).`}</details>`;
    for(const d of due){
      h += `<div class="lgs"><div class="small">${slateTitle(d.rec)}</div>`;
      if(d.noContests) h += `<div class="note" style="margin:2px 0 4px">This slate was saved without its entries file, so its contests aren't known${backfilling ? ' (looking for the entries file…)' : ''}. Add each contest's standings here; your entries are found by your DraftKings name (${esc(myName())}).</div>
        ${d.added.map(x=>contestRow(d.key, x, false)).join('')}
        <div class="row"><button class="sm primary" data-add="${esc(d.key)}|">Add ${d.added.length?'another contest':'results'}</button><button class="sm" data-skipall="${esc(d.key)}">${d.added.length?'Done with this slate':'Skip this slate'}</button></div>`;
      else h += d.open.filter(x=>!x.extra).map(x=>contestRow(d.key, x, true)).join('');
      const ex = d.open.filter(x=>x.extra);
      if(ex.length) h += `<div class="small" style="margin-top:6px">More contests for backtests <span class="muted tiny">(you didn't enter these; DK keeps their standings until ${esc(dayLabel(addDays(d.rec.date, EXTRA_DAYS+1)))})</span></div>
        ${ex.map(x=>contestRow(d.key, x, false)).join('')}<div class="row"><button class="sm" data-skipextra="${esc(d.key)}">Skip these</button></div>`;
      h += `<div class="small" style="margin-top:6px">Slate files <span class="muted tiny">(${ssPaused() ? `${d.rec.site==='FD'?'FD':'DK'} entries` : `Sim Savant pool and projections, ${d.rec.site==='FD'?'FD':'DK'} entries`})</span></div>${filesRow(d.key, d.rec, false)}`;
      if(d.setsMissing.length) h += setsRow(d.key, d.rec, true);
      h += `</div>`;
    }
    h += `</div>`;
  } else if(dueAll){ /* collapsed or filtered out above */ }
  else if(!all.length && filtered(v)) h += `<div class="note" style="margin-top:0">No slates match these filters. <a href="#" data-lgf="clear|">Show all</a></div>`;
  else if(!all.length) h += `<div class="note" style="margin-top:0">Each slate you load here (pool with projections or entries) is saved: date, sport, contests and entry IDs, and the files. From the next day you'll be asked here for the finished DraftKings contest standings. A newer file for the same slate replaces the older one.</div>`;
  else { const r = all[0][1], ns = SETS.filter(([k])=>(r.files||{})[k]).length, fk = Object.keys(r.files||{}).filter(k=>r.files[k] && !/^ss_/.test(k) && !(ssPaused() && (k==='pool' || k==='proj'))).map(k=>KINDS[k]||k).concat(ns && !ssPaused() ? [ns+' Sim Savant set'+(ns===1?'':'s')] : []);
    h += `<div class="small">Latest: ${slateTitle(r)} <span class="muted">(${esc(fk.join(', ').toLowerCase())}; ${Object.keys(r.contests||{}).length} contest${Object.keys(r.contests||{}).length===1?'':'s'})</span></div>`; }
  const unf = unfinished(L).filter(x=>passes(x.rec, v));
  if(unf.length) h += `<div class="note">Not finished yet, so not asked for: ${unf.map(x=>`${slateTitle(x.rec)} (last game ${esc(dayLabel(x.end))}, results due ${esc(dayLabel(addDays(x.end, 1)))})`).join('; ')}.</div>`;
  if(!(due.length && v.open)) h += folderHtml();
  if(!(due.length && v.open)) h += noteHtml(); // else it's up by the buttons (toolsRow)
  h += `<div class="tiny" style="margin-top:6px">${syncLine}</div>`;
  h += `<div class="row small" style="margin-top:6px;gap:14px">${all.length ? `<a href="#" id="lgAll">${showAll?'Hide':'Show'} all slates</a>` : ''}<a href="#" id="lgEnt">Start a slate from an entries file</a><a href="sabersim.html">SaberSim files →</a><a href="#" id="lgSS" title="${ssPaused() ? 'Sim Savant sets, pools and projections are on hold: not asked for, hidden here and left out of the Backtest. Nothing is deleted.' : 'Put Sim Savant on hold: stop asking for its sets, pools and projections and hide them. Nothing is deleted.'}">${ssPaused() ? 'Sim Savant: paused · turn on' : 'Pause Sim Savant'}</a><a href="#" id="lgNew">${showNew?'Cancel':'…or from standings'}</a></div>`;
  if(showNew){ const sp = ['NFL','NBA','NHL','MLB','CFB','CBB','PGA','NASCAR','MMA','SOC','F1','OTHER'];
    h += `<div class="lgs"><div class="note" style="margin:0 0 6px">For a slate that wasn't loaded here. Pick the day the games were played, then choose its DraftKings contest standings files (one per contest). Your entries are found by your DraftKings name (${esc(myName())}). You can add the pool, projections and entries file to it afterwards under Show all slates.</div>
      <div class="row"><input type="date" id="lgD" value="${addDays(etDate(), -1)}" style="font:inherit;padding:5px 7px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink)">
      <select id="lgS" style="font:inherit;padding:5px 7px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink)">${sp.map(x=>`<option${x==='NFL'?' selected':''}>${x}</option>`).join('')}</select>
      <input type="text" id="lgL" placeholder="Slate, e.g. PHI@GB" autocapitalize="characters" spellcheck="false" style="font:inherit;padding:5px 7px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink);width:150px">
      <button class="sm primary" id="lgGo">Choose standings files</button></div></div>`; }
  if(showAll) h += all.map(([k, r])=>`<div class="lgs"><div class="row" style="justify-content:space-between"><div class="small">${slateTitle(r)}</div><button class="sm" data-del="${esc(k)}">Delete</button></div>
    ${filesRow(k, r, true)}
    ${Object.values(r.contests||{}).map(x=>contestRow(k, x, false)).join('')}${!ssPaused() && (r.site==='DK' || r.site==='FD' || SETS.some(([s])=>(r.files||{})[s])) ? setsRow(k, r, false) : ''}</div>`).join('');
  const howOpen = !!box.querySelector('.lgdue details[open]');
  box.innerHTML = h;
  if(howOpen){ const d = box.querySelector('.lgdue details'); if(d) d.open = true; }
  if(root.ResultsFolder) root.ResultsFolder.bind(box);
  const many = box.querySelector('#lgMany'); if(many) many.onclick = ()=>pickFiles('.csv,.zip,text/csv,application/zip', true, async files=>{ if(!files.length) return;
    const r = await addResults(files, t=>say(t)); say(r.msg, !r.ok); });
  const again = box.querySelector('#lgAgain'); if(again) again.onclick = ()=>{ LS.set('ledgerRestart', Date.now()); paint(); };
  const split = s => s.split('|');
  const keyOf = parts => parts.slice(0, -1).join('|');
  box.querySelectorAll('[data-add]').forEach(b=>b.onclick = ev=>{ ev.preventDefault(); const p = split(b.dataset.add), key = keyOf(p), cid = p[p.length-1];
    pickFiles('.csv,.zip,text/csv,application/zip', false, async ([f])=>{ if(!f) return; say('Reading '+f.name+'…'); try{ const r = await addResult(f, {key, cid}); say(r.msg, !r.ok); }catch(e){ say(e.message, true); } }); });
  box.querySelectorAll('[data-fdopen]').forEach(a=>a.addEventListener('click', ()=>{ const p = split(a.dataset.fdopen); setTimeout(()=>openedContest(keyOf(p), p[p.length-1]), 300); }));
  box.querySelectorAll('[data-skipextra]').forEach(b=>b.onclick = ()=>skipExtras(b.dataset.skipextra));
  box.querySelectorAll('[data-skipall]').forEach(b=>b.onclick = ()=>skipSlate(b.dataset.skipall));
  box.querySelectorAll('[data-skip]').forEach(b=>b.onclick = ()=>{ const p = split(b.dataset.skip); skipContest(keyOf(p), p[p.length-1], true); });
  box.querySelectorAll('[data-unskip]').forEach(a=>a.onclick = e=>{ e.preventDefault(); const p = split(a.dataset.unskip); skipContest(keyOf(p), p[p.length-1], false); });
  box.querySelectorAll('[data-dl]').forEach(a=>a.onclick = async e=>{ e.preventDefault(); const p = split(a.dataset.dl), what = p[p.length-1], t = p[p.length-2], key = p.slice(0,-2).join('|');
    const r = load().slates[key]; const f = r && (t==='f' ? r.files[what] : r.contests[what] && r.contests[what].result);
    if(!f) return; try{ await download(f); }catch(err){ say(err.message, true); } });
  box.querySelectorAll('[data-del]').forEach(b=>b.onclick = ()=>{ if(b.dataset.confirm!=='1'){ b.dataset.confirm='1'; b.textContent='Delete this slate?'; b.classList.add('primary'); return; } removeSlate(b.dataset.del); });
  const tg = box.querySelector('#lgTog'); if(tg) tg.onclick = e=>{ e.preventDefault(); setView({open: !view().open}); };
  box.querySelectorAll('[data-lgf]').forEach(b=>b.onclick = e=>{ e.preventDefault(); const [k, val] = b.dataset.lgf.split('|'); setView(k==='clear' ? {sport:'', site:'', fmt:''} : {[k]: val}); });
  const al = box.querySelector('#lgAll'); if(al) al.onclick = e=>{ e.preventDefault(); showAll = !showAll; paint(); };
  const ne = box.querySelector('#lgEnt'); if(ne) ne.onclick = e=>{ e.preventDefault(); pick('.csv,text/csv', false, async ([f])=>{ if(!f) return;
    try{ say(await startFromEntries(f)); showAll = false; }catch(err){ say(err.message, true); } }); };
  const sbl = box.querySelector('#lgSB'); if(sbl) sbl.onclick = e=>{ e.preventDefault(); pick('.csv,text/csv', true, async files=>{ if(!files.length) return;
    try{ const r = await addSaberSimFiles(files, t=>say(t)); say(`SaberSim: ${r.ok} file${r.ok===1?'':'s'} added${r.bad ? ', '+r.bad+' not added' : ''}. `+r.msgs.join(' · '), !!r.bad); }catch(err){ say(err.message, true); } }); };
  const nw = box.querySelector('#lgNew'); if(nw) nw.onclick = e=>{ e.preventDefault(); showNew = !showNew; paint(); };
  const pick = pickFiles;
  const go = box.querySelector('#lgGo'); if(go) go.onclick = ()=>{
    const date = box.querySelector('#lgD').value, sport = box.querySelector('#lgS').value, label = box.querySelector('#lgL').value;
    if(!label.trim()){ say('Type the slate first, e.g. PHI@GB.', true); return; }
    pick('.csv,.zip,text/csv,application/zip', true, async files=>{ if(!files.length) return;
      const key = createSlate({date, sport: sport==='OTHER' ? '' : sport, label}), msgs = []; let bad = false;
      for(const f of files){ try{ const r = await addResult(f, {key, cid:''}); msgs.push(r.msg); if(!r.ok) bad = true; }catch(e){ msgs.push(f.name+': '+e.message); bad = true; } }
      skipSlate(key); // logged by hand just now: nothing left to ask for
      showNew = false; showAll = true; say(msgs.join(' '), bad); });
  };
  box.querySelectorAll('[data-set]').forEach(b=>b.onclick = ev=>{ ev.preventDefault(); const p = split(b.dataset.set), kind = p[p.length-1], key = keyOf(p);
    pick('.csv,text/csv', false, async ([f])=>{ if(!f) return; try{ say(await addSet(key, kind, f)); }catch(err){ say(err.message, true); } }); });
  box.querySelectorAll('[data-sets]').forEach(b=>b.onclick = ()=>{ const key = b.dataset.sets;
    pick('.csv,text/csv', true, files=>{ if(files.length){ note = {text:'', bad:false}; queueSets(key, files); } }); });
  box.querySelectorAll('[data-pk]').forEach(sel=>sel.onchange = ()=>{ const p = pending[+sel.dataset.pk]; if(p) p.kind = sel.value; });
  box.querySelectorAll('[data-pdrop]').forEach(a=>a.onclick = e=>{ e.preventDefault(); pending.splice(+a.dataset.pdrop, 1); paint(); });
  box.querySelectorAll('[data-psave]').forEach(b=>b.onclick = ()=>savePending(b.dataset.psave));
  const ssl = box.querySelector('#lgSS'); if(ssl) ssl.onclick = e=>{ e.preventDefault(); setSsPaused(!ssPaused()); };
  box.querySelectorAll('[data-skipsets]').forEach(b=>b.onclick = ()=>skipSets(b.dataset.skipsets, true));
  box.querySelectorAll('[data-unskipsets]').forEach(a=>a.onclick = e=>{ e.preventDefault(); skipSets(a.dataset.unskipsets, false); });
  box.querySelectorAll('[data-addf]').forEach(a=>a.onclick = e=>{ e.preventDefault(); const p = split(a.dataset.addf), kind = p[p.length-1], key = keyOf(p);
    // Savant pools: pick both (default + min salary 0) at once; placeSavant tells them apart by lowest lineup salary
    if(kind==='sv_pool' || kind==='sv_pool0'){ pick('.csv,text/csv', true, async files=>{ if(!files.length) return; const out = []; let bad = false;
      for(const f of files){ try{ out.push((await placeSavant(key, f)).msg); }catch(err){ out.push(f.name+': '+err.message); bad = true; } } say(out.join(' '), bad); }); return; }
    pick('.csv,text/csv', false, async ([f])=>{ if(!f) return; try{ say(kind==='sv_bal' ? (await placeBalanced(key, f)).msg : await addSlateFile(key, kind, f)); }catch(err){ say(err.message, true); } }); });
}

// ---------- start ----------
if(hasDOM){
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', markDue); else markDue();
  document.addEventListener('visibilitychange', ()=>{ if(document.hidden) return; markDue(); const s = LS.get('ledgerSync', null); if(syncCfg() && !running && Date.now()-((s&&s.at)||0) > 120e3) syncNow(); });
  root.addEventListener('storage', e=>{ if(e.key===KEY) paint(); });
  if(syncCfg()) setTimeout(()=>syncNow().then(catchUp), 800); else setTimeout(catchUp, 800);
  // after a later sync (another device's slates may be in now), and when a page left open overnight comes back
  root.addEventListener('ledger-synced', ()=>backfill().then(n=>{ if(n) paint(); }));
  document.addEventListener('visibilitychange', ()=>{ if(!document.hidden && Date.now()-importedAt > 10*60e3 && !running) catchUp(); });
}

const api = {BAL_FROM, balWanted, placeBalanced, skipBalanced, poolLineups, titleOf, passes, sportsIn, isTop1Pool, svEndWanted, lateSwap, lockTimes, needsZeroPool, savantPoolHint, slateGames, skipSavant, pickFiles, placeSavant, poolMinSal, addSavantPools, nameSlate, startSbSlate, sbFilesFor, createSbSlate, sbRowCount, SB_PLAYED_MAX, sbDueList, SB_FILES, KINDS, dkLink, fdParts, ssPaused, setSsPaused, skipSaberSim, addSaberSimFiles, nameDate, SB_KINDS, EXTRA_MAX_FEE, EXTRA_MIN_PRIZE, pickExtras, addExtras, pruneExtras, isCash, EXTRA_MIN_FEE, skipExtras, EXTRA_N, EXTRA_DAYS, WEIGHTED_ASK, setEntryIds, setContestIds, fdLink, openedContest, startFromEntries, importEntries, SETS, CORE_SETS, CLASSIC_SETS, formatOf, askSets, setKind, addSet, addSetAuto, skipSets, recordSlate, attachFile, addResult, addResults, nextResult, skipContest, skipSlate, createSlate, addSlateFile, backfill, standingsInfo, removeSlate, mount, paint, syncNow, dueList, unfinished, markDue, fileBytes, unzipFirstCsv, syncCfg,
  slateMeta, lastDay, laterGames, fillLater, fdGames, relabelFD, contestsFrom, findKey, merge, mergeRec, standingsEntryIds, canon, load, repair: L=>repair(norm0(L)), FIXES};
if(typeof module!=='undefined' && module.exports) module.exports = api; else root.Ledger = api;
})(typeof window!=='undefined' ? window : globalThis);
