/* Slate Locks: where each slate stands (needs pool > file ready > did it upload? > uploaded) and the day graph's sums. No DOM.

   What each status is based on:
     pool    no upload file from the Savant Score Picker yet
     file    the Picker handed over an upload file (its folder, a download, or "Get all files"): a record in localStorage
             "poolFiles" / settings/pool-files.json, see used() in ss-score.html. Tied to the slate by contest ID.
     sent    you opened DraftKings' or FanDuel's upload page from here since that file (this browser only)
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
/* Hours the graph covers: from just before the next lock (or the first, when from is null) to just after the last; 4 at least */
function axis(hours, from){
  let h0 = Math.max(0, Math.floor((from==null ? Math.min(...hours) : from) - .25)), h1 = Math.min(24, Math.ceil(Math.max(...hours) + .25));
  if(h1-h0 < 4){ h1 = Math.min(24, h0+4); h0 = Math.max(0, h1-4); }
  return [h0, h1];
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
const api = {fileFor, status, axis, labels};
if(typeof module!=='undefined' && module.exports) module.exports = api; else root.SlateStatus = api;
})(typeof window!=='undefined' ? window : globalThis);
