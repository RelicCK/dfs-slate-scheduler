/* Scout: what did another user do in a contest, and does it look like Sim Savant?
   Works on data the ledger already holds: a contest's standings (every entry's lineup) and the slate's
   Sim Savant pool export (+ entries file for player names), plus any saved Sim Savant sets.

   The tell is the pool rank by Top 1%. Sim Savant's sets pick from the top of the pool (your saved sets
   had most lineups in the top 100), while the field's lineups that happen to be in the pool sit around
   rank 1,000+. Being in the pool at all means little: a 10k showdown pool holds most of the chalk. */
(function(root){
'use strict';
const isNode = typeof module!=='undefined' && module.exports;
const DC = isNode ? require('./dupe-core.js') : root.DupeCore;

const TOP = 300;            // "near the top of the pool" for a 10,000-lineup pool; scales with pool size (3%)
const topOf = n => Math.max(10, Math.round(Math.min(TOP, n*0.03)));
const MIN_N = 5;            // entries needed before we call a style
const LIKELY = 0.5;         // share of entries in the pool's top 300 for "looks like Sim Savant"
const SOME = 0.25;

const capRole = std => /MVP/.test((std && std.signature)||'') ? 'MVP' : 'CPT';

/* pool -> Map(lineup key -> best Top 1% rank), keyed like the standings' lineups (names, not IDs) */
function poolIndex(slate, std){
  const pool = slate.pool, names = slate.ent.idName, cap = capRole(std), map = new Map();
  for(const r of pool.rows){
    const slots = r.ids.map((id, j)=>({role: j===0 && pool.capIdx===0 ? cap : 'FLEX', name: names.get(id) || id}));
    const k = DC.lineupKey(slots, s=>DC.normName(s.name));
    const prev = map.get(k); if(prev===undefined || r.rank<prev) map.set(k, r.rank);
  }
  return map;
}

/* a set file (DK/FD upload filled by Sim Savant) -> keys of its lineups (all contests) */
function setKeys(set, slate, std){
  const s0 = set.head.length, cap = capRole(std), out = [];
  const nm = id => set.idName.get(id) || (slate && slate.ent && slate.ent.idName.get(id)) || id;
  for(const e of set.entries){
    const ids = set.slots.map((_, j)=>String(e.cells[s0+j]==null?'':e.cells[s0+j]).replace(/\s*\(LOCKED\)\s*$/i,'').trim()).map(x=>{ const m = /\((\d+(?:-\d+)?)\)\s*$/.exec(x) || /^(\d+-\d+):/.exec(x); return m ? m[1] : x; });
    if(ids.some(x=>!x)) continue;
    const slots = set.slots.map((sl, j)=>({role: /^(CPT|MVP|CAPTAIN)\b/i.test(String(sl).trim()) ? cap : 'FLEX', name: nm(ids[j])}));
    out.push(DC.lineupKey(slots, s=>DC.normName(s.name)));
  }
  return out;
}

const quart = arr => { if(!arr.length) return null; const s = [...arr].sort((a,b)=>a-b), q = p => s[Math.min(s.length-1, Math.floor(p*(s.length-1)+0.5))]; return {q1: q(.25), med: q(.5), q3: q(.75)}; };
function rankProfile(keys, idx, top=TOP){
  const ranks = []; for(const k of keys){ const r = idx.get(k); if(r!==undefined) ranks.push(r); }
  const n = keys.length;
  return {n, inPool: ranks.length, inPoolPct: n ? ranks.length/n : 0,
    top100: n ? ranks.filter(r=>r<=100).length/n : 0, top300: n ? ranks.filter(r=>r<=top).length/n : 0, q: quart(ranks), ranks};
}

const userOf = e => e.user || DC.baseUser(e.name);

/* everything about one contest that doesn't depend on the user: field baselines, exposures, per-user lists */
function prepare(C, slate){
  const A = C.A, valid = A.valid, idx = slate && !slate.skip ? poolIndex(slate, C.std) : null;
  const users = new Map(), expAll = new Map(), cptAll = new Map();
  for(const e of valid){ const u = userOf(e); if(!users.has(u)) users.set(u, []); users.get(u).push(e);
    for(const s of e.slots){ const n = s.name; if(DC.roleClass(s.role)==='FLEX') expAll.set(n, (expAll.get(n)||0)+1); else cptAll.set(n, (cptAll.get(n)||0)+1); } }
  const N = valid.length;
  const top = slate && !slate.skip ? topOf(slate.pool.rows.length) : TOP;
  const field = idx ? rankProfile(valid.map(e=>e.key), idx, top) : null;
  return {C, A, idx, top, users, N, expAll, cptAll, field, fieldUsers: users.size};
}

/* user summary inside one prepared contest */
function analyzeUser(P, user, sets){
  user = DC.baseUser(user);
  const list = P.users.get(user);
  if(!list || !list.length) return null;
  const A = P.A, n = list.length, cap = capRole(P.C.std);
  let pay = 0, cashed = 0, best = null, top1 = 0; const t1 = Math.floor(P.N*0.01);
  for(const e of list){ const p = DC.payoutFor(e.points, A.desc, A.table, false) || 0; pay += p; if(p>0) cashed++;
    const rk = DC.rankFor(e.points, A.desc); if(rk!==null){ if(best===null || rk<best) best = rk; if(rk<=t1) top1++; } }
  const exp = new Map(), cpt = new Map();
  for(const e of list) for(const s of e.slots){ const m = DC.roleClass(s.role)==='FLEX' ? exp : cpt; m.set(s.name, (m.get(s.name)||0)+1); }
  const hasCap = cpt.size > 0;
  // total exposure (any slot) for classic; FLEX+CPT for showdown
  const tot = new Map(); for(const [k,v] of exp) tot.set(k, v); for(const [k,v] of cpt) tot.set(k, (tot.get(k)||0)+v);
  const totAll = new Map(); for(const [k,v] of P.expAll) totAll.set(k, v); for(const [k,v] of P.cptAll) totAll.set(k, (totAll.get(k)||0)+v);
  const players = [...tot].map(([name, c])=>({name, pct: c/n, field: (totAll.get(name)||0)/P.N, cpt: hasCap ? (cpt.get(name)||0)/n : null, cptField: hasCap ? (P.cptAll.get(name)||0)/P.N : null}))
    .sort((a,b)=>b.pct-a.pct || a.name.localeCompare(b.name));
  const captains = hasCap ? [...cpt].map(([name, c])=>({name, pct: c/n, field: (P.cptAll.get(name)||0)/P.N})).sort((a,b)=>b.pct-a.pct) : [];
  const copies = list.map(e=>(A.groups.get(e.key)||{count:1}).count);
  const distinct = new Set(list.map(e=>e.key)).size;
  const dup = {soloPct: copies.filter(c=>c===1).length/n, medCopies: quart(copies).med, distinct, selfDupes: n - distinct};
  const prof = P.idx ? rankProfile(list.map(e=>e.key), P.idx, P.top) : null;
  const verdict = prof ? judge(prof, P.field, n, P.top) : {code:'nopool', text:'No Sim Savant pool saved for this slate, so no match check.'};
  const style = prof && sets && sets.length && verdict.code!=='no' ? closestSet(prof, sets) : null;
  return {user, name: list[0].name.replace(/\s*\(\d+\s*\/\s*\d+\)\s*$/,''), n, entries: list, pay, cashed, best, top1, fee: P.C.fee, free: P.C.free,
    players, captains, dup, prof, verdict, style, cap};
}

function judge(prof, field, n, top=TOP){
  const base = field ? field.top300 : 0, s = prof.top300;
  const pct = x => Math.round(x*100)+'%';
  const facts = `${pct(s)} of their lineups are in your pool's top ${top} (field ${pct(base)}); ${pct(prof.inPoolPct)} anywhere in the pool (field ${field ? pct(field.inPoolPct) : '?'}).`;
  if(n < MIN_N) return {code:'few', text:`Only ${n} entr${n===1?'y':'ies'}, too few to tell. `+facts};
  if(s >= LIKELY && s >= 3*base) return {code:'likely', text:'Looks like Sim Savant (or another tool picking by sim Top 1%). '+facts};
  if(s >= SOME && s >= 2*base) return {code:'some', text:'Partly: some lineups from the top of a Sim Savant-like pool, the rest built another way. '+facts};
  return {code:'no', text:"Doesn't look like Sim Savant Top 1% picks. "+facts};
}

/* sets: [{kind, label, prof}] built with setProfile; nearest by top-100 share, top-300 share and median rank */
function setProfile(keys, idx, top){ return rankProfile(keys, idx, top); }
function closestSet(prof, sets){
  const f = p => [p.top100*2, p.top300, p.q ? Math.log10(p.q.med)/2 : 2];
  const a = f(prof); let best = null;
  for(const s of sets){ if(!s.prof || !s.prof.n) continue; const b = f(s.prof), d = a.reduce((t,v,i)=>t+Math.abs(v-b[i]), 0); if(!best || d<best.d) best = {d, ...s}; }
  return best;
}

/* users ranked by share of entries in the pool's top 300 (min entries) */
function likelyUsers(P, minN=MIN_N){
  if(!P.idx) return [];
  const out = [];
  for(const [u, list] of P.users){ if(list.length<minN) continue;
    let t = 0, ip = 0; for(const e of list){ const r = P.idx.get(e.key); if(r!==undefined){ ip++; if(r<=P.top) t++; } }
    out.push({user: u, name: list[0].name.replace(/\s*\(\d+\s*\/\s*\d+\)\s*$/,''), n: list.length, top300: t/list.length, inPool: ip/list.length}); }
  out.sort((a,b)=>b.top300-a.top300 || b.n-a.n);
  return out;
}

/* usernames in a contest for autocomplete, most entries first */
function userList(P){ return [...P.users].map(([u, l])=>({user: u, name: l[0].name.replace(/\s*\(\d+\s*\/\s*\d+\)\s*$/,''), n: l.length})).sort((a,b)=>b.n-a.n || a.user.localeCompare(b.user)); }

const api = {TOP, topOf, MIN_N, LIKELY, poolIndex, setKeys, rankProfile, prepare, analyzeUser, judge, setProfile, closestSet, likelyUsers, userList};
if(isNode) module.exports = api; else root.ScoutCore = api;
})(typeof window!=='undefined' ? window : globalThis);
