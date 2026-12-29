/* Slate Locks: one card per DraftKings slate, even when its entries file is downloaded again after games have started.

   DraftKings lists a game that has kicked off only as "Final" or "In Progress", so a later download of the same slate
   gets a different slate key ("HOU@PHI (started earlier)" next to "NE@KC, HOU@PHI"). A DraftKings contest belongs to
   exactly one slate, so two DK slates that share a contest ID are the same slate. Slates that only share a game stay
   separate. FanDuel slates are keyed by slate ID and never split.
*/
(function(root){
'use strict';
// soccer slates saved as "EPL" with "TOT vs BHA" games
const fixSlate = s => ((typeof module!=='undefined' && module.exports) ? require('./soccer.js') : root.Soccer).fixSlate(s);
const ids = s => (s.contests||[]).map(c=>c.id).filter(Boolean).map(String);
function same(a, b){
  if(a.site!=='DK' || b.site!=='DK') return false;
  const A = new Set(ids(a)); return ids(b).some(i=>A.has(i));
}
const markAt = v => !v ? 0 : v<0 ? -v : v>=1e13 ? Math.floor(v/10) : v; // see markOf in index.html
const newest = (a, b, at) => { const out = {...a}; for(const [t, v] of Object.entries(b||{})) if(!(t in out) || at(v) > at(out[t])) out[t] = v; return out; };
/* Contests of both files; the newer file's entry counts win. Copies synced long ago have no contest ID: match by name + fee. */
function mergeContests(old, cur){
  const nf = c => (c.name||'').slice(0,60)+'|'+c.fee, ck = c => c.id || nf(c);
  const by = new Map(old.map(c=>[ck(c), c]));
  for(const c of cur){ by.delete(nf(c)); by.set(ck(c), c); }
  return [...by.values()];
}
/* The newer file's games, plus the ones it no longer names because they had started when it was downloaded. */
function mergeGames(old, cur, curAt){
  const timed = cur.filter(g=>!g.started), have = new Set(timed.map(g=>g.label)), gone = cur.filter(g=>g.started);
  const back = old.filter(g=>!g.started && g.ms && !have.has(g.label) && (gone.length || g.ms <= curAt));
  const known = new Set(back.flatMap(g=>[g.away, g.home]));
  const left = []; // started games no file names
  for(const g of gone){
    if(!(g.teams||[]).length){ if(!back.length) left.push(g); continue; }
    const teams = g.teams.filter(t=>!known.has(t)); if(teams.length) left.push({...g, teams});
  }
  return [...left, ...back, ...timed].sort((a, b)=>(a.ms||0)-(b.ms||0));
}
/* a: the slate added first; its key stays, so marks, sync and links keep pointing at it */
function merge(a, b){
  const at = b.addedAt||0;
  return {...a, ...b, key: a.key, date: a.date, games: mergeGames(a.games, b.games, at), contests: mergeContests(a.contests, b.contests),
    done: newest(a.done, b.done, markAt), notes: newest(a.notes, b.notes, n=>(n&&n.at)||0)};
}
/* [slates] -> the same list with copies of one slate joined */
function join(list){
  const out = [];
  for(const s of list.map(fixSlate).sort((a, b)=>(a.addedAt||0)-(b.addedAt||0))){
    let m = s, at = out.length;
    for(let i=out.length-1; i>=0; i--) if(same(out[i], m)){ m = merge(out[i], m); out.splice(i, 1); at = i; }
    out.splice(at, 0, m);
  }
  return out;
}
const api = {same, join, mergeContests};
if(typeof module!=='undefined' && module.exports) module.exports = api; else root.SlateCopies = api;
})(typeof window!=='undefined' ? window : globalThis);
