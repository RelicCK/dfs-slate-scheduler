// node tests/slate-status-tests.js
const S = require('../js/slate-status.js'); let bad = 0, n = 0;
const t = (name, ok) => { n++; if(!ok){ bad++; console.log('FAIL', name); } };
const now = 1000, rec = {c:['11','12'], at: 500, n:'computer'};
t('file found by contest ID, newest wins', S.fileFor([12], [rec, {c:['12'], at: 700}, {c:['99'], at: 900}]).at===700);
t('no file for another slate', S.fileFor(['5'], [rec])===null);
t('broken records are skipped', S.fileFor(['11'], [null, {}, rec])===rec);
t('needs pool', S.status({lock: 2000, now})==='pool');
t('file ready', S.status({lock: 2000, now, rec})==='file');
t('opened the upload page', S.status({lock: 2000, now, rec, opened: 600})==='sent');
t('a newer file asks for a new upload', S.status({lock: 2000, now, rec, opened: 400})==='file');
t('marked beats all', S.status({lock: 900, now, rec, done: true})==='up');
t('locked without a mark', S.status({lock: 900, now, rec})==='locked' && S.status({lock: 0, started: true, now})==='locked');
t('no start time yet is not locked', S.status({lock: 0, now})==='pool');
const DAY = [14, 14.5, 15.25, 17.5, 19, 20, 21, 21.67, 22, 22.5], near = (a,b,e=1e-6) => Math.abs(a-b) < e;
{ // every minute of a day: the now line is there, nothing jumps, times stay in order
  let was = null, line = true, jump = 0, order = true;
  for(let m=0; m<22.5*60; m++){ const now = m/60, x = S.scale({locks: DAY, now}), p = x.pos(now); if(!(p>=0 && p<100 && x.start<=now)) line = false;
    const ps = DAY.filter(h=>h>now).map(x.pos); if(ps.some((v,i)=>v<=(i ? ps[i-1] : p) || v>100)) order = false;
    if(was) for(const h of DAY) if(h>now) jump = Math.max(jump, Math.abs(x.pos(h)-was.pos(h))); was = x; }
  t('scale: the now line always shows', line); t('scale: locks stay in order, after now', order); t('scale: never jumps, also when a lock passes', jump<1.2, jump); }
t('scale: a little room before now', near(S.scale({locks: DAY, now: 14.6}).pos(14.6), 5));
{ const f = h => { const x = S.scale({locks: DAY, now: h}); return x.pos(15.25)-x.pos(h); }; t('scale: the gap to the next lock shrinks', f(14.6)>f(14.8) && f(14.8)>f(15.1) && f(15.1)>0); }
{ const x = S.scale({locks: DAY, now: 8}), w = (a,b) => x.pos(b)-x.pos(a); t('scale: a long wait is cut once, in its middle', x.cuts.length===1 && x.cuts[0].from===8.5 && x.cuts[0].to===13);
  t('scale: 6 hours drawn as 3', near(w(8,14), 3*w(20,21))); t('scale: the hour before the lock keeps its width', near(w(13,14), w(20,21))); }
t('scale: no cut within 3 hours', S.scale({locks: DAY, now: 11.1}).cuts.length===0);
{ const x = S.scale({locks: [13, 20], now: null}); t('scale: another day starts before its first lock', x.start===12 && x.cuts.length===1); }
{ const x = S.scale({locks: DAY, now: 18, all: true}); t('scale: finished slates shown too', x.start===13 && x.pos(18)>x.pos(17.5)); }
{ const x = S.scale({locks: [22.5], now: 22.4}); t('scale: at least 4 hours, inside the day', near(x.end-x.start, 4) && x.end===23); const y = S.scale({locks: [.2], now: .1}); t('scale: just after midnight', y.start===0 && y.end===4); }
t('scale: every lock is over', S.scale({locks: [13], now: 21, all: true}).pos(21) < 100);
const lab = (w, ...p) => S.labels(p.map(([x,text])=>({x,text})), w).map(l=>l.text).join('|');
t('9:40 and 10 apart on a wide graph', lab(900, [70,'9:40'], [74,'10'])==='9:40|10');
t('joined on a narrow one', lab(220, [70,'9:40'], [74,'10'])==='9:40 · 10');
t('joining goes back as far as needed', lab(160, [55,'7'], [66,'8'], [77,'9'], [85,'9:40'], [89,'10'])==='7 · 8 · 9 · 9:40 · 10');
t('no width measured yet: no crash', S.labels([{x:1,text:'2'}], 0)[0].x===0);
const tip = (sport, type) => (S.tipFor({sport, type})||{}).text||'';
t('tip: NBA showdown on both sites', tip('NBA','Showdown')==='Build with Balanced diversity' && tip('NBA','Single game')===tip('NBA','Showdown'));
t('tip: nothing else', !tip('NBA','Classic') && !tip('NHL','Showdown') && !tip('CFB','Single game') && !tip('NBA'));
console.log(`${n-bad} of ${n} passed`); process.exit(bad ? 1 : 0);
