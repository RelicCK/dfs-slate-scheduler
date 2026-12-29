/* Slate Locks: where each slate stands (needs pool > file ready > did it upload? > uploaded) and the day graph's sums. No DOM.

   What each status is based on:
     pool    no upload file from the Savant Score Picker yet
     file    the Picker handed over an upload file (its folder, a download, or "Get all files"): a record in localStorage
             "poolFiles" / settings/pool-files.json, see used() in ss-score.html. Tied to the slate by contest ID.
     sent    you downloaded that file from Slate Locks (this browser only)
     up      you marked it uploaded. That is the First Lock's "done" mark, so alerts follow it. This site can't see your
             DraftKings or FanDuel account, so nothing sets this by itself.
     locked  the first lock passed without that mark */
(function(root){
'use strict';
/* The newest upload file made for these contests: {at, n: device name, d: device id, ...} or null */
function fileFor(contestIds, recs){
  const ids = new Set((contestIds||[]).map(String)); let best = null;
  for(const r of recs||[]) if(r && Array.isArray(r.c) && r.c.some(c=>ids.has(String(c))) && (!best || r.at > best.at)) best = r;
  return best;
}
/* o = {done: first lock marked, lock: first lock ms (0 = unknown), started: games already under way, rec, opened: ms, now} */
function status(o){
  if(o.done) return 'up';
  if(o.started || (o.lock && o.lock <= o.now)) return 'locked';
  if(!o.rec) return 'pool';
  return o.opened && o.opened >= o.rec.at ? 'sent' : 'file';
}
/* Reminders for building in Sim Savant, by sport ('' = every sport) and slate type ('showdown' includes FanDuel's single game,
   'classic', '' = both). A slate shows its first match until it has a pool. Add or change them here only.
   id: for the switch in Settings; what + text: the lock alert and the switch; text: the to-do list; tag: the graph; short: the same where there's little room */
const BUILD_TIPS = [
  {id: 'nba-showdown', sport: 'NBA', type: 'showdown', what: 'NBA showdowns', text: 'Build with Balanced diversity', tag: 'Balanced diversity', short: 'Balanced'},
];
const tipFor = s => { const type = /showdown|single game/i.test(s.type||'') ? 'showdown' : 'classic'; return BUILD_TIPS.find(b=>(!b.sport || b.sport===s.sport) && (!b.type || b.type===type)) || null; };
/* The graph's time scale, in hours of the day. o = {locks: hours, now: hour or null (another day), all: also show what's over}
   Today it starts a little before now, so the now line is always there with the gap to the next lock, and it moves on minute by
   minute: nothing it is based on changes when a lock passes, so it never jumps. A stretch without locks is drawn at most
   BEFORE + CUT + AFTER hours wide, by squeezing its middle ("cuts", marked in the graph). The hours right after now and right
   before a lock keep their true width. Returns {start, end, cuts: [{from, to}], pos(hour) -> %} */
const AFTER = .5, BEFORE = 1, CUT = 1.5, ROOM = .05, MIN = 4;
function scale(o){
  const today = o.now!=null, locks = [...o.locks].sort((a,b)=>a-b), pts = (today && !o.all ? locks.filter(h=>h>o.now) : locks).concat(today ? [o.now] : []).sort((a,b)=>a-b);
  let end = Math.min(24, Math.ceil(pts[pts.length-1] + .25)); const segs = []; // squeezed stretches
  for(let i=1;i<pts.length;i++){ const from = pts[i-1]+AFTER, to = pts[i]-(pts[i]===o.now ? AFTER : BEFORE); if(to-from > CUT) segs.push({from, to}); }
  const at = h => { let u = h; for(const c of segs){ const cut = c.to-c.from-CUT; u -= h>=c.to ? cut : h>c.from ? (h-c.from)*cut/(c.to-c.from) : 0; } return u; }; // drawn hours
  let start = today && pts[0]===o.now ? o.now - (at(end)-at(o.now))*ROOM/(1-ROOM) : Math.floor(pts[0]-.25);
  start = Math.max(0, Math.min(start, start-(MIN-(at(end)-at(start)))));
  if(at(end)-at(start) < MIN) end = Math.min(24, end+MIN-(at(end)-at(start)));
  const u0 = at(start), u1 = at(end);
  return {start, end, cuts: segs.filter(c=>c.to-c.from-CUT > .25), pos: h=>(at(h)-u0)/(u1-u0)*100};
}
/* Times under the dots: ones that would touch are joined ("9:40 · 10") under the middle of their dots. pts = [{x: %, text}] */
function labels(pts, width){
  const px = l => l.text.length*6 + 4, out = [];
  for(const p of pts){
    const x = p.x/100*width; let l = {from: x, to: x, x, text: p.text}, b;
    while((b = out[out.length-1]) && l.x - px(l)/2 < b.x + px(b)/2){ out.pop(); l = {from: b.from, to: l.to, x: (b.from+l.to)/2, text: b.text+' · '+l.text}; } // a joined one is wider: look at the one before it again
    out.push(l);
  }
  return out.map(l=>({x: width ? l.x/width*100 : 0, text: l.text}));
}
const api = {fileFor, status, BUILD_TIPS, tipFor, scale, labels};
if(typeof module!=='undefined' && module.exports) module.exports = api; else root.SlateStatus = api;
})(typeof window!=='undefined' ? window : globalThis);
