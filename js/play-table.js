/* Play table (a button and pop-up on Slate Locks): what to play and skip per sport and slate type, from the latest backtests.

   The rows live in play-table.json (public, read fresh on every visit), so a new backtest only changes that file.
   Dollar amounts are never in that file or anywhere in this public repo: they are typed into the table, or filled in by
   a link ending in #spend=<row id>:<dollars>,... (browsers don't send that part to the server). They stay in
   localStorage "playSpend" {at, amounts:{<row id>: dollars}} and sync as settings/play-spend.json in the private
   History repo (SettingsSync, newest "at" wins).
*/
(function(root){
'use strict';
const LEVELS = {normal: ['🟢', 'normal size'], light: ['🟡', 'play light'], nodata: ['🔴', 'not enough data yet']};
const NAME = 'play-spend';
const amount = v => { const n = Math.round(Number(v)); return String(v).trim() !== '' && n >= 0 && n <= 100000 ? n : null; };
/* "#spend=nfl-sd:40,nba-sd:30" -> {'nfl-sd':40,'nba-sd':30}, or null when the link has none */
function parseSpend(hash){
  const m = /(?:^#|&)spend=([^&]*)/.exec(hash||''); if(!m) return null;
  let text; try{ text = decodeURIComponent(m[1]); }catch(e){ return null; }
  const out = {};
  for(const part of text.split(',')){ const p = /^([a-z0-9-]+):(\d+)$/.exec(part.trim()), n = p && amount(p[2]); if(p && n != null) out[p[1]] = n; }
  return Object.keys(out).length ? out : null;
}
const clean = s => { const amounts = {}; for(const [k,v] of Object.entries(s && s.amounts || {})){ const n = amount(v); if(n != null) amounts[k] = n; } return {at: Number(s && s.at)||0, amounts}; };
if(typeof module!=='undefined' && module.exports){ module.exports = {parseSpend, clean}; return; }

const read = (k,d) => { try{ const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; }catch(e){ return d; } };
const write = (k,v) => { try{ localStorage.setItem(k, JSON.stringify(v)); }catch(e){} };
const el = (tag, cls, text) => { const e = document.createElement(tag); if(cls) e.className = cls; if(text != null) e.textContent = text; return e; };
const sync = () => root.SettingsSync && root.SettingsSync.configured() ? root.SettingsSync : null;
const usable = t => t && Array.isArray(t.rows) && t.rows.every(r=>Array.isArray(r.sizes)) ? t : null;
let table = usable(read('playTable', null)), spend = clean(read('playSpend', null));

function save(changes){
  const amounts = {...spend.amounts};
  for(const [k,v] of Object.entries(changes)){ if(v == null) delete amounts[k]; else amounts[k] = v; }
  spend = {at: Date.now(), amounts}; write('playSpend', spend);
  if(sync()) sync().push(NAME, {amounts}, spend.at);
}
async function pull(){
  if(!sync()) return;
  try{
    const r = await sync().pull(NAME);
    if(r && r.at > spend.at){ spend = clean({at: r.at, amounts: r.value && r.value.amounts}); write('playSpend', spend); render(); }
    else if(spend.at && (!r || r.at < spend.at)) sync().push(NAME, {amounts: spend.amounts}, spend.at);
  }catch(e){}
}
async function load(){
  try{
    const r = await fetch('play-table.json', {cache: 'no-store'}); if(!r.ok) return;
    const t = usable(await r.json()); if(t){ table = t; write('playTable', t); render(); }
  }catch(e){} // offline: the last copy stays up
}
function render(){
  const box = document.getElementById('playTable'); if(!box || !table) return;
  if(box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return; // typing an amount: don't wipe it
  const d = [], day = new Date(table.updated+'T12:00Z').toLocaleDateString('en-US', {month: 'short', day: 'numeric', timeZone: 'UTC'});
  document.getElementById('playUpd').textContent = 'updated '+day;
  const t = el('table'), hr = el('tr'), head = el('thead'), body = el('tbody');
  for(const h of ['Slate', 'Contest size', 'Optimal entries per tournament', 'Skip', 'Per slate']){ const th = el('th', '', h); th.scope = 'col'; hr.append(th); }
  head.append(hr);
  const nb = v => String(v).replace(/(\d)-(?=\d)/g, '$1\u2011'); // keep "2-20" on one line
  for(const r of table.rows){
    // one line per contest size; the slate, skip and spend cells span them
    const lv = LEVELS[r.level] || ['', ''], name = el('td', 'pt-slate'), dot = el('span', '', lv[0]);
    dot.setAttribute('role', 'img'); dot.setAttribute('aria-label', lv[1]); dot.title = lv[1];
    name.append(dot, el('strong', '', r.slate));
    const skip = el('td', 'muted', nb(r.skip)), sp = el('td', 'pt-spend');
    if(r.spend) sp.textContent = r.spend;
    else {
      const l = el('label', '', '$'), i = el('input'); i.type = 'number'; i.min = 0; i.inputMode = 'numeric'; i.placeholder = '–';
      i.setAttribute('aria-label', 'Dollars per slate, '+r.slate); i.value = spend.amounts[r.id] ?? '';
      i.addEventListener('change', ()=>{ const n = amount(i.value); save({[r.id]: n}); i.value = n ?? ''; });
      l.append(i); sp.append(l);
    }
    r.sizes.forEach((z, k)=>{
      const tr = el('tr', k ? 'pt-more' : ''), cells = [el('td', '', nb(z.size)), el('td', '', nb(z.entries))];
      if(!k){ for(const c of [name, skip, sp]) c.rowSpan = r.sizes.length; cells.unshift(name); cells.push(skip, sp); }
      tr.append(...cells); body.append(tr);
    });
  }
  t.append(head, body); d.push(t);
  d.push(el('p', 'small muted', Object.values(LEVELS).map(x=>x.join(' ')).join(' · ')+'. '+(table.note||'')));
  if(table.change) d.push(el('p', 'small muted', table.change+'.'));
  box.replaceChildren(...d);
}
function takeLink(){
  const linked = parseSpend(location.hash); if(!linked) return;
  save(linked); history.replaceState(null, '', location.pathname+location.search); render(); open(); // so you see what it filled in
}
const dlg = document.getElementById('playDlg');
function open(){ if(dlg && !dlg.open) dlg.showModal(); }
// an amount you were still typing is saved first, however the pop-up is closed
const keep = () => { if(dlg.contains(document.activeElement)) document.activeElement.blur(); };
if(dlg){
  document.getElementById('playBtn').onclick = open;
  document.getElementById('playClose').onclick = ()=>{ keep(); dlg.close(); };
  dlg.addEventListener('cancel', keep); // Escape
  dlg.addEventListener('click', e=>{ if(e.target===dlg){ keep(); dlg.close(); } }); // outside it
}
takeLink(); render(); load(); pull();
window.addEventListener('hashchange', takeLink); // the link opened while this page is already up: the browser doesn't reload
document.addEventListener('visibilitychange', ()=>{ if(!document.hidden){ load(); pull(); } });
})(typeof window!=='undefined' ? window : globalThis);
