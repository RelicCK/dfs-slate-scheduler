/* Results folder (computer, Chrome / Edge): watch one folder the person picked and put new contest results files on
   their contests in the ledger, so nothing has to be uploaded by hand. Read only: files are never moved or changed.
   The folder handle and the list of files already handled live in IndexedDB "dfsResultsFolder" (this browser only).
   Browsers without showDirectoryPicker (iPhone, Firefox, Safari) show nothing. Runs while the ledger page is open. */
(function(root){
'use strict';
const EVERY = 4000, MAX_AGE = 22*864e5; // the ledger asks for results for 21 days; older files are never needed
const isCandidate = name => /\.(csv|zip)$/i.test(name) && !/^\./.test(name);
const fileKey = f => f.name+'|'+f.size+'|'+f.lastModified;
const looksLikeResults = head => /^\uFEFF?"?Rank"?,/i.test(head) && /EntryId/i.test(head);

/* One pass over the folder's files.
   st = {seen: {key: 1} done for good, held: {key: 1} no contest yet: tried again when the ledger's slates change}.
   add(file) -> {ok, skip, msg}; throws with notResults for files that aren't contest results.
   Returns {added: [msg], bad: [msg], changed}. */
async function scan(files, st, add, now=Date.now()){
  const out = {added: [], bad: [], changed: false}, here = new Set();
  for(const f of files){
    if(!isCandidate(f.name) || !f.size) continue;
    const k = fileKey(f); here.add(k);
    if(st.seen[k] || st.held[k] || now - f.lastModified > MAX_AGE) continue;
    const done = () => { st.seen[k] = 1; out.changed = true; };
    try{
      if(!/\.zip$/i.test(f.name) && !looksLikeResults(await f.slice(0, 400).text())){ done(); continue; }
      const r = await add(f);
      if(r.ok){ done(); if(!r.skip) out.added.push(r.msg); }
      else { st.held[k] = 1; if(!st.told[k]){ st.told[k] = 1; out.bad.push(r.msg); } }
    }catch(e){
      if(e.notResults){ done(); continue; }
      st.held[k] = 1; if(!st.told[k]){ st.told[k] = 1; out.bad.push(f.name+': '+e.message); }
    }
  }
  for(const k of Object.keys(st.seen)) if(!here.has(k)){ delete st.seen[k]; out.changed = true; }
  return out;
}

// ---------- storage ----------
let dbp = null;
const db = () => dbp ||= new Promise((res, rej)=>{ const q = indexedDB.open('dfsResultsFolder', 1); q.onupgradeneeded = ()=>q.result.createObjectStore('kv'); q.onsuccess = ()=>res(q.result); q.onerror = ()=>rej(q.error); });
async function kv(mode, f){ const d = await db(); return new Promise((res, rej)=>{ const t = d.transaction('kv', mode), q = f(t.objectStore('kv')); t.oncomplete = ()=>res(q && q.result); t.onerror = t.onabort = ()=>rej(t.error); }); }
const get = k => kv('readonly', s=>s.get(k)), put = (k, v) => kv('readwrite', s=>s.put(v, k)), del = k => kv('readwrite', s=>s.delete(k));

// ---------- watching ----------
const supported = () => typeof root.showDirectoryPicker === 'function' && typeof indexedDB !== 'undefined';
let dir = null, state = 'off', err = '', busy = false, timer = null, hooks = null, st = {seen: {}, held: {}, told: {}}, sig = null, count = 0;
// state: off (none chosen) | ask (the browser wants a tap to allow the folder again) | on
const set = (s, e='') => { if(s===state && e===err) return; state = s; err = e; hooks && hooks.paint(); };

async function tick(){
  if(!dir || state!=='on' || busy) return;
  busy = true; const d = dir;
  try{
    const now = hooks.sig(); if(now !== sig){ sig = now; st.held = {}; } // new slates or contests: try the unmatched files again
    const files = [];
    for await(const h of d.values()) if(h.kind==='file' && isCandidate(h.name)){ try{ files.push(await h.getFile()); }catch(e){ /* still being written, or gone */ } }
    // one tab at a time, so two open ledger pages don't both take a file
    const run = () => scan(files, st, hooks.add);
    const r = root.navigator.locks ? await root.navigator.locks.request('dfsResultsFolder', run) : await run();
    if(d !== dir) return;
    if(r.changed) await put('seen', st.seen);
    count += r.added.length;
    if(r.added.length || r.bad.length) hooks.say(summary(r.added, r.bad), !r.added.length);
    if(err) set('on');
  }catch(e){
    if(d !== dir) return;
    if(e.name==='NotAllowedError') set('ask');
    else set('on', e.name==='NotFoundError' ? 'The folder was moved or deleted. Choose it again.' : e.message);
  }finally{ busy = false; }
}
function summary(added, bad){
  const a = added.length===1 ? added[0] : added.length ? `Added ${added.length} results: ${added.map(m=>m.replace(/^Added results for /,'').replace(/\.$/,'')).join(' · ')}.` : '';
  return [a, bad.length ? `${bad.length} not added: ${bad.join(' ')}` : ''].filter(Boolean).join(' ');
}
function run(){ clearInterval(timer); timer = setInterval(tick, EVERY); tick(); }

async function start(h){
  hooks = h; if(!supported()) return;
  try{
    dir = await get('dir') || null; if(!dir) return;
    st.seen = await get('seen') || {};
    set(await dir.queryPermission({mode:'read'})==='granted' ? 'on' : 'ask');
    if(state==='on') run();
  }catch(e){ console.warn('results folder:', e.message); }
  document.addEventListener('visibilitychange', ()=>{ if(!document.hidden) tick(); });
}
async function choose(){
  let d; try{ d = await root.showDirectoryPicker({id: 'dfs-results', mode: 'read', startIn: 'downloads'}); }
  catch(e){ if(e.name!=='AbortError') hooks.say(e.message, true); return; }
  dir = d; st = {seen: {}, held: {}, told: {}}; count = 0;
  try{ await put('dir', d); await put('seen', {}); }catch(e){ hooks.say('This browser could not remember the folder: '+e.message, true); }
  state = 'on'; err = ''; hooks.paint(); run();
}
async function allow(){ try{ if(await dir.requestPermission({mode:'read'})==='granted'){ set('on'); run(); } }catch(e){ hooks.say(e.message, true); } }
async function stop(){ clearInterval(timer); dir = null; st = {seen: {}, held: {}, told: {}}; try{ await del('dir'); await del('seen'); }catch(e){} set('off'); }

function html(esc){
  if(!supported()) return '';
  const link = (a, t) => `<a href="#" data-rf="${a}">${t}</a>`;
  if(state==='off') return `<div class="lgfold"><button class="sm" data-rf="choose">Add results from a folder automatically</button> <span class="muted tiny">Pick the folder you save results to. It can't be Downloads itself, so make one inside it, such as Downloads\\DFS.</span></div>`;
  const nm = `<b>${esc(dir.name)}</b>`;
  if(state==='ask') return `<div class="lgfold"><button class="sm primary" data-rf="allow">Allow the ${esc(dir.name)} folder again</button> <span class="muted tiny">Your browser needs a tap before this page can read it. ${link('stop','Stop using it')}</span></div>`;
  return `<div class="lgfold tiny">${err ? `<span class="warn">${nm}: ${esc(err)}</span>` : `<span class="good">● Watching ${nm}</span> <span class="muted">New results there are added while this page is open.${count ? ` ${count} added so far.` : ''}</span>`} ${link('choose','Change')} · ${link('stop','Stop')}</div>`;
}
function bind(box){ box.querySelectorAll('[data-rf]').forEach(b=>b.onclick = e=>{ e.preventDefault(); ({choose, allow, stop})[b.dataset.rf](); }); }

const api = {scan, summary, isCandidate, fileKey, supported, start, html, bind, tick};
if(typeof module!=='undefined' && module.exports) module.exports = api; else root.ResultsFolder = api;
})(typeof window!=='undefined' ? window : globalThis);
