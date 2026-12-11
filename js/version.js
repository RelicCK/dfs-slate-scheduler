/* Version badge next to the page tabs: which merged change (PR number) this page is, and when it went live (ET).
   No version file to bump: GitHub Pages stamps every file with its deploy time (Last-Modified), and the latest
   commits on main (public GitHub API, cached a few minutes) give the PR numbers. The loaded copy = the newest PR
   merged before its deploy time. A fresh no-cache look at the live page tells whether a newer copy is up
   (tap to reload) or still deploying. Hover (or tap) the badge for the scripts this page actually loaded. */
(function(){
'use strict';
const REPO = 'RelicCK/dfs-slate-scheduler', CACHE = 'appVersionCommits', TTL = 3*60*1000;
const fmt = d => d.toLocaleString('en-US', {timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'});
const prOf = msg => { const m = /\(#(\d+)\)\s*$/m.exec(String(msg||'').split('\n')[0]) || /Merge pull request #(\d+)/.exec(String(msg||'')); return m ? Number(m[1]) : null; };
function badge(){
  const nav = document.querySelector('.apptabs'); if(!nav) return null;
  const b = document.createElement('span'); b.id = 'appVersion';
  b.style.cssText = 'font-size:11px;color:var(--muted,#888);margin-left:8px;white-space:nowrap;cursor:default;align-self:center';
  nav.insertAdjacentElement('afterend', b); return b;
}
async function commits(){
  try{ const c = JSON.parse(localStorage.getItem(CACHE)||'null'); if(c && Date.now()-c.t < TTL) return c.list; }catch(e){}
  const r = await fetch(`https://api.github.com/repos/${REPO}/commits?sha=main&per_page=20`, {headers: {Accept: 'application/vnd.github+json'}});
  if(!r.ok) throw new Error('GitHub '+r.status);
  const list = (await r.json()).map(x=>({pr: prOf(x.commit.message), at: Date.parse(x.commit.committer.date)})).filter(x=>x.pr);
  try{ localStorage.setItem(CACHE, JSON.stringify({t: Date.now(), list})); }catch(e){}
  return list;
}
async function liveTime(){
  try{ const r = await fetch(location.pathname, {method: 'HEAD', cache: 'no-store'}); const h = r.headers.get('last-modified'); return h ? Date.parse(h) : null; }catch(e){ return null; }
}
async function run(){
  const b = badge(); if(!b) return;
  const loaded = Date.parse(document.lastModified) || null;
  const scripts = [...document.scripts].map(s=>s.getAttribute('src')).filter(Boolean).map(s=>s.replace(/^js\//,'')).join(', ');
  const tip = extra => `${extra ? extra+'\n' : ''}This copy went live ${loaded ? fmt(new Date(loaded))+' ET' : '(time unknown)'}.\nScripts loaded: ${scripts || 'none'}`;
  b.textContent = loaded ? 'updated '+fmt(new Date(loaded)) : ''; b.title = tip();
  let list = [], live = null;
  try{ [list, live] = await Promise.all([commits(), liveTime()]); }catch(e){ live = await liveTime(); }
  // the loaded copy: newest PR merged before it went live (Pages deploys a minute or two after the merge)
  const mine = loaded ? list.find(x=>x.at <= loaded + 30*1000) : list[0];
  const newest = list[0];
  let txt = mine ? `v${mine.pr} · ${fmt(new Date(loaded || mine.at))}` : b.textContent, extra = '';
  if(newest && mine && newest.pr !== mine.pr){
    if(live && loaded && live > loaded + 1000){ txt += ` · v${newest.pr} is live: tap to reload`; b.style.color = 'var(--accent,#2563eb)'; b.style.cursor = 'pointer';
      b.onclick = ()=>{ const u = new URL(location.href); u.searchParams.set('v', String(newest.pr)); location.replace(u.toString()); }; extra = `v${newest.pr} was merged ${fmt(new Date(newest.at))} ET and is live.`; }
    else { txt += ` · v${newest.pr} deploying…`; extra = `v${newest.pr} was merged ${fmt(new Date(newest.at))} ET; GitHub Pages takes a minute or two.`; }
  }
  b.textContent = txt; b.title = tip(extra);
  if(!b.onclick) b.onclick = ()=>alertTip(b);
}
// on a phone there's no hover: tap shows the details under the badge for a few seconds
function alertTip(b){
  let d = document.getElementById('appVersionTip'); if(d){ d.remove(); return; }
  d = document.createElement('div'); d.id = 'appVersionTip'; d.textContent = b.title;
  d.style.cssText = 'white-space:pre-wrap;font-size:11px;color:var(--muted,#888);margin-top:4px';
  (b.closest('.top') || b.parentElement).insertAdjacentElement('afterend', d); setTimeout(()=>d.remove(), 8000);
}
if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
})();
