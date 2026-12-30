/* Balanced vs Maximum diversity on NBA showdowns (person, Dec 29, 2026): past slates were built in Sim Savant with Maximum
   diversity, new ones with Balanced. The card on the Backtest page lists the past slates, takes each one's pool built again
   with Balanced (ledger file sv_bal, next to sv_pool) and plays both pools through the Picker's rules on the same contests.

   A fair comparison needs both pools to come from the same projections. Lineups that are in both files tell: their "Proj" must
   match. Slates where it doesn't are shown apart and never count toward the verdict. */
(function(root){
'use strict';
const isNode = typeof module!=='undefined' && module.exports;
const L = isNode ? require('./ledger.js') : root.Ledger, SV = isNode ? require('./ss-backtest-core.js') : root.SsBacktestCore;
const FIRST = 30; // slates before the comparison says anything
const TOL = 0.21; // projections are rounded to 0.1

const etDay = ms => new Intl.DateTimeFormat('en-CA', {timeZone:'America/New_York', year:'numeric', month:'2-digit', day:'2-digit'}).format(new Date(ms));
// the same game on DK and FD, whose team codes differ (SAS / SA, GSW / GS, PHX / PHO): date + first two letters of each team
const gameKey = r => r.date+'|'+String((r.games||[])[0] || r.label || '').toUpperCase().split('@').map(t=>t.trim().slice(0, 2)).join('@');
/* The slates in the order to build them. No results are looked at, so the order can't favor either pool:
   1 = first pool was exported after the slate's day (like the new one will be), one site per game, DK and FD in turn
   2 = the same games on the other site
   3 = first pool was saved on the day, before lock: projections may have moved since */
function queue(slates){
  const all = Object.entries(slates).filter(([, r])=>L.balWanted(r)).map(([key, r])=>({key, r, done: !!r.files.sv_bal, skip: !!r.balSkip, after: etDay(r.files.sv_pool.at||0) > r.date}));
  const by = new Map(); for(const x of all){ const k = gameKey(x.r); if(!by.has(k)) by.set(k, []); by.get(k).push(x); }
  let turn = 0; for(const k of [...by.keys()].sort()){ const g = by.get(k).sort((a, b)=>a.r.site < b.r.site ? -1 : 1); let first = 0; if(g.length > 1) first = turn++ % g.length;
    g.forEach((x, i)=>{ x.group = !x.after ? 3 : i===first ? 1 : 2; }); }
  return all.sort((a, b)=>a.group-b.group || (a.r.date < b.r.date ? 1 : a.r.date > b.r.date ? -1 : 0) || (gameKey(a.r) < gameKey(b.r) ? -1 : gameKey(a.r) > gameKey(b.r) ? 1 : a.r.site < b.r.site ? -1 : 1));
}
/* Do two pools of one slate come from the same projections? a, b: Ledger.poolLineups. same = null when too few lineups are in both. */
function sameProj(a, b){
  let shared = 0, eq = 0, max = 0; for(const [k, p] of a){ const q = b.get(k); if(q===undefined || !isFinite(p) || !isFinite(q)) continue; shared++; const d = Math.abs(p-q); if(d <= TOL) eq++; if(d > max) max = d; }
  return {shared, max, same: shared < 20 ? null : eq >= 0.98*shared};
}
/* items: prepared slates (SV.prepareItem) with S = first (Maximum) pool, Z = {S, slate} = Balanced pool, same = sameProj().same.
   Returns {rows: [{text, current, plain, fair, all}], fair, all (slate counts)}; fair / all = {e, m} from SV.compareBoth:
   Balanced against Maximum under the same rule, for your entries (e) and contest max (m). */
function compare(items){
  SV.setSport('NBA', 'showdown');
  const F = SV.start(items), rules = [{...SV.CURRENT}, ...SV.h2h().filter(r=>r.pool!=='zero' && !SV.isCurrent(r))], fairKeys = new Set(items.filter(it=>it.same===true).map(it=>it.key)), rows = [];
  const add = (text, bal, max, x) => rows.push({text, ...x, shortBal: bal.short, shortMax: max.short, all: SV.compareBoth(F, bal, max), fair: SV.compareBoth(F, bal, max, s=>fairKeys.has(s)), rev: x.current ? SV.compareBoth(F, max, bal, s=>fairKeys.has(s)) : null});
  for(const r of rules){ const max = SV.addRule(F, items, {...r, pool:'default'}), bal = SV.addRule(F, items, {...r, pool:'zero'}); if(max && bal) add(SV.ruleText(r, 'showdown'), bal, max, {current: SV.isCurrent(r)}); }
  add('No diversification (top lineups in order)', F.plain0, F.plain, {plain: true});
  return {rows, fair: fairKeys.size, all: items.length};
}
/* A pool wins only when, under the current rules and in both modes, it has the higher ROI per slate, is ahead in dollars even
   without its best day, wins more slates than it loses, and redrawing the days keeps it ahead at least 80% of the time. */
function verdict(R){
  const c = R.rows.find(x=>x.current); if(!c || !R.fair) return {k:'none', text:'No slate with matching projections yet.'};
  const M = [c.fair.e, c.fair.m].filter(Boolean);
  if(M.every(o=>o.same)) return {k:'tie', text:'Both pools gave the same results.'};
  if(R.fair < FIRST) return {k:'early', text:`Too early to call: ${R.fair} of ${FIRST} slates.`};
  const wins = o => o.roi > o.curRoi && o.trimDiff > 0 && o.beat > o.worse && !!o.luck && o.luck.usd >= 0.8;
  const bal = M.every(wins), max = [c.rev.e, c.rev.m].filter(Boolean).every(wins); // rev = Maximum against Balanced, so its own best day is the one left out
  return bal ? {k:'bal', text:'Balanced did better, in both modes and without its best day.'} : max ? {k:'max', text:'Maximum did better, in both modes and without its best day.'} : {k:'tie', text:'No clear difference: neither pool wins every check.'};
}
const api = {FIRST, gameKey, queue, sameProj, compare, verdict};
if(isNode){ module.exports = api; return; }
root.Diversity = api;

// ---------- the card on the Backtest page (uses that page's text(), contestOf() and prepCache) ----------
const $ = id => document.getElementById(id), card = $('balanced'); if(!card || !L || !SV) return;
const esc = s => String(s==null?'':s).replace(/[&<>"]/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const pct = v => v==null || !isFinite(v) ? '–' : (v >= 0 ? '+' : '')+(v*100).toFixed(0)+'%';
const usd = v => (v > 0.5 ? '+' : v < -0.5 ? '-' : '')+'$'+Math.abs(Math.round(v||0)).toLocaleString();
const dayOf = ymd => new Date(ymd+'T12:00Z').toLocaleDateString('en-US', {month:'short', day:'numeric', timeZone:'UTC'});
const tick = () => new Promise(r=>setTimeout(r, 0));
const GROUP = {1: ['Start here', 'one site per game; your first pool was also exported after the games, so the two should match'], 2: ['Then the same games on the other site', ''], 3: ['Last', 'your first pool was saved before lock, so projections may have changed since; a slate only counts if they match']};
const NAME = {bal:'good', max:'good', tie:'', early:'muted', none:'muted'};
let busy = false, last = null; const open = {1: true};
function paint(){
  const Q = queue(L.load().slates), live = Q.filter(x=>!x.skip || x.done), done = live.filter(x=>x.done).length; card.hidden = !Q.length;
  const goal = Math.min(FIRST, live.length);
  $('dvCount').innerHTML = `<b>${done} of ${live.length}</b> slates have a Balanced pool. <span class="muted">${done < goal ? `The first ${goal} are enough for a first read.` : 'Enough for a read; every further slate makes it firmer.'}</span><div class="prog" style="margin-top:6px"><i style="width:${live.length ? Math.round(done/live.length*100) : 0}%"></i></div>`;
  $('dvRun').disabled = busy || !done; $('dvAdd').disabled = busy;
  $('dvList').innerHTML = [1,2,3].map(g=>{ const xs = live.filter(x=>x.group===g), need = xs.filter(x=>!x.done); if(!xs.length) return '';
    return `<details class="gbox" data-g="${g}"${open[g] ? ' open' : ''}><summary>${GROUP[g][0]} <span class="muted tiny">${need.length ? need.length+' to build' : 'all done'}${GROUP[g][1] ? ' · '+GROUP[g][1] : ''}</span></summary><div class="svt"><table class="small dvt">${need.map(x=>`<tr><td class="nw">${esc(dayOf(x.r.date))}</td><td class="nw ${x.r.site==='FD' ? 'sFD' : 'sDK'}">${esc(x.r.site)}</td><td class="nw"><b>${esc(x.r.label)}</b></td><td class="nw"><button class="sm" data-dvadd="${esc(x.key)}">+ pool</button> <button class="sm" data-dvskip="${esc(x.key)}" title="Take this slate off the list">Skip</button></td></tr>`).join('')}</table></div></details>`; }).join('');
  $('dvList').querySelectorAll('details').forEach(d=>d.ontoggle = ()=>{ open[d.dataset.g] = d.open; });
  $('dvList').querySelectorAll('[data-dvadd]').forEach(b=>b.onclick = ()=>L.pickFiles('.csv,text/csv', false, async ([f])=>{ if(!f) return; try{ const r = await L.placeBalanced(b.dataset.dvadd, f); say(esc(r.msg), r.warn ? 'warn' : 'good'); }catch(e){ say(esc(e.message), 'warn'); } paint(); }));
  $('dvList').querySelectorAll('[data-dvskip]').forEach(b=>b.onclick = ()=>{ const k = b.dataset.dvskip, r = L.load().slates[k]; L.skipBalanced(k); paint(); say(`Skipped ${esc(r.site+' '+r.label)}. <a href="#" id="dvUndo">Undo</a>`, 'muted'); $('dvUndo').onclick = e=>{ e.preventDefault(); L.skipBalanced(k, false); say(''); paint(); }; });
}
const say = (t, c) => { $('dvMsg').innerHTML = t ? `<span class="${c||''}">${t}</span>` : ''; };
async function addMany(files){
  if(!files.length || busy) return; busy = true; paint();
  try{ const r = await L.addSavantPools(files, t=>say(esc(t), 'muted'), {balanced: true}); say(`${r.ok} pool${r.ok===1?'':'s'} added${r.bad ? ', '+r.bad+' not added' : ''}. ${r.msgs.map(m=>'<br>'+esc(m)).join('')}`, r.bad ? 'warn' : 'good'); }
  catch(e){ say(esc(e.message), 'warn'); } finally{ busy = false; paint(); }
}
async function run(){
  if(busy) return; busy = true; paint(); $('dvOut').innerHTML = ''; const bar = $('dvProg'), step = (t, f) => { say(esc(t), 'muted'); bar.hidden = false; bar.firstElementChild.style.width = Math.round(f*100)+'%'; };
  try{
    const Q = queue(L.load().slates).filter(x=>x.done), items = [], notes = [], used = new Set();
    for(let i=0;i<Q.length;i++){ const {key, r} = Q[i], f = r.files, name = `${r.date} ${r.site} ${r.label}`; step(`Loading slate ${i+1} of ${Q.length}: ${name}…`, i/Q.length*0.8); await tick();
      try{ const ent = await text(f.entries), a = await text(f.sv_pool), b = await text(f.sv_bal), P = t => SV.prepareItem({poolText: t, entText: ent, projText: '', savant: true, namesText: '', games: 1}), A = P(a), B = P(b);
        if(A.skip || B.skip){ notes.push(`${name}: ${A.skip || 'Balanced pool: '+B.skip}`); continue; }
        const cs = []; for(const c of Object.values(r.contests||{}).filter(c=>c.result)){ try{ const C = await contestOf(c, used), fit = SV.contestFits(C, A.slate); if(fit!=null && fit < 0.8) continue; cs.push(C); }catch(e){ notes.push(`${name} ${c.name||c.id}: ${e.message}`); } }
        if(!cs.length){ notes.push(`${name}: no readable standings`); continue; }
        const q = sameProj(L.poolLineups(a), L.poolLineups(b));
        items.push({key, site: r.site, sport: 'NBA', date: r.date, label: r.label, S: A.S, slate: A.slate, Z: {S: B.S, slate: B.slate}, cs, recs: Object.values(r.contests||{}), same: q.same, n: [A.S.rows.length, B.S.rows.length]});
      }catch(e){ notes.push(`${name}: ${e.message}`); } }
    if(!items.length) throw new Error('None of those slates could be read. '+notes.join(' · '));
    step(`Playing both pools on ${items.length} slates…`, 0.9); await tick();
    last = {R: compare(items), items, notes}; for(const k of [...prepCache.keys()]) if(/^c\|/.test(k) && !used.has(k)) prepCache.delete(k);
    say(''); render();
  }catch(e){ console.error(e); say(esc(e.message), 'warn'); }
  finally{ bar.hidden = true; busy = false; paint(); }
}
const MODES = [['e','Your entries'], ['m','Contest max']];
const med = a => { const s = [...a].sort((x, y)=>x-y); return s[Math.floor((s.length-1)/2)]||0; };
const moved = () => last.items.filter(x=>x.same===false), unsure = () => last.items.filter(x=>x.same==null);
const nm = x => `${x.date} ${x.site} ${x.label}`;
function render(){
  const {R, items, notes} = last, V = verdict(R), cur = R.rows.find(x=>x.current);
  const line = (x, k, set) => { const o = x[set][k]; return `<td class="nw">${pct(o.curRoi)}</td><td class="nw"><b>${pct(o.roi)}</b></td><td class="nw">${o.beat} / ${o.worse}</td><td class="nw">${usd(o.diff)}</td><td class="nw">${usd(o.trimDiff)}</td><td class="nw">${o.curTop1} / ${o.top1}</td>`; };
  const head = f => `<tr><th>${f}</th><th>Maximum ROI</th><th>Balanced ROI</th><th title="Slates where Balanced did better / worse">Balanced better / worse</th><th>Balanced ahead by</th><th title="Without the day that helped Balanced most">Without best day</th><th>Top 1%: Max / Bal</th></tr>`;
  let h = `<h4 style="margin:12px 0 4px">Result</h4><div><b class="${NAME[V.k]}">${esc(V.text)}</b></div><div class="small muted">${R.fair} slate${R.fair===1?'':'s'} with matching projections count. Your Picker's current rules on both pools, same contests, ROI per slate. Typical pool size: ${med(items.map(x=>x.n[0])).toLocaleString()} Maximum, ${med(items.map(x=>x.n[1])).toLocaleString()} Balanced.</div>`;
  if(R.fair) h += `<div class="svt"><table class="tbl small">${head('Current rules')}${MODES.map(([k, n])=>`<tr><td>${n}</td>${line(cur, k, 'fair')}</tr>`).join('')}</table></div>`+
    `<details class="more"><summary>Same check with other rules</summary>${MODES.map(([k, n])=>`<div class="svt"><table class="tbl small">${head(n)}${R.rows.filter(x=>!x.current).map(x=>`<tr><td>${esc(x.text)}</td>${line(x, k, 'fair')}</tr>`).join('')}</table></div>`).join('')}</details>`;
  if(R.all > R.fair) h += `<div class="small" style="margin-top:8px"><span class="warn">${R.all-R.fair} not counted:</span> ${[...moved().map(x=>nm(x)+' (projections changed)'), ...unsure().map(x=>nm(x)+' (too few lineups in both pools to check)')].map(esc).join(' · ')}</div>`;
  if(notes.length) h += `<div class="small warn" style="margin-top:6px">Left out: ${esc(notes.join(' · '))}</div>`;
  h += '<div class="row" style="margin-top:8px"><button class="sm" id="dvCopy">Copy results</button><span class="small" id="dvCopied"></span></div>';
  $('dvOut').innerHTML = h; $('dvCopy').onclick = async ()=>{ try{ await navigator.clipboard.writeText(exportText()); $('dvCopied').textContent = 'Copied.'; }catch(e){ $('dvCopied').textContent = 'Could not copy.'; } };
}
function exportText(){
  const {R, items, notes} = last, o1 = (x, set) => MODES.map(([k, n])=>{ const o = x[set][k]; return `${n}: Max ${pct(o.curRoi)} vs Bal ${pct(o.roi)}, Bal better/worse ${o.beat}/${o.worse}, ahead ${usd(o.diff)} (${usd(o.trimDiff)} w/o best day), top1 ${o.curTop1}/${o.top1}, chance ahead ${o.luck ? pct(o.luck.usd).replace('+','') : 'too few days'}`; }).join(' | ');
  return [`BALANCED VS MAXIMUM DIVERSITY, NBA showdown: ${R.fair} slates with matching projections (${R.all} loaded). ${verdict(R).text}`, ...R.rows.map(x=>`${x.current ? 'CURRENT RULES' : x.text}: ${o1(x, 'fair')}`),
    R.all > R.fair ? `ALL ${R.all} SLATES, current rules: ${o1(R.rows.find(x=>x.current), 'all')}` : '', 'Slates: '+items.map(x=>nm(x)+(x.same===true ? '' : x.same===false ? ' (projections changed)' : ' (not checkable)')).join('; '), notes.length ? 'Left out: '+notes.join('; ') : ''].filter(Boolean).join('\n');
}
$('dvAdd').onclick = ()=>L.pickFiles('.csv,text/csv', true, addMany); $('dvRun').onclick = run;
card.addEventListener('dragover', e=>e.preventDefault()); card.addEventListener('drop', e=>{ e.preventDefault(); addMany([...(e.dataTransfer.files||[])]); });
window.addEventListener('ledger-change', ()=>{ if(!busy) paint(); });
paint(); if(location.hash==='#balanced') card.scrollIntoView();
})(typeof window!=='undefined' ? window : globalThis);
