/* Small settings shared across devices (Backtest "Values to try"), through the Dupe Checker History sync repo.

   With History sync set up (localStorage "dupeSync": a private repo + token), each setting is one JSON file:
     settings/<name>.json      {format, version, at, value}
   The newest "at" wins. Without sync set up nothing happens and the setting stays on this device only.
*/
(function(root){
'use strict';
const API = 'https://api.github.com', FORMAT = 'dfs-settings', VERSION = 1;
const cfg = () => { try{ const c = JSON.parse(localStorage.getItem('dupeSync')||'null'); return c && c.token && c.repo ? c : null; }catch(e){ return null; } };
const b64 = t => { const b = new TextEncoder().encode(t); let s = ''; for(let i=0;i<b.length;i+=0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i+0x8000)); return btoa(s); };
const unb64 = s => { const bin = atob(s.replace(/\s/g,'')), out = new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) out[i] = bin.charCodeAt(i); return new TextDecoder().decode(out); };
const path = name => `/repos/${cfg().repo}/contents/settings/${encodeURIComponent(name)}.json`;
/* A request that gets no answer (a phone that was in another app) ends after 30 seconds instead of never */
const limit = () => typeof AbortSignal!=='undefined' && AbortSignal.timeout ? AbortSignal.timeout(30e3) : undefined;
async function gh(p, {method='GET', body}={}){
  const r = await fetch(API+p, {method, cache:'no-store', signal: limit(), body: body ? JSON.stringify(body) : undefined,
    headers: {Authorization: 'Bearer '+cfg().token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(body ? {'Content-Type':'application/json'} : {})}});
  if(r.status===404) return null;
  if(!r.ok) throw new Error('GitHub '+r.status);
  return r.json();
}
/* -> {at, value, sha} or null (no file yet). Throws when GitHub can't be reached. */
async function pull(name){
  if(!cfg()) return null;
  const j = await gh(path(name)); if(!j) return null;
  const d = JSON.parse(unb64(j.content||''));
  return d && d.format===FORMAT ? {at: Number(d.at)||0, value: d.value, sha: j.sha} : null;
}
const chains = {}, TRIES = 8;
const pause = i => new Promise(r => setTimeout(r, 500*(i+1) + Math.random()*1000)); // 0.5-1.5 s, growing by 0.5 s
const temporary = e => { const m = /^GitHub (\d+)$/.exec(e.message); return !m || ['409','422','429'].includes(m[1]) || +m[1] >= 500; }; // no status = no connection
/* Write the value (newest wins: an older write than the one in the repo is dropped). Resolves true when saved.
   GitHub refuses a write with 409 whenever anything else was committed at the same moment, also to other files.
   Adding a day's entries files commits about once a second for a minute, so wait a growing moment between tries. */
function push(name, value, at){
  if(!cfg()) return Promise.resolve(false);
  const run = async () => {
    for(let tries=0; tries<TRIES; tries++){
      if(tries) await pause(tries-1);
      let cur = null; try{ cur = await gh(path(name)); }catch(e){ if(!temporary(e)) return false; continue; }
      let sha = null; if(cur){ sha = cur.sha; try{ const d = JSON.parse(unb64(cur.content||'')); if(d && Number(d.at) > at) return false; }catch(e){} }
      try{ await gh(path(name), {method:'PUT', body:{message:'settings: '+name, content: b64(JSON.stringify({format:FORMAT, version:VERSION, at, value})), ...(sha ? {sha} : {})}}); return true; }
      catch(e){ if(!temporary(e)) return false; } // someone else wrote in between: read again
    }
    return false;
  };
  return chains[name] = (chains[name]||Promise.resolve()).then(run, run);
}
/* Change a value several devices write to: change(value there now, or null) -> the new value. Read and written as one step: when
   another device writes in between, GitHub refuses and it starts again from what's there then. Resolves true when saved. */
function update(name, change){
  if(!cfg()) return Promise.resolve(false);
  const run = async () => {
    for(let tries=0; tries<TRIES; tries++){
      if(tries) await pause(tries-1);
      try{
        const cur = await gh(path(name)); let d = null; if(cur) try{ d = JSON.parse(unb64(cur.content||'')); }catch(e){}
        const value = change(d && d.format===FORMAT ? d.value : null), at = Math.max(Date.now(), (d && Number(d.at) || 0)+1);
        await gh(path(name), {method:'PUT', body:{message:'settings: '+name, content: b64(JSON.stringify({format:FORMAT, version:VERSION, at, value})), ...(cur ? {sha: cur.sha} : {})}}); return true;
      }catch(e){ if(!temporary(e) || (typeof navigator!=='undefined' && navigator.onLine===false)) return false; }
    }
    return false;
  };
  return chains[name] = (chains[name]||Promise.resolve()).then(run, run);
}
/* Read any JSON file of the History repo (e.g. the alert relay's relay/ntfy-sent.json) -> parsed JSON or null. */
async function readFile(p){
  if(!cfg()) return null;
  const j = await gh(`/repos/${cfg().repo}/contents/${p.split('/').map(encodeURIComponent).join('/')}`); if(!j) return null;
  return JSON.parse(unb64(j.content||''));
}
const api = {pull, push, update, readFile, configured: ()=>!!cfg()};
if(typeof module!=='undefined' && module.exports) module.exports = api; else root.SettingsSync = api;
})(typeof window!=='undefined' ? window : globalThis);
