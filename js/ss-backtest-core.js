/* Savant Score backtest: calculation core (no DOM). Loaded by backtest.html and by tests/ss-backtest-tests.js.

   Reruns the Savant Score Picker (ss-score-core.js) on every ledger slate that has a pool and finished standings, with
   many diversification rules, and scores the picks against the real contests the same way the Backtest tab does
   (payouts from the Dupe Checker model), except that your picks go in together and share the prizes (jointScore).

   Pools: 'sv_pool' = a Savant Score pool (Sim Savant export sorted by Savant Score, saved by the Savant Score page or
   "+ Savant pool"). 'pool' = an older Sim Savant pool, which comes sorted by Top 1% (stand-in: diversification rules
   tried on a different ranking; never mixed with Savant Score results).

   A rule: {cap, cpt, uniques, depth, pair, chalk}
   - cap (every player, captain or flex): 'current' (the page's rule: showdown pool share +5 points with a 5% min cap;
     classic one flat cap = avg pool share of the top 3), 'share+T' (pool share + T points, min cap 5%), 'share*M'
     (pool share x M, min cap 5%), 'hard P' (P% for everyone), 'top3' (classic flat cap), 'field*M' (projected field
     ownership x M, min cap 5%; needs a projections file), 'none'.
   - cpt (showdown captains, by their captain pool share / captain ownership): 'same' (the cap rule), 'hard P', 'none'.
   - uniques: players different from every other pick (a captain swap of the same players counts as 0).
   - depth: % of the pool (by its order) used before the no-limit step; steps as the page (SS.schedule): showdown top
     depth/2 at +0/+5/+10 points, then top depth at +10/+20/+40; classic top 2.5 x depth at +0, then +5/+10/+20/+40 there;
     then no limit anywhere.
   - pair: no two players together in more than pair% of the picks (null = off). Loosens with the caps.
   - chalk: skip the chalkiest chalk% of the pool by total ownership (pool "Own" column) until the no-limit step.
   - split (showdown): true = the page's contest-size split (Dec 22, person said yes: 'current' has to be what the page
     plays). Small multi-entry contests (under 5,000, told apart as the Picker does: smallRec) get their own pick with
     the sport's small-contest rule (smallRule); large GPPs + single entry get the rule itself. Without it, one rule for
     every contest.
   - dig (Dec 25): how deep to go and what gives when the pool runs out (digSteps), in place of the page's steps; only the
     dig test (digRun) sets it.
   - uf (NBA showdown, Dec 25): true = when lineups run out, 1 player different is allowed before any cap loosens (the page's
     uniqDrop; only matters where the rule asks for 2+ different: NBA's small contests).
   Lineups are handed out as the page's upload file does: one pick for all your entries on the slate, contests with the
   fewest entries first (single-entry contests get the same picks, as on the page). */
(function(root){
'use strict';
const isNode = typeof module!=='undefined' && module.exports;
const SS = isNode ? require('./ss-score-core.js') : root.SsScoreCore;
const PC = isNode ? require('./picker-core.js') : root.PickerCore;
const BC = isNode ? require('./backtest-core.js') : root.BacktestCore;

const BASE = {cap:'current', cpt:'same', minCap:SS.DEFAULTS.minCap, uniques:1, depth:SS.DEFAULTS.depth, pair:null, chalk:null, order:'savant', fill:'loosen', pool:'default'};
/* The current rules of the run's sport and format (setSport). Same object, updated in place: NHL classic (Dec 17) =
   cap 'current' (no player cap there), 2 players different, top 500 re-picked by P90. */
const CURRENT = {...BASE};
// pool: 'default' = the Savant pool exported with the default min salary, 'zero' = the one exported with min salary 0
// (only in a run that compares both; the page sets that list)
const KNOBS = ['cap','cpt','minCap','uniques','depth','pair','chalk','order','fill','pool'];
// Values to try, as typed in the boxes (comma lists). Showdown and classic have their own lists.
/* Values in [brackets] are tried alone (the current rules with only that changed), not mixed with everything else,
   which keeps the grid small. Friend's study (Dec 14, 249 slates, all sports, 150 lineups): plain Savant top 150 +4.9%,
   flat 30% +9.4% (132 slates short), share x2 +8.0%, flat 40% +7.8%, share+20 +5.1%, flat 50% +5.0%, x1.5 +3.7%,
   x1.25 -1.5% (his "Nx pool exposure" = ONE flat cap = N x the most-exposed player's pool share: top1*N here; share*N is
   the per-player version), re-pick top 500/1000 by P90 or Top 1% worse, min 2 uniques -4%, 3 uniques -19%. */
const LISTS = {
  showdown: {cap:'current, top1*1.25, top1*1.5, top1*2, top1+20, share+0, [share+3], share+5, [share+8], share+10, [share+20], [share*1.25], [share*1.75], share*2, hard 30, hard 40, hard 50, [hard 60], field*2, [field*3], none', cpt:'same, share+10, hard 25, [share+0], [hard 15], [hard 35], [none]', minCap:'5, [2], [10]', uniques:'1, 2, [3]', depth:'10, 25, [5], [100]', pair:'off, [50]', chalk:'off, [10]', order:'savant, p90 500, [p90 1000], [top1 500], [top1 1000]', fill:'loosen, stop'},
  classic: {cap:'current, top1*1.25, top1*1.5, top1*2, top1+20, top2, top5, top3*0.8, top3*0.9, top3*1.1, top3*1.2, [share+5], [share+10], share*1.5, share*2, hard 20, hard 30, hard 40, hard 50, [field*2], [field*3], none', cpt:'same', minCap:'5', uniques:'1, 2, [3]', depth:'10, 25, [5], [100]', pair:'off, [50]', chalk:'off, [10]', order:'savant, p90 500, [p90 1000], [top1 500], [top1 1000]', fill:'loosen, stop'}};
const MIN_CAP = SS.DEFAULTS.minCap;
/* Head-to-head (showdown, Dec 17): the current rules vs the captain +10 candidates from the 55-slate run. Always in the
   showdown grid, so the head-to-head and its holdout run whatever the lists say. */
const H2H = [{...CURRENT, cap:'none', cpt:'share+10'}, {...CURRENT, cpt:'share+10'}];
/* Sport of the run (setSport): 'current' means the Savant Score page's showdown rule for that sport (SS.sdDefaults).
   NBA since Dec 17 = no player cap + captain share +10, so its head-to-head is the old rule (share x1.5) instead. */
let SPORT = '', SPORT_RAW = '', CL = '', FMT = '';
/* All sports (person, Dec 21: test all showdowns together, and all classics together, whatever the sport): setSport('ALL').
   'current' = each slate's own sport's current rule; a rule that changes one thing = each sport's current rule with that
   one thing changed (knobs left as the current rule follow each slate's sport). Each slate is run under its own sport
   (inSport), so the picks are the same as in that sport's own run. */
let ALL = false;
const isAll = sp => String(sp||'').toUpperCase()==='ALL';
function setSport(sp, fmt){
  ALL = isAll(sp); if(ALL) sp = '';
  SPORT = SS.sdSet(sp); SPORT_RAW = ALL ? 'ALL' : String(sp||'').toUpperCase(); FMT = fmt==='classic' ? 'classic' : fmt==='showdown' ? 'showdown' : ''; CL = FMT==='classic' ? SS.clSet(sp) : '';
  const d = SS.clDefaults(CL); delete CURRENT.g5; delete CURRENT.g24; delete CURRENT.per; delete CURRENT.g5p; delete CURRENT.split; delete CURRENT.uf;
  Object.assign(CURRENT, BASE, CL ? {uniques: d.uniques, order: d.repick > 0 ? 'p90 '+d.repick : 'savant', fill: d.clStop ? 'stop' : 'loosen'} : {});
  // NFL classic (Dec 20, person chose): each player also held to his pool share x clPer on every slate (5+ games too)
  if(CL && d.clPer > 0) CURRENT.per = d.clPer;
  // showdown: the page's contest-size split (NBA, NFL). All sports: on, and each slate's sport decides (forSport)
  if(FMT!=='classic' && (ALL || SS.sdDefaults(SPORT).sizeSplit)) { CURRENT.split = true; if(SS.sdDefaults(SPORT).sUniqDrop) CURRENT.uf = true; }
  // classic (Dec 19, person chose): 5+ game slates use the friend's flat cap = 2x the top player's pool share (the page's
  // bigMult rule), Savant order, 1 different; under 5 games the sport's own rule. Not NBA / NHL since Dec 23 (their set has bigMult 0: one rule on every slate)
  if(FMT==='classic' && d.bigMult > 0) CURRENT.g5 = 'top1*'+d.bigMult;
  // + every sport (Dec 20, person said yes): 5+ game slates also cap each player at his pool share x bigPer (g5p)
  if(CURRENT.g5 && d.bigPer > 0) CURRENT.g5p = d.bigPer;
}
// run fn with the globals set to one slate's sport (all-sports runs), then put the all-sports state back.
// fn gets the all-sports current rule, to tell which parts of a rule follow the slate's sport.
function inSport(sp, fn){
  const save = {SPORT, SPORT_RAW, CL, FMT, cur: {...CURRENT}};
  setSport(sp || '', FMT);
  try{ return fn(save.cur); }
  finally{ SPORT = save.SPORT; SPORT_RAW = save.SPORT_RAW; CL = save.CL; FMT = save.FMT; ALL = true;
    for(const k of Object.keys(CURRENT)) delete CURRENT[k]; Object.assign(CURRENT, save.cur); }
}
// rule r (written against the all-sports current rule allCur) for one sport: every part r leaves as allCur has it takes
// that sport's current value (CURRENT, inside inSport)
const SPORT_KEYS = () => [...KNOBS, 'g5', 'g5p', 'g24', 'per', 'split', 'uf'];
function forSport(r, allCur){
  const o = {...r};
  for(const k of SPORT_KEYS()) if(r[k]===allCur[k]){ if(CURRENT[k]===undefined) delete o[k]; else o[k] = CURRENT[k]; }
  return o;
}
/* The rule small contests get under split rule r (CURRENT = the slate's sport): the page's small-contest settings
   (SS.smallOpt) with every part r changes from the current rule changed here too, so "3 players different" on the current
   rules means 3 in every contest. null when r has no split or the sport doesn't split. */
function smallRule(r){
  if(!r || !r.split || FMT==='classic') return null;
  const d = SS.sdDefaults(SPORT); if(!d.sizeSplit) return null;
  const o = SS.smallOpt(d), page = {cap: o.noPlayerCap ? 'none' : d.sMult > 0 ? 'share*'+o.mult : 'current', cpt: o.cptCap==='share' ? 'share+'+o.cptTol : 'same',
    uniques: o.uniques, order: o.repick > 0 ? 'p90 '+o.repick : 'savant'}, s = {...r}; delete s.split;
  for(const k of Object.keys(page)) if(r[k]===CURRENT[k]) s[k] = page[k];
  return s;
}
/* Does the Picker play this contest with the small-contest rule? Same test as the page (PC.contestGroup: size estimated
   from the prize pool in the contest name and the fee, single entry by name). rec = the ledger record (raw fee), else the
   prepared contest C. A contest saved without its real name (added from standings only) goes by its real field size. */
function smallRec(rec, C){
  const x = rec || C || {}, name = String(x.name || (C && C.name) || '').trim();
  if(!name || /^contest \d+$/i.test(name)) return !!(C && C.std) && BC.sizeOf(C)==='small';
  return PC.contestGroup({contest: name, contestId: x.id, fee: !rec && C && C.free ? 0 : x.fee})==='small';
}
// the classic rule before Dec 19 (the sport's own rule on every slate, no 5+ game rule): the current rule without g5
const OLD = () => { const r = {...CURRENT}; delete r.g5; delete r.g24; delete r.g5p; return r; };
/* rule r without the per-player pool share limits (classic before Dec 20: flat caps only; NFL also on 1-4 games) */
const noPer = r => { const x = {...r}; delete x.per; delete x.g5p; return x; };
/* Head-to-head rules: showdown = H2H (NBA: the old share x1.5); classic = H2H_CL (hard 30% cap; NHL also the old
   top 3 avg flat cap rule). */
/* NFL showdown (Dec 17, 20-slate run): current x1.5 vs per-player cushion caps (pool share +10 / +20), captain cap as current. */
/* + (42-slate run, person said yes): no player cap + captain share +10, and captain share +10 + 2 players different on the
   MIN SALARY 0 pool (no player cap: the list's top1*2 flat cap = no cap in showdown). The min salary 0 rule only runs
   when Pools = both (grid skips it otherwise). */
/* + (Dec 20, person said sure after a 3-slate CFB run where it won every slate in both modes): pool share x1.5 (current)
   with the top 500 re-picked by P90. */
/* + (Dec 26, 66-slate run, person said yes): one flat cap = the top player's pool share + 20 points, in every contest = the
   grid's "flat cap = top player's pool share +20" (same rule id), which led that run with your entries but
   failed the holdout at contest max. A comparison only. */
const H2H_NFL = [{...BASE, cap:'share+10'}, {...BASE, cap:'share+20'}, {...BASE, cap:'none', cpt:'share+10'}, {...BASE, cap:'none', cpt:'share+10', uniques:2, pool:'zero'}, {...BASE, order:'p90 500'}, {...BASE, cap:'top1+20'}];
/* CFB showdown (Dec 24, 6-slate run, person said sure): the usual captain +10 rules + share x1.5 (current) with the top 500
   re-picked by P90, which led that run in both modes. A comparison only. */
/* + soccer showdown (Dec 30, 2-slate run, person said sure): the same rules as CFB; too few slates to judge. A comparison only. */
const H2H_CFB = [...H2H, {...BASE, order:'p90 500'}];
/* NBA showdown (Dec 17, 67-slate run): the old rule (share x1.5) and pool share x2 per player + 2 players different +
   top 500 re-picked by P90 (captain cap = the same x2 rule, caps loosen as usual). */
/* + (Dec 20, same CFB run): the old rule (share x1.5) with the top 500 re-picked by P90. */
/* (Dec 21, 78 slates, person said yes) share x2 + 2 different + P90 500 is now the Savant page's rule for SMALL NBA showdown
   contests (size split, like NFL). Since Dec 22 'current' plays that split, so the head-to-head also has the large-contest
   rule in every contest (BASE, the old 'current'), next to the small-contest rule in every contest. NFL the same. */
/* (Dec 25) + the rule before: the size split with players different never going down (no uf), first in the list. */
/* + (Dec 31, 131-slate run, person said yes): each player's pool share with no extra room (+0), 2 different, top 25% of the
   pool, caps loosen as usual, in every contest = the grid's mix (same rule id), which led that run at contest max but not
   with your entries. A comparison only. */
const H2H_NBA = [{...BASE, cap:'share*1.5'}, {...BASE, cap:'share*2', uniques:2, order:'p90 500'}, {...BASE, cap:'share*1.5', order:'p90 500'}, {...BASE, cap:'share+0', uniques:2, depth:25}];
/* Classic (Dec 18, person asked "what if I capped classic slates at 30%"; friend's study: flat 30% best, +9.4%):
   a hard 30% cap for every player, Savant Score order, 1 different. NHL classic also keeps the old top 3 flat rule and
   gets its current rule (no cap, 2 different, P90 500) with the hard 30% cap on top. */
/* NBA classic (Dec 18, 36-slate run, person said sure): also each player's own pool share +5 (per-player cap), which beat
   current on 19/36 (entries) and 20/36 (max) slates and won the holdout. Tracked to recheck at ~50 slates. */
/* NBA classic (Dec 20, 43-slate run, person said yes): share +5 IS the current rule now (1-4 game slates + unknown), so
   the head-to-head has the old rule instead: top 3 avg flat cap under 5 games (5+ game slates still 2x the top share). */
/* NHL classic (Dec 20, rerun: passed in both modes + holdout, person said yes): hard 50% IS the current rule now, so the
   head-to-head has the old NHL rule instead: no player cap (2 different, P90 500; 5+ game slates still 2x the top share). */
/* (before that) NHL classic (Dec 20, 23-slate run, person said yes): also the NHL rule (2 different, top 500 re-picked by P90) with a
   hard 50% cap for every player on every slate (no 5+ game rule), the grid's "hard 50%" that beat current on 17/23
   (entries) and 15/23 (max) slates but had only run in the big list, so it gets the per-rule holdout here. (PR 189 had
   it on Savant order + 1 different by mistake.) Defaults unchanged. */
/* + (Dec 22, 25-slate run, person said yes): the NHL rule (2 different, top 500 re-picked by P90) with a flat cap of 2x the
   top player's pool share on EVERY slate (no 5+ game rule) = the grid's "flat cap = top player's pool share x2", which
   beat current on 14/25 slates in both modes and won the holdout. Built on OLD(), not CURRENT, so 5+ game slates keep
   the 2 different + P90 too. Defaults unchanged. */
/* + NHL (Dec 23, person said yes): the NHL rule with no player cap on EVERY slate (the grid's "no player cap": 2 different +
   P90 500, no 5+ game rule), so its dollars show next to the current hard 50%. A comparison only. */
/* NFL classic (Dec 20, person chose pool share x2 per player on top of the flat caps): head-to-head = hard 30% and the
   flat caps alone (the rule before, no per-player limit). */
/* + every sport (Dec 20): the 5+ game rule without the per-player x2 limit (flat cap only), for its holdout. */
/* NBA + NHL classic (Dec 23, person chose "Switch both"): the current rule has no 5+ game part any more (NBA: pool share x2,
   2 different, never loosen; NHL: hard 50% + 2 different + P90 500), so the head-to-head starts with the rule each one
   replaced (OUTGOING): NBA pool share +5, NHL hard 50% + 2 different + P90 500, both with 2x the top share + pool share x2
   on 5+ game slates. The older challengers keep that 5+ game part (G5), as they ran before. */
const G5 = {g5: 'top1*'+SS.DEFAULTS.bigMult, g5p: SS.DEFAULTS.bigPer};
const OUTGOING = () => CL==='NBA' ? [{...BASE, cap:'share+5', ...G5}] : CL==='NHL' ? [{...CURRENT, ...G5}] : [];
const H2H_CL = () => [...OUTGOING(), ...H2H_CL0(), ...(CURRENT.g5p || CURRENT.per ? [noPer(CURRENT)] : [])];
/* CFB classic (Dec 24, 4-slate run, person said sure): hard 30% + the current rule with the top 500 re-picked by P90 on
   slates under 5 games (5+ game slates keep the current 5+ game rule: Savant order). A comparison only. */
/* + (Dec 30, 9-slate run, person said yes): the current rule with 3 players different under 5 games = the grid's "3 players
   different" (same rule id), which passed the holdout in both modes in that run but lost more dollars at contest max. A
   comparison only. */
/* Soccer classic (Dec 31, 5-slate run, person said yes): one flat cap = the top player's pool share + 20 points on EVERY
   slate (no 5+ game rule) = the grid's "flat cap = top player's pool share +20" (same rule id), which led that run; five
   slates from two afternoons, too few to judge. A comparison only. */
const H2H_CL0 = () => CURRENT.per ? [{...BASE, cap:'hard 30'}] : CL==='NBA' ? [{...BASE, cap:'hard 30'}, {...BASE, cap:'top3', ...G5}]
  : CL ? [{...BASE, cap:'top3'}, {...BASE, cap:'hard 30'}, {...OLD(), cap:'hard 30'}, ...(CL==='NHL' ? [{...CURRENT, cap:'none', ...G5}, {...OLD(), cap:'top1*2'}, {...OLD(), cap:'none'}] : [])] : [{...BASE, cap:'hard 30'}, ...(SPORT_RAW==='CFB' ? [{...CURRENT, order:'p90 500'}, {...CURRENT, uniques:3}] : SPORT_RAW==='SOC' ? [{...BASE, cap:'top1+20'}] : [])];
/* Friend's 250-slate study (Dec 19, person asked): showdown = a hard 30% cap as captain AND a separate hard 30% cap in
   flex (not 30% of the combined total), every sport; classic = on slates with 5+ games a flat cap of 2x the pool
   (friend's "2x pool exposure" = 2 x the most-exposed player's pool share; the per-player share x2 version runs too),
   slates under 5 games keep the current rule. */
const BUDDY_SD = [{...BASE, cap:'flex 30', cpt:'hard 30'}];
/* + 2-4 game slates (Dec 19, person said sure): with the buddy 5+ rule (top1*2) kept on 5+ game slates, try a flat cap of
   1.5x the top player's pool share, hard 40% and hard 50% on 2-4 game slates (g24; Savant order, 1 different). */
/* Since Dec 19 the 5+ game rule IS the current classic rule, so the head-to-head keeps the old rule (no 5+ game rule) and
   the per-player share x2 version against it. */
/* (NBA, NHL since Dec 23: the current rule has no 5+ game part, so "no 5+ game rule" is the current rule itself.) */
const BUDDY_CL = () => [...(CURRENT.g5 ? [OLD()] : []), {...OLD(), g5:'share*2'}, ...['top1*1.5', 'hard 40', 'hard 50'].map(c=>({...OLD(), ...G5, g24:c}))];
const noDrop = r => { const x = {...r}; delete x.uf; return x; };
// uf differs from current (a rule without the size split has no small-contest rule, so it doesn't count there)
const ufDiff = r => !!r.split && !!CURRENT.split && !!r.uf!==!!CURRENT.uf;
const h2h = () => FMT==='classic' ? [...H2H_CL(), ...BUDDY_CL()]
  : [...(CURRENT.split ? [{...BASE}] : []), ...(CURRENT.uf ? [noDrop(CURRENT)] : []), ...(SPORT==='NBA' ? H2H_NBA : SPORT_RAW==='NFL' ? H2H_NFL : SPORT_RAW==='CFB' || SPORT_RAW==='SOC' ? H2H_CFB : ALL ? [H2H[0], {...H2H[1], split:true}] : H2H), ...BUDDY_SD];
// What the head-to-head compares against (heading + copied text)
const h2hLabel = () => h2hLabel0() + (FMT==='classic' ? (CURRENT.g5 ? ', the old rule (no 5+ game rule: the sport\'s own classic rule on every slate)' : '')+', 5+ game slates at each player\'s share x2, and 5+ at 2x with 2-4 game slates at 1.5x the top share, hard 40% or hard 50%' : FMT ? ', and the buddy rule: hard 30% as captain + hard 30% in flex' : '');
const h2hLabel0 = () => FMT==='classic' ? (CL==='NBA' ? 'the rule before Dec 23 (pool share +5, 5+ game slates 2x the top player\'s pool share), hard 30% cap for every player and the older rule (top 3 avg flat cap under 5 games)' : CL ? (CL==='NHL' ? 'the rule before Dec 23 (hard 50% under 5 games, 5+ game slates 2x the top player\'s pool share), ' : '')+'the older rule (top 3 avg flat cap), hard 30% cap, the '+CL+' rule + hard 30% cap'+(CL==='NHL' ? ', the old '+CL+' rule (no player cap under 5 games), the '+CL+' rule with a flat cap of 2x the top player\'s pool share on every slate (5+ games too), the '+CL+' rule with no player cap on every slate' : '') : 'hard 30% cap for every player'+(SPORT_RAW==='CFB' ? ', the current rule + top 500 by P90 under 5 games, the current rule + 3 players different under 5 games' : SPORT_RAW==='SOC' ? ', flat cap = top player\'s pool share +20 on every slate' : '')) : SPORT==='NBA' ? 'the rule before Dec 25 (small contests always 2 players different), one rule for every contest: the large-contest rule, the small-contest rule (pool share x2 + 2 different + top 500 by P90), share x1.5, share x1.5 + top 500 by P90, and pool share +0 + 2 different + top 25% of the pool' : SPORT_RAW==='NFL' ? 'one rule for every contest: the large-contest rule (share x1.5), pool share +10 / +20 per player, the small-contest rule (no player cap + captain share +10), captain share +10 + 2 different on the min salary 0 pool (that one only when Pools = both), share x1.5 + top 500 by P90, and flat cap = top player\'s pool share +20' : ALL ? 'each sport\'s large-contest rule in every contest, and captain share +10' : SPORT_RAW==='CFB' || SPORT_RAW==='SOC' ? 'captain share +10, and share x1.5 + top 500 by P90' : 'captain share +10';

/* "share+5" -> {k:'share', a:5}; null when not understood */
function parseCap(s){
  s = String(s==null?'':s).trim().toLowerCase().replace(/\s+/g,' ');
  if(s==='current' || s==='none' || s==='same') return {k:s};
  let t = /^top ?(\d+)(?: ?([*x+]) ?(\d+(?:\.\d+)?))?$/.exec(s); if(t && +t[1]>=1 && +t[1]<=20) return {k:'top', n:+t[1], a: t[2] && t[2]!=='+' ? +t[3] : 1, b: t[2]==='+' ? +t[3] : 0};
  let m = /^share ?\+ ?(\d+(?:\.\d+)?)$/.exec(s); if(m) return {k:'share', a:+m[1]};
  m = /^share ?[*x] ?(\d+(?:\.\d+)?)$/.exec(s); if(m) return {k:'mult', a:+m[1]};
  m = /^field ?[*x] ?(\d+(?:\.\d+)?)$/.exec(s); if(m) return {k:'field', a:+m[1]};
  m = /^hard ?(\d+(?:\.\d+)?)%?$/.exec(s); if(m) return {k:'hard', a:+m[1]};
  m = /^flex ?(\d+(?:\.\d+)?)%?$/.exec(s); if(m) return {k:'hard', a:+m[1], flex:true}; // showdown: P% in flex slots only (captain apart)
  return null;
}
// order: 'savant' (pool order) or '<p90|top1> K' = the pool's top K re-picked by P90 / Top 1% (rest after, in pool order)
const parseOrder = s => { s = String(s).trim().toLowerCase().replace(/\s+/g,' '); if(s==='savant' || s==='pool') return {k:'savant'}; const m = /^(p90|top1|top 1%?) ?(\d+)$/.exec(s); return m && +m[2]>0 ? {k: m[1]==='p90' ? 'p90' : 'top1', n:+m[2]} : null; };
const offNum = s => { s = String(s).trim().toLowerCase(); return s==='off' || s==='' || s==='none' ? null : Number(s); };
/* Value lists from the boxes: {cap:[...], ...}; bad values go to .bad */
function parseLists(L){
  const out = {alone:{}}, bad = [];
  for(const k of KNOBS){ const vals = String((L||{})[k]==null ? '' : L[k]).split(',').map(x=>x.trim()).filter(Boolean), keep = [], solo = [];
    for(let v of vals){
      const br = /^\[.*\]$/.test(v); if(br) v = v.slice(1, -1).trim(); const keep0 = keep.length;
      if(k==='order'){ const o = parseOrder(v); if(o) keep.push(o.k==='savant' ? 'savant' : o.k+' '+o.n); else bad.push(k+' '+v); }
      else if(k==='pool'){ const f = String(v).toLowerCase(); if(f==='default' || f==='zero') keep.push(f); else bad.push(k+' '+v); }
      else if(k==='fill'){ const f = String(v).toLowerCase(); if(f==='loosen' || f==='stop') keep.push(f); else bad.push(k+' '+v); }
      else if(k==='cap' || k==='cpt'){ const c = parseCap(v); if(c && (k==='cap' ? c.k!=='same' : !c.flex && ['same','hard','none','share','mult'].includes(c.k))) keep.push(v.toLowerCase().replace(/\s+/g,' ').replace(/ ?([+*x]) ?/g,'$1').replace(/^(hard|flex)(\d)/,'$1 $2').replace(/x(\d)/,'*$1')); else bad.push(k+' '+v); }
      else { const n = offNum(v); if(n===null ? (k==='pair' || k==='chalk') : (n>0 || (k==='minCap' && n===0)) && (k!=='uniques' || Number.isInteger(n)) && (k==='uniques' || n<=100)) keep.push(n); else bad.push(k+' '+v); }
      if(br && keep.length > keep0) solo.push(keep.pop()); }
    out[k] = [...new Set(keep)]; if(!out[k].length) out[k] = [CURRENT[k]]; out.alone[k] = [...new Set(solo)].filter(v=>!out[k].includes(v)); }
  out.bad = bad; return out;
}
/* Every mix of the lists, plus each value alone on the current rule (always in, for the "one change at a time" table).
   Classic has no captain. */
function grid(lists, fmt){
  const L = {...lists}; if(fmt==='classic'){ L.cpt = ['same']; }
  const out = [], seen = new Set(), add = r => { const id = ruleId(r); if(!seen.has(id)){ seen.add(id); out.push(r); } };
  add({...CURRENT}); if(fmt!=='classic' || FMT==='classic') h2h().forEach(r=>{ if(r.pool!=='zero' || (L.pool||[]).includes('zero')) add({...r}); });
  for(const k of KNOBS) for(const v of [...L[k], ...((L.alone||{})[k]||[])]) if(fmt!=='classic' || k!=='cpt') add({...CURRENT, [k]: v});
  const rec = (i, r) => { if(i===KNOBS.length){ add(r); return; } for(const v of L[KNOBS[i]]) rec(i+1, {...r, [KNOBS[i]]: v}); };
  rec(0, {});
  return out;
}
const gridCount = (lists, fmt) => KNOBS.reduce((n,k)=>n*((fmt==='classic' && k==='cpt') ? 1 : (lists[k]||[1]).length), 1);
const ruleId = r => [r.cap, r.cpt, r.minCap==null ? MIN_CAP : r.minCap, r.uniques, r.depth, r.pair==null?'off':r.pair, r.chalk==null?'off':r.chalk, r.order||'savant', r.fill||'loosen', r.pool||'default'].join('/') + (r.g5 ? '/g5:'+r.g5 : '') + (r.g24 ? '/g24:'+r.g24 : '') + (r.per ? '/per:'+r.per : '') + (r.g5 && r.g5p ? '/g5p:'+r.g5p : '') + (r.split ? '/split' : '') + (r.uf ? '/uf' : '') + (r.dig ? '/dig:'+r.dig : '');
const isCurrent = r => ruleId(r)===ruleId(CURRENT);
/* plain words: "hard 40, captain hard 25, 2 different, top 10%, pair 50%, chalk 10%" (only what differs from current
   except the cap, which is always named) */
function ruleText(r, fmt){
  if(r.split){ const one = {...r}; delete one.split;
    if(ALL){ const x = ruleText(one, fmt).replace(EVERY, ''), y = x.replace('(NBA, NFL: the large-contest rule)', '(NBA, NFL: split by contest size)'); return y!==x ? y : x+' (NBA, NFL: still split by contest size)'; }
    const s = smallRule(r); if(s) return 'small contests: '+ruleText(s, fmt).replace(EVERY, '')+'; large GPP + single entry: '+ruleText(one, fmt).replace(EVERY, ''); }
  const p = [capText(r.cap, fmt)];
  if(fmt!=='classic' && r.cpt!=='same') p.push(r.cpt==='none' ? 'no captain cap' : /^hard/.test(r.cpt) ? 'captain '+r.cpt+'%' : capText(r.cpt, fmt).replace('pool share','captain share'));
  if(r.minCap!=null && r.minCap!==CURRENT.minCap) p.push('min cap '+r.minCap+'%');
  if(r.uniques!==CURRENT.uniques) p.push(r.uniques===1 ? '1 player different (no exact copies)' : r.uniques+' players different');
  if(r.depth!==CURRENT.depth) p.push('top '+r.depth+'% of pool');
  if(r.pair!=null) p.push('pairs max '+r.pair+'%');
  if(r.chalk!=null) p.push('skip chalkiest '+r.chalk+'%');
  if(r.order && r.order!=='savant' && r.order!==CURRENT.order){ const o = parseOrder(r.order); p.push('top '+o.n+' re-picked by '+(o.k==='p90' ? 'P90' : 'Top 1%')); }
  else if((r.order||'savant')==='savant' && CURRENT.order!=='savant') p.push('Savant Score order (no P90 re-pick)');
  if(r.fill==='stop') p.push('caps never loosen (may fill fewer)');
  else if(CURRENT.fill==='stop') p.push('caps loosen when they run out');
  if(r.uf && r.uniques > 1) p.push('1 different allowed before caps loosen');
  if(r.pool==='zero') p.push('MIN SALARY 0 pool');
  if(fmt==='classic' && r.cap==='current' && (r.per||0)!==(CURRENT.per||0)) p.push(r.per ? 'each player also max pool share x'+r.per : 'no per-player pool share limit (flat cap only)');
  if(r.g5 && r.g5===CURRENT.g5 && (r.g5p||0)!==(CURRENT.g5p||0) && !r.g5p) p.push('5+ games: flat cap only (no per-player pool share x'+CURRENT.g5p+')');
  if(r.g24) return 'on 5+ game slates '+capText(r.g5, fmt)+', on 2-4 game slates '+capText(r.g24, fmt)+' (both Savant order, 1 different); 1 game '+p.join(', ');
  if(r.g5) return 'on 5+ game slates '+capText(r.g5, fmt)+(r.g5p ? ' + each player max pool share x'+r.g5p : '')+' (Savant order, 1 different); under 5 games '+p.join(', ');
  if(fmt!=='classic' && CURRENT.split && !r.split && r.cap==='current') return p.join(', ')+EVERY;
  if(fmt==='classic' && CURRENT.g5 && r.cap==='current') return p.join(', ')+' on every slate (no 5+ game rule)';
  if(fmt==='classic' && CL && !CURRENT.g5 && r.cap==='current') return p.join(', ')+' on every slate';
  return p.join(', ');
}
const EVERY = ', in every contest'; // a rule without the split, on a sport that has one
function capText(s, fmt){ const c = parseCap(s)||{k:s};
  return c.k==='current' ? (fmt==='classic' ? curClText() : curSdText()) : c.k==='share' ? 'each player\'s pool share +'+c.a : c.k==='mult' ? 'each player\'s pool share x'+c.a
    : c.k==='field' ? 'field own x'+c.a : c.k==='hard' ? (c.flex ? 'hard '+c.a+'% in flex' : 'hard '+c.a+'%') : c.k==='top' ? (c.n===1 ? 'flat cap = top player\'s pool share' : 'flat cap = top '+c.n+' avg')+(c.a!==1 ? ' x'+c.a : '')+(c.b ? ' +'+c.b : '') : c.k==='none' ? 'no player cap' : s; }

function curClText(){ if(ALL) return 'each sport\'s own current classic rule (NBA pool share x2 + 2 different, never loosen; NHL hard 50% + 2 different + P90 500; NFL flat cap + pool share x2; others top 3 avg flat cap)'+(CURRENT.g5 ? '; 5+ game slates 2x the top player\'s share, except NBA and NHL' : '');
  if(!CL) return 'flat cap = top 3 avg'; const d = SS.clDefaults(CL);
  return (d.noPlayerCap ? 'no player cap' : d.clShare ? 'each player\'s pool share +'+d.clTol : d.clMult > 0 ? 'each player\'s pool share x'+d.clMult : d.clHard > 0 ? 'hard '+d.clHard+'%' : 'flat cap = top 3 avg')+(d.clPer > 0 && !d.noPlayerCap && !d.clShare ? ' + each player max pool share x'+d.clPer : '')+(d.uniques!==1 ? ', '+d.uniques+' players different' : '')+(d.repick > 0 ? ', top '+d.repick+' re-picked by P90' : '')+' ('+CL+' rule)'; }
function curSdText(){ if(ALL) return 'each sport\'s own current showdown rule'+(CURRENT.split ? ' (NBA, NFL: the large-contest rule)' : '');
  const d = SS.sdDefaults(SPORT);
  return (d.noPlayerCap ? 'no player cap' : 'pool share x'+d.mult+(d.tol ? ' +'+d.tol : ''))+(d.cptCap==='share' ? ', each captain\'s captain share +'+d.cptTol : '')+(CURRENT.split ? ' ('+SPORT+' large-contest rule)' : ' (current'+(SPORT ? ' '+SPORT : '')+')'); }

/* ---------- dig depth and loosening (person, Dec 25: "back test how far to dig into the pool and how and where to loosen
   things when we run out of lineups") ----------
   A plan is '<what> <depth %>':
   - 'loosen D': loosen before digging: top D/2 of the pool at +0/+5/+10 points, then top D at +10/+20/+40 (showdown's
     steps; the page has D = 10)
   - 'dig D': dig before loosening: the caps hold down to the pool's top D, then +5/+10/+20/+40 there (classic's steps; the
     page has D = 25)
   - 'fine D': as 'loosen D' with smaller steps (+2/+4/+6/+8/+10, then +15/+20/+30/+40)
   - 'diff D': as the format's own steps, but when the caps run out the players-different rule goes down to 1 first and the
     caps loosen after that (no change for rules that already play 1 different)
   - 'late D': as the format's own steps, but before the caps go away they stay at +40 through the whole pool
   - 'stop D': the caps never loosen: one walk down to the top D, entries it can't fill stay empty
   - 'keep D': the format's own steps with players different never going down (NBA showdown's rule before Dec 25)
   On a rule that already lets players different go first (uf), every plan but 'keep' and 'stop' does so too.
   All but 'stop' end with no caps anywhere in the pool. Returns steps {x, d, u}: loosening points, depth %, players
   different in that step (undefined = the rule's own). */
function digSteps(plan, classic){
  const m = /^(loosen|dig|fine|diff|late|keep|stop) (\d+(?:\.\d+)?)$/.exec(String(plan||'')); if(!m) return null;
  const k = m[1], D = Math.min(100, +m[2]), st = (xs, d) => xs.map(x=>({x, d})), end = {x: Infinity, d: 100};
  const loosen = () => [...st([0, 5, 10], D/2), ...st([10, 20, 40], D)], dig = () => st([0, 5, 10, 20, 40], D), own = classic ? dig : loosen;
  if(k==='stop') return [{x: 0, d: D}];
  if(k==='loosen') return [...loosen(), end];
  if(k==='dig') return [...dig(), end];
  if(k==='fine') return [...st([0, 2, 4, 6, 8, 10], D/2), ...st([10, 15, 20, 30, 40], D), end];
  if(k==='late') return [...own(), {x: 40, d: 100}, end];
  if(k==='keep') return [...own(), end];
  return SS.dropUniq([...own(), end]);
}
const digOwn = fmt => fmt==='classic' ? 'dig 25' : 'loosen 10'; // the page's own steps
/* Plans to test for the current rules: every depth both ways, plus the other ways to loosen at the page's own depth. The
   page's own plan is left out where it is the current rule (classic rules that never loosen keep it, as a change). */
function digPlans(fmt){
  const own = digOwn(fmt), d = own.split(' ')[1], never = CURRENT.fill==='stop' && !ALL;
  const L = [...[5, 10, 25, 50, 100].flatMap(x=>['loosen '+x, 'dig '+x]), 'fine '+d, 'diff '+d, 'late '+d, 'stop 25', 'stop 100'];
  if(CURRENT.uf) return [...L.filter(p=>p!==own && !/^diff/.test(p)), 'keep '+d];
  return L.filter(p=>never ? p!=='stop 100' : p!==own);
}
function digText(plan){
  const [k, d] = String(plan).split(' '), top = d==='100' ? 'the whole pool' : 'the top '+d+'%';
  return k==='loosen' ? 'loosen first, dig to '+top : k==='dig' ? 'dig to '+top+' first, then loosen' : k==='fine' ? 'smaller loosening steps, dig to '+top
    : k==='diff' ? 'allow 1 player different first, then loosen ('+top+')' : k==='keep' ? 'keep the players-different rule, loosen only the caps' : k==='late' ? 'search the whole pool at +40 before dropping the caps' : 'never loosen, dig to '+top+' (may leave entries empty)';
}

/* ---------- prepared slate ----------
   pool (SS.parsePool), key (player identity), own (PC.parseProjections fn or null). Players get small integer ids. */
function prep(pool, key, own){
  const sorted = SS.order(pool, false), idx = new Map(), names = [];
  const pid = k => { let i = idx.get(k); if(i===undefined){ i = names.length; idx.set(k, i); names.push(k); } return i; };
  const sd = pool.capIdx===0, n = pool.rows.length;
  const rows = sorted.map(r=>{ const ks = [...new Set(r.ids.map(key))].map(pid); return {r, p: Int32Array.from(ks), c: sd ? pid(key(r.ids[0])) : -1,
    sig: (sd ? key(r.ids[0])+'|' : '')+r.ids.slice(sd ? 1 : 0).map(key).sort().join(',')}; });
  const P = names.length, share = new Float64Array(P), cshare = new Float64Array(P);
  for(const x of rows){ for(const i of x.p) share[i]++; if(x.c>=0) cshare[x.c]++; }
  for(let i=0;i<P;i++){ share[i] /= n; cshare[i] /= n; }
  const top3 = SS.flatCap({player: new Map([...share].map((v,i)=>[i, v]))}), desc = [...share].sort((a,b)=>b-a);
  const topAvg = n => { const v = desc.slice(0, n); return v.length ? v.reduce((a,b)=>a+b, 0)/v.length*100 : 100; };
  // field ownership (%), flex+captain for "any slot" and captain alone
  let fOwn = null, fCpt = null;
  if(own){ fOwn = new Float64Array(P).fill(NaN); fCpt = new Float64Array(P).fill(NaN); let hit = 0;
    names.forEach((k, i)=>{ const o = own(k); if(!o) return; const f = isNaN(o.flex) ? 0 : o.flex, c = isNaN(o.cpt) ? 0 : o.cpt; fOwn[i] = sd ? f + c : f; fCpt[i] = c; if(!isNaN(o.flex) || !isNaN(o.cpt)) hit++; });
    if(hit < P*0.9) fOwn = fCpt = null; }
  // chalk: rank of the lineup's total ownership (pool "Own" column; else summed projected ownership)
  let ownv = rows.map(x=>x.r.own);
  if(ownv.some(v=>isNaN(v))) ownv = fOwn ? rows.map(x=>{ let s = 0; x.r.ids.forEach((id, j)=>{ const k = idx.get(key(id)); s += (sd && j===0 ? fCpt[k] : (sd ? fOwn[k]-fCpt[k] : fOwn[k])) || 0; }); return s; }) : null;
  let chalkRank = null; if(ownv){ const o = ownv.map((v,i)=>[v,i]).sort((a,b)=>b[0]-a[0]); chalkRank = new Float64Array(rows.length); o.forEach(([, i], k)=>{ chalkRank[i] = k/rows.length; }); }
  const colOf = re => pool.header.findIndex(x=>re.test(x)), num = v => { const t = String(v==null?'':v).replace(/[%,$\s]/g,''); return t==='' || isNaN(t) ? NaN : Number(t); };
  const metric = re => { const j = colOf(re); if(j<0) return null; const a = Float64Array.from(rows, x=>num(x.r.raw[j])); return a.some(v=>!isNaN(v)) ? a : null; };
  const met = {p90: metric(/^p90$/i), top1: metric(/^top\s*1\s*%/i)};
  return {met, _v: new Map(), pool, key, rows, P, share, cshare, top3, topAvg, fOwn, fCpt, chalkRank, size: pool.slots.length, sd, classic: !sd, names};
}
/* Slate from ledger file texts -> {S, slate, sport} or {skip}. The entries file names the players (standings use names).
   savant: the pool should be a Savant Score export; an older Top 1% pool saved as one by mistake is skipped. */
// player ID -> name from a projections file that lists both (SaberSim "DFS ID" + "Name", or an "ID" + "Name" list)
function idNamesFrom(text){
  if(!text) return null;
  const rows = DC.parseCSV(text), h = (rows[0]||[]).map(x=>String(x).trim().toLowerCase());
  const iId = h.findIndex(x=>x==='dfs id' || x==='id' || x==='player id'), iN = h.indexOf('name'); if(iId<0 || iN<0) return null;
  const m = new Map(); for(const r of rows.slice(1)){ const id = String(r[iId]||'').trim(), n = String(r[iN]||'').trim(); if(id && n) m.set(id, n); }
  return m.size ? m : null;
}
// share of a contest's standings players that are in the slate's pool (null = can't tell); low = another game's contest
function contestFits(C, slate){
  const pl = (C && C.std && C.std.players) || [], names = slate && slate.ent && slate.ent.idName; if(!pl.length || !names) return null;
  const pool = new Set([...names.values()].map(n=>DC.normName(n))); let hit = 0;
  for(const p of pl) if(pool.has(DC.normName(p.name))) hit++;
  return hit/pl.length;
}
function prepareItem({poolText, entText, projText, savant, namesText, games}){
  if(savant && SS.isTop1Pool(poolText)) return {skip:'its saved Savant pool is an older Top 1% pool (Top 1% column filled, no Savant Score column), so it is left out'};
  const pool = SS.parsePool(poolText);
  // no entries file (KC@BUF 2026-11-26: the one saved there was another game's and was removed): the slate's SaberSim
  // projections can still name the players
  const names0 = entText ? null : idNamesFrom(namesText);
  if(!entText && !names0) return {skip:'no entries file saved, so the pool IDs have no player names'};
  let ent = entText ? PC.parseEntries(entText) : {idName: names0}, id = PC.identity(pool, ent);
  // the entries file belongs to another game (saved on the wrong slate): name the players from the slate's
  // SaberSim projections file instead, when it covers the pool
  if(id.how!=='names'){ const m = idNamesFrom(namesText); if(m){ const e2 = {...ent, idName: m}, id2 = PC.identity(pool, e2); if(id2.how==='names'){ ent = e2; id = id2; } } }
  if(id.how!=='names') return {skip:'the entries file\'s player list doesn\'t cover the pool'};
  let own = null; if(projText){ try{ own = PC.parseProjections(projText, id.key); }catch(e){} }
  const S = prep(pool, id.key, own); S.games = games||0; // games on the slate (classic "5+ games" rules)
  // each pool row's raw CSV cells are only read by prep (P90 / Top 1% columns); dropping them keeps memory down when many
  // slates are loaded at once (iPhone Safari reloads the page when the tab runs out)
  for(const r of pool.rows) r.raw = null;
  return {S, slate: {pool, ent}, pool, ent};
}
// the slate's rows in this rule's order: the top K by pool order re-sorted by P90 / Top 1%, then the rest
function view(S, ord){
  const o = parseOrder(ord||'savant'); if(!o || o.k==='savant') return S;
  const id = o.k+' '+o.n; if(S._v.has(id)) return S._v.get(id);
  const m = S.met[o.k]; if(!m){ S._v.set(id, null); return null; }
  const K = Math.min(S.rows.length, o.n), idx = Array.from({length: K}, (_, i)=>i).sort((a,b)=>((isNaN(m[b]) ? -Infinity : m[b]) - (isNaN(m[a]) ? -Infinity : m[a])) || a-b);
  for(let i=K;i<S.rows.length;i++) idx.push(i);
  const V = {...S, rows: idx.map(i=>S.rows[i]), chalkRank: S.chalkRank ? Float64Array.from(idx, i=>S.chalkRank[i]) : null};
  S._v.set(id, V); return V;
}
const needsOwn = r => { const c = parseCap(r.cap)||{}; return c.k==='field'; };
const needsChalk = r => r.chalk!=null;
// can this rule run on this slate?
const canRun = (S, r) => (!needsOwn(r) || !!S.fOwn) && (!needsChalk(r) || !!S.chalkRank) && (!r.order || r.order==='savant' || !!view(S, r.order));

/* Most picks (of N) a player may have under cap spec c at extra loosening points x; captain = by captain share / own */
function limitFn(S, c, N, forCpt, mcPct){
  const sh = forCpt ? S.cshare : S.share, fo = forCpt ? S.fCpt : S.fOwn, mc = (mcPct==null ? MIN_CAP : mcPct)/100;
  const flat = pct => Math.max(1, Math.round(N*pct/100 - 1e-9));
  if(c.k==='none') return () => Infinity;
  if(c.k==='hard') return (i, x) => flat(c.a + x);
  if(c.k==='current' && S.classic){ const d = SS.clDefaults(CL);
    if(d.noPlayerCap) return () => Infinity;
    if(d.clShare) return (i, x) => SS.capCount(N, sh[i], d.clTol + x, false, SS.DEFAULTS.minCap/100); // NBA Dec 20-23: share +5
    if(d.clMult > 0) return (i, x) => SS.capCount(N, sh[i], x, false, SS.DEFAULTS.minCap/100, d.clMult); // NBA (Dec 23): share x2
    if(d.clHard > 0) return (i, x) => flat(d.clHard + x); // NHL (Dec 20): hard 50%
    return (i, x) => flat(S.top3 + x); }
  if(c.k==='top'){ const v = S.topAvg(c.n)*c.a + (c.b||0); return (i, x) => flat(v + x); }
  if(c.k==='current'){ const d = SS.sdDefaults(SPORT); // the page's showdown rule for this sport
    if(forCpt && d.cptCap==='share') return (i, x) => SS.capCount(N, sh[i], d.cptTol + x, false, mc);
    if(d.noPlayerCap) return () => Infinity;
    return (i, x) => SS.capCount(N, sh[i], d.tol + x, false, mc, d.mult); }
  if(c.k==='share') return (i, x) => SS.capCount(N, sh[i], c.a + x, false, mc);
  if(c.k==='mult') return (i, x) => Math.max(1, Math.ceil(N*sh[i] - 1e-9), Math.floor(N*Math.max(mc, sh[i]*c.a + x/100) + 1e-9));
  if(c.k==='field') return (i, x) => Math.max(1, Math.floor(N*Math.max(mc, ((fo[i]||0)*c.a + x)/100) + 1e-9));
  return () => Infinity;
}

/* Pick N lineups under rule r. Returns {picks:[pool rows], short, maxRank, loose (picks made after something loosened),
   free (picks made with no caps left)} */
function pick(S0, r, N){
  // classic "5+ games" rule: slates with 5+ games use the g5 cap (Savant order, 1 different), others the rest of the rule
  // per-player pool share x per (NFL classic, Dec 20): only with the current cap, kept on the 5+ / 2-4 game caps too
  const dig = r.dig; let per = r.cap==='current' && r.per > 0 ? r.per : 0;
  if(r.g5 && (S0.games||0) >= 5){ per = r.g5p > 0 ? r.g5p : 0; r = {...BASE, cap: r.g5}; }
  else if(r.g24 && (S0.games||0) >= 2 && S0.games <= 4) r = {...BASE, cap: r.g24};
  N = Math.max(0, Math.floor(N||0)); const S = view(S0, r.order) || S0;
  const capC = parseCap(r.cap) || {k:'current'}, cptC = r.cpt==='same' ? capC : (parseCap(r.cpt) || {k:'none'});
  const flexOnly = !!capC.flex && S.sd; // count flex slots only (the captain has its own cap)
  const lim0 = limitFn(S, capC, N, false, r.minCap), clim = S.sd ? limitFn(S, cptC, N, true, r.minCap) : null;
  const lim = per && !S.sd ? (i, x) => Math.min(lim0(i, x), SS.capCount(N, S.share[i], x, false, SS.DEFAULTS.minCap/100, per)) : lim0;
  const D = r.depth > 0 && r.depth < 100 ? r.depth : 100;
  let sched = (dig && digSteps(dig, !S.sd)) || SS.schedule(D, !S.sd); // showdown: loosen before digging; classic: dig to 2.5 x depth first
  // "stop": the caps never loosen; the walk goes through the whole pool once and may end short (friend's study)
  if(!dig && r.fill==='stop') sched = [{x:0, d:100}];
  else if(r.uf && r.uniques > 1 && !/^(keep|stop|diff)/.test(dig||'')) sched = SS.dropUniq(sched);
  const pc = new Int32Array(S.P), cc = new Int32Array(S.P), holders = Array.from({length: S.P}, ()=>[]);
  let maxShared = S.size - Math.max(0, Math.floor(r.uniques||0)), checkU = maxShared < S.size;
  const taken = new Uint8Array(S.rows.length), exact = new Set(), picks = [];
  const pairOn = r.pair!=null && r.pair > 0, pairs = pairOn ? new Map() : null, pk = (a, b) => a < b ? a*4096+b : b*4096+a;
  const chalkCut = r.chalk!=null && S.chalkRank ? r.chalk/100 : -1;
  let scratch = new Int16Array(Math.max(1, N)), maxRank = 0, loose = 0, free = 0;
  for(const {x, d, u} of sched){
    if(picks.length >= N) break;
    if(u && S.size - u > maxShared){ maxShared = S.size - u; checkU = maxShared < S.size; }
    const before = picks.length;
    const inf = x===Infinity, deep = d >= 100 ? S.rows.length : Math.min(S.rows.length, Math.max(N, Math.ceil(S.rows.length*d/100)));
    const pairLim = pairOn && !inf ? Math.max(1, Math.round(N*(r.pair + x)/100 - 1e-9)) : Infinity;
    for(let q=0; q<deep && picks.length < N; q++){
      if(taken[q]) continue;
      const row = S.rows[q], ps = row.p;
      if(!inf){
        if(chalkCut > 0 && S.chalkRank[q] < chalkCut) continue;
        let bad = false; for(let j=0;j<ps.length;j++) if((!flexOnly || ps[j]!==row.c) && pc[ps[j]]+1 > lim(ps[j], x)){ bad = true; break; } if(bad) continue;
        if(clim && cc[row.c]+1 > clim(row.c, x)) continue;
        if(pairOn){ for(let a=0;a<ps.length && !bad;a++) for(let b=a+1;b<ps.length;b++) if((pairs.get(pk(ps[a], ps[b]))||0)+1 > pairLim){ bad = true; break; } if(bad) continue; }
      }
      if(exact.has(row.sig)) continue;
      if(checkU && picks.length){ scratch.fill(0, 0, picks.length); let bad = false;
        for(let j=0;j<ps.length && !bad;j++){ const h = holders[ps[j]]; for(let t=0;t<h.length;t++) if(++scratch[h[t]] > maxShared){ bad = true; break; } }
        if(bad) continue; }
      const k = picks.length; picks.push(row.r); taken[q] = 1; exact.add(row.sig); if(q+1 > maxRank) maxRank = q+1;
      for(let j=0;j<ps.length;j++){ if(!flexOnly || ps[j]!==row.c) pc[ps[j]]++; holders[ps[j]].push(k); }
      if(row.c>=0) cc[row.c]++;
      if(pairOn) for(let a=0;a<ps.length;a++) for(let b=a+1;b<ps.length;b++){ const z = pk(ps[a], ps[b]); pairs.set(z, (pairs.get(z)||0)+1); }
    }
    if(x > 0 || u) loose += picks.length - before; if(inf) free += picks.length - before;
  }
  return {picks, short: Math.max(0, N - picks.length), maxRank, loose, free};
}
/* No diversification: the best N lineups in pool order, only exact copies skipped (captain swaps allowed). */
function pickPlain(S, N){ const out = [], seen = new Set(); for(const x of S.rows){ if(out.length >= N) break; if(seen.has(x.sig)) continue; seen.add(x.sig); out.push(x.r); } return {picks: out, short: Math.max(0, N-out.length), maxRank: out.length}; }

/* Hand out picks like the upload file: one pick for all entries on the slate, contests with the fewest entries first.
   recs: the slate's contest records (entries = your entry IDs). Returns Map contestId -> picks */
function handOut(picks, recs){
  const list = (recs||[]).filter(c=>c.entries && c.entries.length).map((c, i)=>({c, i})).sort((a,b)=>a.c.entries.length-b.c.entries.length || a.i-b.i);
  const out = new Map(); let k = 0; for(const {c} of list){ out.set(String(c.id), picks.slice(k, k + c.entries.length)); k += c.entries.length; }
  return out;
}
const totalEntries = recs => (recs||[]).reduce((s,c)=>s+((c.entries||[]).length), 0);

/* Score one rule on one prepared item {key, S, slate:{pool, ent}, cs (prepared contests with results), recs}.
   Returns rows [{slate, key, C, played, picker, maxRank, short}] */
/* mode 'entries' (default): one pick for all your entries, handed out like the upload file. mode 'max' ("contest max"):
   each contest with standings gets its own pick at the most entries anyone had in it (single entry = 1), the extra DK
   contests you didn't enter included; picks of the same size are shared within a slate. */
function runItem(it0, r, plain, mode){
  if(ALL && r) return inSport(it0.sport, allCur => runItem1(it0, forSport(r, allCur), plain, mode));
  return runItem1(it0, r, plain, mode);
}
function runItem1(it0, r, plain, mode){
  const it = (r && r.pool==='zero') || plain==='zero' ? it0.Z : it0; if(!it) return [];
  const recOf = new Map((it0.recs||[]).map(c=>[String(c.id), c])), sm = plain ? null : smallRule(r), isSmall = C => !!sm && smallRec(recOf.get(String(C.id)), C);
  if(mode==='max'){ const out = [], byN = new Map();
    for(const C of it0.cs){ const N = Math.max(1, C.maxN||1), small = isSmall(C), k = (small ? 's' : '')+N; if(!byN.has(k)) byN.set(k, plain ? pickPlain(it.S, N) : pick(it.S, small ? sm : r, N));
      const res = byN.get(k), sc = res.picks.map(row=>ptsOf(it, C, row));
      out.push({slate: it0.key, key: it0.key+'|'+C.id, C, site: it0.site, sport: it0.sport||'', size: BC.sizeOf(C), played: BC.playedOf(C), picker: BC_scoreRows(sc, C), maxRank: res.maxRank, short: res.short, made: res.picks.length, loose: res.loose||0, free: res.free||0}); }
    return out; }
  if(!totalEntries(it0.recs)) return [];
  // under the split each group is picked on its own for its own entries, as the page does (SS.pickBySize)
  const csOf = new Map(it0.cs.map(C=>[String(C.id), C])), given = new Map(), out = []; let maxRank = 0, short = 0, made = 0, loose = 0, free = 0;
  const small = c => !!sm && smallRec(c, csOf.get(String(c.id)));
  for(const [rule, recs] of sm ? [[r, it0.recs.filter(c=>!small(c))], [sm, it0.recs.filter(small)]] : [[r, it0.recs]]){
    const N = totalEntries(recs); if(!N) continue;
    const res = plain ? pickPlain(it.S, N) : pick(it.S, rule, N); maxRank = Math.max(maxRank, res.maxRank); short += res.short; made += res.picks.length; loose += res.loose||0; free += res.free||0;
    for(const [id, p] of handOut(res.picks, recs)) given.set(id, p); }
  for(const C of it0.cs){ const p = given.get(String(C.id)) || [];
    const sc = p.map(row=>ptsOf(it, C, row));
    out.push({slate: it0.key, key: it0.key+'|'+C.id, C, site: it0.site, sport: it0.sport||'', size: BC.sizeOf(C), played: BC.playedOf(C), picker: BC_scoreRows(sc, C), maxRank, short, made, loose, free}); }
  return out;
}
// lineup points cached per pool row per contest
// each pool lineup's points + field copies in this contest, worked out once; kept in typed arrays (a Map of objects per
// contest x pool grew to millions of objects on long runs, part of what ran iPhone Safari out of memory)
function ptsOf(it, C, row){ const m = C._svPts || (C._svPts = new WeakMap()); let c = m.get(it.S);
  if(!c){ const n = it.S.pool.rows.length; c = {pts: new Float64Array(n).fill(NaN), cp: new Int32Array(n), done: new Uint8Array(n)}; m.set(it.S, c); }
  const i = row.i; if(!c.done[i]){ const p = BC.lineupPoints(row, it.slate, C); c.pts[i] = p.points==null ? NaN : p.points; c.cp[i] = p.copies; c.done[i] = 1; }
  return {points: c.pts[i], copies: c.cp[i]}; }
// Scored here, not with backtest-core's scoreRows: that one drops each pick into the field alone. Here (Dec 22) all your
// picks in a contest go in together and share its prizes (jointScore), so several can't each win first place.
const DC = isNode ? require('./dupe-core.js') : root.DupeCore;
// prize money of the first x places (x may be a fraction: part of the next place)
function prizeSum(table){ if(table._cum) return table._cum;
  const cum = [0]; for(let r=1;r<=(table.paid||0);r++) cum.push(cum[r-1] + (table.pays[r]||0));
  const f = x => { if(x <= 0) return 0; if(x >= cum.length-1) return cum[cum.length-1]; const i = Math.floor(x); return cum[i] + (cum[i+1]-cum[i])*(x-i); };
  Object.defineProperty(table, '_cum', {value: f}); return f; }
// how many of desc (sorted high to low) are above v
const countOver = (desc, v) => { let lo = 0, hi = desc.length; while(lo < hi){ const m = (lo+hi)>>1; if(desc[m] > v) lo = m+1; else hi = m; } return lo; };
/* All the points in list entered together. The contest keeps its real size: your N entries take N of its places and the
   other entries (without your real ones) are scaled to fill the rest. Ties share the tied places. Returns {pay, cashed,
   top1, top01, best}: total payout, picks paid, top 1% / 0.1% finishes (places count your own better picks), best place. */
function jointScore(list, C){
  const out = {pay: 0, cashed: 0, top1: 0, top01: 0, best: null}, table = C.A.table, opp = C.descEx, T = C.std.entries.length;
  const mine = list.filter(v=>v!=null && Number.isFinite(v)).sort((a, b)=>b-a), t1 = Math.floor(T*0.01), t01 = Math.floor(T*0.001);
  const scale = opp.length ? Math.max(0, T - list.length)/opp.length : 0, sum = table ? prizeSum(table) : null;
  for(let i=0;i<mine.length;){ let j = i+1; while(j < mine.length && mine[i]-mine[j] <= 1e-9) j++;
    const gt = countOver(opp, mine[i]+1e-9), eq = countOver(opp, mine[i]-1e-9) - gt, k = j - i, from = i + gt*scale, size = k + eq*scale, place = Math.round(from) + 1;
    const p = sum ? (sum(from+size) - sum(from))/size*k : 0; out.pay += p; if(p > 0) out.cashed += k;
    if(place <= t1) out.top1 += k; if(place <= t01) out.top01 += k; if(out.best===null) out.best = place;
    i = j; }
  return out;
}
const jointPay = (list, C) => jointScore(list, C).pay;
function BC_scoreRows(list, C){
  let copies = 0, heavy = 0, known = 0;
  for(const x of list) if(x.copies!=null){ known++; copies += x.copies; if(x.copies >= BC.HEAVY) heavy++; }
  const J = jointScore(list.map(x=>x.points), C), n = list.length, cost = n*C.fee;
  return {n, cost, pay: J.pay, roi: cost ? J.pay/cost-1 : null, cashed: J.cashed, top1: J.top1, top01: J.top01, best: J.best, copies, heavy, known};
}

/* ---------- search ----------
   items: prepared slates. Returns {cands:[{rule, rows, agg}], cur (the current rule's candidate), plain, you (agg of your
   entries), skipped:[{rule, why}]} */
function search(items, rules, onStep){
  const F = start(items);
  rules.forEach((r, i)=>{ if(onStep) onStep(i, rules.length); addRule(F, items, r); });
  return finish(F);
}
// the pieces, so a page can run rules in chunks: start -> addRule for each -> finish
function start(items){
  const youRows = []; for(const it of items) for(const C of it.cs){ const p = BC.playedOf(C); youRows.push({slate: it.key, key: it.key+'|'+C.id, C, site: it.site, sport: it.sport||'', size: BC.sizeOf(C), picker: p, played: p}); }
  const both = items.length && items.every(it=>it.Z);
  const run2 = (rule, f) => mkCand2(rule, items.flatMap(it=>f(it, 'entries')), items.flatMap(it=>f(it, 'max')));
  const plain = run2({cap:'plain'}, (it, m)=>runItem(it, null, true, m)), plain0 = both ? run2({cap:'plain', pool:'zero'}, (it, m)=>runItem(it, null, 'zero', m)) : null;
  const you = mkCand({cap:'you'}, youRows); you.max = you; // your entries are the same in both modes
  // slates whose default pool stands in for min salary 0 (3+ games, one pool): left out of poolCompare
  const onePool = new Set(items.filter(it=>it.Z && it.Z.same).map(it=>it.key));
  const dates = new Map(items.filter(it=>it.date).map(it=>[it.key, it.date])); // the luck check redraws whole days
  return {cands: [], skipped: [], plain, plain0, both, onePool, you, dates, cur: null, _views: {}};
}
// a candidate in both modes: entries-mode fields at the top level, contest-max ones under .max
const mkCand2 = (rule, rows, maxRows) => { const c = mkCand(rule, rows); c.max = mkCand(rule, maxRows); return c; };
const mkCand = (rule, rows) => ({rule, rows, agg: BC.slateAgg(rows), short: new Set(rows.filter(x=>x.short > 0).map(x=>x.slate)).size});
function addRule(F, items, r){
  const miss = items.filter(it=>!canRun(r.pool==='zero' ? (it.Z||{}).S || it.S : it.S, r));
  if(miss.length){ F.skipped.push({rule: r, why: r.order && r.order!=='savant' && miss.some(it=>!view(it.S, r.order)) ? `${miss.length} slate${miss.length===1?'':'s'} whose pool has no ${/top1/.test(r.order) ? 'Top 1%' : 'P90'} values` : needsOwn(r) ? `${miss.length} slate${miss.length===1?'':'s'} without a projections file` : `${miss.length} slate${miss.length===1?'':'s'} without lineup ownership`}); return null; }
  const rows = [], mrows = []; for(const it of items){ rows.push(...runItem(it, r)); mrows.push(...runItem(it, r, false, 'max')); }
  const c = mkCand2(r, rows, mrows); F.cands.push(c); if(isCurrent(r)) F.cur = c; return c;
}
function finish(F){ if(!F.cur) F.cur = F.cands.find(c=>isCurrent(c.rule)) || null; F._views = {}; F._cm = null; return F; }
/* The run seen in one mode: 'entries' = F itself, 'max' = the same rules' contest-max results (same shape, so rank,
   verdict, holdout, oneAtATime and poolCompare work on either). */
function modeView(F, mode){
  if(mode!=='max') return F; if(F._views && F._views.max) return F._views.max;
  const m = c => c ? (c.max || c) : c, cands = F.cands.map(m);
  const V = {...F, cands, cur: m(F.cur), plain: m(F.plain), plain0: m(F.plain0), you: F.you, mode: 'max'};
  (F._views ||= {}).max = V; return V;
}
/* Rules that beat the current rules on more than half of slates in BOTH modes (person's rule: a change has to win both
   ways), best first by the lower of the two "without best slate" ROIs. */
function bothModes(F){
  const M = modeView(F, 'max'); if(!F.cur || !M.cur) return [];
  const out = [];
  F.cands.forEach((c, i)=>{ if(isCurrent(c.rule)) return; const a = stats(c, F.cur.agg), b = stats(M.cands[i], M.cur.agg);
    if(a.slatesOf && b.slatesOf && a.slatesBeat > a.slatesOf/2 && b.slatesBeat > b.slatesOf/2) out.push({c, a, b, score: Math.min(a.trim, b.trim)}); });
  return out.sort((x, y)=>y.score-x.score || simpler(x.c.rule)-simpler(y.c.rule));
}
// skip: one slate left out (holdouts), from totals kept per candidate; only the parts a holdout needs
const stats = (c, curAgg, skip) => skip==null ? BC.aggStats(c.agg, curAgg, null, true) : BC.looSlates(c.agg, curAgg, skip);
const beatsHalf = s => !!s.slatesOf && s.slatesBeat > s.slatesOf/2;
// every slate in either mode (the held-out slates)
const slateKeys = F => { const M = modeView(F, 'max'); return [...new Set([...F.cur.agg.keys(), ...M.cur.agg.keys()])]; };
/* Holdout of a both-modes choice: leave one slate out, choose a rule on the other slates with choose(skip) -> index into
   F.cands or -1 (= current), then score the left-out slate in each mode. Per-slate ROI of those choices vs the current
   rules, in each mode: {entries:{roi, def, beat, of}, max:{...}, adopted (slates where a rule other than current was chosen)}. */
function bothHoldoutBy(F, choose){
  const M = modeView(F, 'max'); if(!F.cur || !M.cur) return null;
  const acc = () => ({sr:0, sd:0, of:0, beat:0}), E = acc(), X = acc(); let adopted = 0, n = 0;
  const add = (A, c, cur, s) => { const a = c.agg.get(s), d = cur.agg.get(s); if(!a || !d || !a.cost || !d.cost) return; const ra = a.pay/a.cost, rd = d.pay/d.cost; A.sr += ra; A.sd += rd; A.of++; if(ra > rd + 1e-9) A.beat++; };
  for(const s of slateKeys(F)){ const i = choose(s); n++; if(i >= 0) adopted++;
    add(E, i >= 0 ? F.cands[i] : F.cur, F.cur, s); add(X, i >= 0 ? M.cands[i] : M.cur, M.cur, s); }
  const out = A => ({roi: A.of ? A.sr/A.of-1 : null, def: A.of ? A.sd/A.of-1 : null, beat: A.beat, of: A.of});
  const r = {entries: out(E), max: out(X), adopted, slates: n};
  r.wins = r.entries.roi!=null && r.max.roi!=null && r.entries.roi > r.entries.def + 1e-9 && r.max.roi > r.max.def + 1e-9;
  return r;
}
/* One rule vs the current rules: on the other slates, switch to it only if it beats the current rules on more than half
   of slates in both modes (the person's bar), else keep current; score the left-out slate. */
function pairHoldout(F, c){
  const M = modeView(F, 'max'), i = F.cands.indexOf(c); if(i < 0 || !F.cur) return null;
  return bothHoldoutBy(F, s => beatsHalf(stats(F.cands[i], F.cur.agg, s)) && beatsHalf(stats(M.cands[i], M.cur.agg, s)) ? i : -1);
}
/* The whole "beats current on more than half of slates in both modes" list as a choice: on the other slates, rebuild
   the list and take its top rule (best lower "without best slate"); none -> current. */
function bothListHoldout(F){
  const M = modeView(F, 'max'); if(!F.cur) return null; if(F._blh && F._blh.n===F.cands.length) return F._blh.r; // slow on big grids: once per run
  const curI = F.cands.map(c=>isCurrent(c.rule)), ties = F.cands.map(c=>simpler(c.rule));
  const r = bothHoldoutBy(F, s => { let best = -1, bv = -Infinity, bt = Infinity;
    F.cands.forEach((c, i)=>{ if(curI[i]) return; const a = stats(c, F.cur.agg, s); if(!beatsHalf(a)) return; const b = stats(M.cands[i], M.cur.agg, s); if(!beatsHalf(b)) return;
      const v = Math.min(a.trim, b.trim), t = ties[i]; if(v > bv + 1e-12 || (Math.abs(v-bv)<=1e-12 && t < bt)){ best = i; bv = v; bt = t; } });
    return best; });
  F._blh = {n: F.cands.length, r}; return r;
}
/* Head-to-head: the current rules vs the H2H rules only (showdown). For each rule: stats in both modes + pairHoldout;
   for each ranking method, the holdout of choosing among just these rules, in each mode. Change only if a rule beats
   current on more than half of slates in both modes AND its holdout beats current in both modes. */
function headToHead(F){
  const M = modeView(F, 'max'); if(!F.cur || !M.cur) return null;
  const ids = new Set(h2h().map(ruleId)), idx = F.cands.map((c, i)=>ids.has(ruleId(c.rule)) ? i : -1).filter(i=>i >= 0);
  if(!idx.length) return null;
  const rules = idx.map(i=>{ const c = F.cands[i], a = stats(c, F.cur.agg), b = stats(M.cands[i], M.cur.agg), H = pairHoldout(F, c);
    const half = beatsHalf(a) && beatsHalf(b), change = half && !!(H && H.wins);
    return {c, a, b, H, half, change, why: !half ? 'doesn\'t beat current on more than half of slates in both modes' : !(H && H.wins) ? 'loses the holdout in '+(H && H.entries.roi > H.entries.def + 1e-9 ? 'contest max' : H && H.max.roi > H.max.def + 1e-9 ? 'your entries' : 'both modes') : 'wins both modes and the holdout in both'}; });
  const fc = [F.cur, ...idx.map(i=>F.cands[i])], mc = [M.cur, ...idx.map(i=>M.cands[i])];
  const methods = BC.METHODS.map(([m, name])=>({m, name, entries: BC.holdout(fc, F.cur.agg, m, c=>simpler(c.rule), true), max: BC.holdout(mc, M.cur.agg, m, c=>simpler(c.rule), true)}));
  return {rules, methods, cur: {a: stats(F.cur, F.cur.agg), b: stats(M.cur, M.cur.agg)}};
}
/* The dig test: the current rules with only the digging / loosening plan changed. Kept out of F.cands, so the verdicts and
   holdouts above it stay what they were. Returns {F (cands: current + every plan), rows: [{c, plan, a, b, H, change, same,
   wa, wb, ua, ub}]}; wa / wb = winLoss, change = more slates better than worse and higher ROI in both modes + holdout; same = picks as the current rules in both modes; ua / ub = usage(), your entries / contest max. */
const digRun = (F, items) => digFinish(F, [F.cur, ...digPlans(FMT).map(p=>digCand(items, p))]); // the page runs it in chunks
const digCand = (items, plan) => { const r = {...CURRENT, dig: plan}; return mkCand2(r, items.flatMap(it=>runItem(it, r)), items.flatMap(it=>runItem(it, r, false, 'max'))); };
function digFinish(F, cands){
  if(!F.cur) return null;
  const D = {cands, cur: F.cur, you: F.you, plain: F.plain, plain0: null, _views: {}}, M = modeView(D, 'max');
  const eq = (x, y) => x.length===y.length && x.every((r, i)=>r.maxRank===y[i].maxRank && Math.abs(r.picker.pay-y[i].picker.pay) < 1e-6 && r.made===y[i].made);
  const rows = cands.map((c, i)=>{ const cur = i===0, a = stats(c, F.cur.agg), b = stats(M.cands[i], M.cur.agg), wa = winLoss(c, F.cur, null), wb = winLoss(c.max, F.cur.max, null), H = cur ? null : bothHoldoutBy(D, s=>digWins(c, F.cur, s) ? i : -1);
    return {c, plan: cur ? '' : c.rule.dig, cur, a, b, wa, wb, H, same: !cur && eq(c.rows, F.cur.rows) && eq(c.max.rows, F.cur.max.rows), ua: usage(c), ub: usage(c.max),
      change: !cur && digWins(c, F.cur, null) && a.roi > rowsRoi(F.cur) && b.roi > rowsRoi(F.cur.max) && !!(H && H.wins)}; });
  return {F: D, rows};
}
const rowsRoi = c => stats(c, null).roi;
/* Slates where the plan did better (w) or worse (l) than the current rules. Many slates never run out of lineups, so the
   plan changes nothing there; those ties are left out, instead of "more than half of all slates" as for the other rules. */
function winLoss(c, cur, skip){
  let w = 0, l = 0; for(const [s, a] of c.agg){ if(s===skip) continue; const d = cur.agg.get(s); if(!a.cost || !d || !d.cost) continue; const x = a.pay/a.cost - d.pay/d.cost; if(x > 1e-9) w++; else if(x < -1e-9) l++; }
  return {w, l};
}
const digWins = (c, cur, skip) => { const a = winLoss(c, cur, skip), b = winLoss(c.max, cur.max, skip); return a.w > a.l && b.w > b.l; };
/* How much a rule had to give, every slate counting once: loose = share of picks made after something loosened, free =
   share made with no caps left, slates = slates where anything loosened, deep = median deepest pick, short = slates with
   entries left empty. */
function usage(c){
  const by = new Map(); for(const x of c.rows){ if(x.made==null) continue; let v = by.get(x.slate); if(!v) by.set(x.slate, v = {l: 0, f: 0, n: 0, m: 0, s: 0}); v.l += x.loose; v.f += x.free; v.n += x.made; v.m = Math.max(v.m, x.maxRank); if(x.short) v.s = 1; }
  const V = [...by.values()].filter(v=>v.n), k = V.length||1, d = V.map(v=>v.m).sort((a, b)=>a-b);
  return {of: V.length, loose: V.reduce((s, v)=>s+v.l/v.n, 0)/k, free: V.reduce((s, v)=>s+v.f/v.n, 0)/k, slates: V.filter(v=>v.l).length, deep: d.length ? d[(d.length-1)>>1] : 0, short: V.filter(v=>v.s).length};
}
/* How good are lineups by pool rank? Every pool lineup entered on its own in every paid contest of its slate, grouped by its
   Savant Score place in the pool. No picking rule involved, so thousands of lineups per slate speak instead of 20.
   rankItem -> [{slate, band, roi, top1 (share finishing top 1%), n}]; rankBands -> per band: roi / trim (per slate, without
   the best slate), top1, beat = slates where the band's top 1% rate is above the whole pool's. */
const RANK_BANDS = [[1,50],[51,150],[151,300],[301,500],[501,1000],[1001,2500],[2501,5000],[5001,Infinity]];
function rankItem(it){
  const cs = it.cs.filter(C=>C.fee > 0 && C.A.table), n = it.S.rows.length, sum = RANK_BANDS.map(()=>({p: 0, t: 0, n: 0})); let T = 0, all = 0;
  for(const C of cs){ const memo = new Map();
    for(let q=0;q<n;q++){ const v = BC.lineupPoints(it.S.rows[q].r, it.slate, C).points; if(v==null || !Number.isFinite(v)) continue;
      let J = memo.get(v); if(!J){ J = jointScore([v], C); memo.set(v, J); }
      const s = sum[RANK_BANDS.findIndex(b=>q+1 <= b[1])]; s.p += J.pay/C.fee; s.t += J.top1; s.n++; T += J.top1; all++; } }
  return sum.map((s, i)=>({slate: it.key, band: i, roi: s.n ? s.p/s.n-1 : null, top1: s.n ? s.t/s.n : null, pool1: all ? T/all : null, n: s.n})).filter(x=>x.n);
}
function rankBands(rows){
  return RANK_BANDS.map((b, i)=>{ const R = rows.filter(x=>x.band===i), k = R.length; if(!k) return null; const s = R.reduce((a, x)=>a+x.roi, 0), mx = Math.max(...R.map(x=>x.roi));
    return {from: b[0], to: b[1], slates: k, roi: s/k, trim: k > 1 ? (s-mx)/(k-1) : s/k, top1: R.reduce((a, x)=>a+x.top1, 0)/k, beat: R.filter(x=>x.top1 > x.pool1 + 1e-12).length}; }).filter(Boolean);
}
/* Rank candidates by a method ('robust' = per-slate ROI without the best slate, 'slates' = share of slates beating the
   current rule, 'roi' = per-slate ROI). Returns [{c, st, score}] best first. */
function rank(F, method){
  const curAgg = F.cur ? F.cur.agg : null;
  return F.cands.map(c=>{ const st = stats(c, curAgg); return {c, st, score: BC.scoreOf(st, method)}; }).sort((a,b)=>b.score-a.score || simpler(a.c.rule)-simpler(b.c.rule));
}
// ties go to the rule closest to the current one
/* per-player pool share limit differs from current (g5p only counts when both rules have a 5+ game rule) */
const perDiff = r => (r.per||0)!==(CURRENT.per||0) || (!!r.g5 && !!CURRENT.g5 && (r.g5p||0)!==(CURRENT.g5p||0));
const simpler = r => KNOBS.filter(k=>r[k]!==CURRENT[k]).length + ((r.g5||'')!==(CURRENT.g5||'') ? 1 : 0) + (perDiff(r) ? 1 : 0) + ((r.g24||'')!==(CURRENT.g24||'') ? 1 : 0) + (!!r.split!==!!CURRENT.split ? 1 : 0) + (ufDiff(r) ? 1 : 0);
/* Holdout (leave one slate out) of choosing the top rule by a method: per-slate ROI of those choices vs the current rule. */
function holdout(F, method){ return F.cur ? BC.holdout(F.cands, F.cur.agg, method, c=>simpler(c.rule), true) : null; }
/* Verdict for one method: switch only if the top rule beats the current rule on more than half of slates AND its holdout
   beats the current rule (person's overfitting guard, Dec 12). */
function verdict(F, method){
  const R = rank(F, method), top = R[0], H = holdout(F, method);
  if(!top || !F.cur) return {top, H, change: false, why: 'No current-rule run.'};
  if(isCurrent(top.c.rule)) return {top, H, change: false, why: 'The current rule ranks first.'};
  const st = top.st, half = st.slatesOf ? st.slatesBeat > st.slatesOf/2 : false, ho = H && H.roi!=null && H.def.roi!=null && H.roi > H.def.roi + 1e-9;
  return {top, H, change: half && ho, half, ho, why: !half ? `wins only ${st.slatesBeat} of ${st.slatesOf} slates` : !ho ? 'loses the holdout check' : `wins ${st.slatesBeat} of ${st.slatesOf} slates and the holdout`};
}
/* One change at a time: for each knob value, the current rule with only that changed, vs the current rule. */
function oneAtATime(F){
  const curAgg = F.cur ? F.cur.agg : null, out = [];
  for(const c of F.cands){ const diff = KNOBS.filter(k=>c.rule[k]!==CURRENT[k]);
    if((c.rule.g5||'')!==(CURRENT.g5||'') || (c.rule.g24||'')!==(CURRENT.g24||'')) diff.push('games'); // classic rule by game count
    if(perDiff(c.rule)) diff.push('per'); // NFL classic per-player pool share x2 on/off
    if(!!c.rule.split!==!!CURRENT.split) diff.push('split'); // one rule for every contest instead of the size split
    if(ufDiff(c.rule)) diff.push('uf'); // small contests: players different never goes down
    if(diff.length > 1) continue;
    out.push({knob: diff[0] || '', c, st: stats(c, curAgg)}); }
  return out.sort((a,b)=>KNOBS.indexOf(a.knob)-KNOBS.indexOf(b.knob) || (b.st.roi||0)-(a.st.roi||0));
}

/* Min salary 0 vs default pool, in a run that has both: every rule run on both pools, paired.
   Returns {pairs, zeroWins (rules where min salary 0 has the higher per-slate ROI), zeroMajority (rules where it beats
   the default on more than half of slates), n, bestDef, bestZero (top rule on each pool by the method), slateWins} */
function poolCompare(F, method){
  if(!F.both) return null;
  const one = F.onePool || new Set(), only = agg => one.size ? new Map([...agg].filter(([sl])=>!one.has(sl))) : agg;
  const byId = new Map(); for(const c of F.cands){ const id = ruleId({...c.rule, pool:'default'}); const e = byId.get(id) || {}; e[c.rule.pool==='zero' ? 'z' : 'd'] = c; byId.set(id, e); }
  let n = 0, zeroWins = 0, zeroMajority = 0; const pairs = [];
  for(const [id, e] of byId){ if(!e.d || !e.z) continue; n++;
    const da = only(e.d.agg), za = only(e.z.agg);
    const sd = BC.aggStats(da, null, null, true), sz = BC.aggStats(za, null, null, true); if(sz.roi > sd.roi) zeroWins++;
    let w = 0, of = 0; for(const [sl, a] of za){ const b = da.get(sl); if(!a.cost || !b || !b.cost) continue; of++; if(a.pay/a.cost > b.pay/b.cost + 1e-9) w++; }
    if(of && w > of/2) zeroMajority++; pairs.push({id, d: e.d, z: e.z, sd, sz, w, of}); }
  const R = rank(F, method), bestDef = R.find(x=>(x.c.rule.pool||'default')==='default'), bestZero = R.find(x=>x.c.rule.pool==='zero');
  const cur = pairs.find(x=>isCurrent(x.d.rule));
  const slates = new Set([...(F.cur || F.cands[0] || {agg: new Map()}).agg.keys()].filter(sl=>!one.has(sl))).size;
  return {pairs, n, zeroWins, zeroMajority, bestDef, bestZero, cur, slates, onePool: one.size};
}
/* DK vs FD (person, Dec 17): verdicts stay on both sites together; this is a check for site-specific behavior. Rules:
   current, the head-to-head rules, and the top n of each ranking in each mode. For each rule, mode and site: per-slate
   stats on that site's slates only (vs the current rules on the same slates). A rule is flagged when, in a mode, it beats
   current on one site (more than half of slates and higher ROI per slate) but clearly loses on the other (half of slates
   or fewer and ROI per slate at least SPLIT_GAP below current). Returns null unless the run has both sites. */
const SPLIT_GAP = 0.10;
function siteSplit(F, n){
  const M = modeView(F, 'max'); if(!F.cur || !M.cur) return null;
  const siteOf = new Map(); for(const c of [F.cur, M.cur]) for(const x of c.rows) if(x.site) siteOf.set(x.slate, x.site);
  const sites = ['DK','FD'].filter(st=>[...siteOf.values()].includes(st)); if(sites.length < 2) return null;
  const only = (agg, st) => new Map([...agg].filter(([sl])=>(siteOf.get(sl)||'DK')===st));
  const {idx, hid} = checkIdx(F, n);
  const curS = {}; for(const [mode, V] of [['entries', F], ['max', M]]){ curS[mode] = {}; for(const st of sites) curS[mode][st] = BC.aggStats(only(V.cur.agg, st), V.cur.agg, null, true); }
  const beats = (s, c) => !!s.slatesOf && s.slatesBeat > s.slatesOf/2 && s.roi!=null && c.roi!=null && s.roi > c.roi + 1e-9;
  const loses = (s, c) => !!s.slatesOf && s.slatesBeat <= s.slatesOf/2 && s.roi!=null && c.roi!=null && s.roi < c.roi - SPLIT_GAP;
  const rules = idx.map(i=>{ const c = F.cands[i], cur = isCurrent(c.rule), out = {c, cur, h2h: hid.has(ruleId(c.rule)), flags: []};
    for(const [mode, V] of [['entries', F], ['max', M]]){ out[mode] = {};
      for(const st of sites) out[mode][st] = BC.aggStats(only(V.cands[i].agg, st), V.cur.agg, null, true);
      if(!cur) for(const a of sites) for(const b of sites) if(a!==b && beats(out[mode][a], curS[mode][a]) && loses(out[mode][b], curS[mode][b])) out.flags.push({mode, wins: a, loses: b}); }
    return out; });
  const slates = Object.fromEntries(sites.map(st=>[st, [...siteOf.values()].filter(x=>x===st).length]));
  return {sites, slates, cur: curS, rules, gap: SPLIT_GAP};
}
/* Rules for the split checks: current, the head-to-head rules, and the top n of each ranking in each mode (indexes
   into F.cands). */
function checkIdx(F, n){
  const M = modeView(F, 'max'), idx = [], seen = new Set(), add = i => { if(i >= 0 && !seen.has(i)){ seen.add(i); idx.push(i); } };
  add(F.cands.indexOf(F.cur));
  const hid = new Set(h2h().map(ruleId)); F.cands.forEach((c, i)=>{ if(hid.has(ruleId(c.rule))) add(i); });
  for(const V of [F, M]) for(const [m] of BC.METHODS) rank(V, m).slice(0, n||3).forEach(x=>add(V.cands.indexOf(x.c)));
  return {idx, hid};
}
/* By contest size (person, Dec 17: does pooling very different contest sizes distort the verdicts?). Groups as
   BC.SIZES: single entry (max 1), small multi-entry (field under 5,000), large GPP (5,000+). For each check rule, mode
   and group: per-slate stats on that group's contests only (each slate's contests of that size, vs the current rules on
   the same contests). Flag = beats current in one group (more than half of slates and higher ROI per slate) but clearly
   loses in another (half or fewer and ROI per slate SPLIT_GAP+ below current). Groups under SIZE_THIN slates are thin. */
const SIZE_THIN = 20;
/* Contests of 5,000+ entries by real field size (person, Dec 29). Report only: the Picker's own split stays at 5,000. The
   all-5,000+ group stays next to the bands. The bands are never flagged (each is a slice of a group that is). When every
   5,000+ contest is in one band, that band would repeat the 5,000+ group, so it is only named (only). */
const BANDS = [['b5','5-10k', 5e3], ['b10','10-20k', 1e4], ['b20','20-50k', 2e4], ['b50','50-100k', 5e4], ['b100','100k+', 1e5]];
const BAND_NAME = Object.fromEntries(BANDS), isBand = g => Object.hasOwn(BAND_NAME, g);
const bandOf = field => { let b = ''; for(const [k, , from] of BANDS) if(field >= from) b = k; return b; };
const fieldOf = C => C && C.std && C.std.entries ? C.std.entries.length : 0;
function sizeSplit(F, n){
  const S = groupSplit(F, n, '_sz', x=>x.size==='large' ? ['large', bandOf(fieldOf(x.C))] : x.size, [...BC.SIZES.map(([g])=>g), ...BANDS.map(([g])=>g)], {...Object.fromEntries(BC.SIZES), ...BAND_NAME}, isBand);
  if(S){ const b = S.groups.filter(isBand); if(b.length===1){ S.only = b[0]; S.groups = S.groups.filter(g=>!isBand(g)); for(const m of ['entries','max']) S.thin[m] = S.thin[m].filter(g=>!isBand(g)); } }
  return S; }
/* By lineup count (person, Dec 20: do rules do differently entering 20 lineups vs 150?). Contests grouped by their
   entry limit as seen in the standings (C.maxN, the most entries anyone had): 1, 2-20, 21-150. In contest max mode each
   contest gets that many picks; in your entries mode it gets your entries (one pick handed out like the upload file).
   Same rules, stats and flags as sizeSplit. */
const COUNT_GROUPS = [['n1','1 lineup (single entry)'], ['n20','2-20 lineups'], ['n150','21-150 lineups']];
const countGroup = N => (N||1) <= 1 ? 'n1' : N <= 20 ? 'n20' : 'n150';
/* By sport (all-sports runs): each sport's slates only, vs the current rules (each sport's own) on the same slates. */
function sportSplit(F, n){ if(!F.cur) return null;
  const sports = [...new Set(F.cur.rows.map(x=>x.sport||'?'))].sort();
  return groupSplit(F, n, '_sp', x=>x.sport||'?', sports, Object.fromEntries(sports.map(s=>[s, s==='?' ? 'Sport unknown' : s]))); }
function countSplit(F, n){ return groupSplit(F, n, '_nc', x=>countGroup(x.C && x.C.maxN), COUNT_GROUPS.map(([g])=>g), Object.fromEntries(COUNT_GROUPS)); }
/* groupOf(row) = its group, or a list of groups; noFlag(group) = shown, but left out of the flags */
function groupSplit(F, n, tag, groupOf, order, names, noFlag){
  const inG = (x, g) => { const v = groupOf(x); return Array.isArray(v) ? v.includes(g) : v===g; };
  const M = modeView(F, 'max'); if(!F.cur || !M.cur) return null;
  const by = (c, g) => { const k = tag+g; return c[k] || (c[k] = BC.slateAgg(c.rows.filter(x=>inG(x, g)))); };
  const groups = order.filter(g=>[F.cur, M.cur].some(c=>by(c, g).size));
  const fg = noFlag ? groups.filter(g=>!noFlag(g)) : groups, {idx, hid} = checkIdx(F, n), curS = {}, count = {};
  for(const [mode, V] of [['entries', F], ['max', M]]){ curS[mode] = {}; count[mode] = {};
    for(const g of groups){ const a = by(V.cur, g); curS[mode][g] = BC.aggStats(a, a, null, true);
      count[mode][g] = {slates: curS[mode][g].slates, contests: V.cur.rows.filter(x=>inG(x, g) && x.picker && x.picker.n).length}; } }
  const beats = (s, c) => !!s.slatesOf && s.slatesBeat > s.slatesOf/2 && s.roi!=null && c.roi!=null && s.roi > c.roi + 1e-9;
  const loses = (s, c) => !!s.slatesOf && s.slatesBeat <= s.slatesOf/2 && s.roi!=null && c.roi!=null && s.roi < c.roi - SPLIT_GAP;
  const rules = idx.map(i=>{ const c = F.cands[i], cur = isCurrent(c.rule), out = {c, cur, h2h: hid.has(ruleId(c.rule)), flags: []};
    for(const [mode, V] of [['entries', F], ['max', M]]){ out[mode] = {};
      for(const g of groups) out[mode][g] = BC.aggStats(by(V.cands[i], g), by(V.cur, g), null, true);
      if(!cur) for(const a of fg) for(const b of fg) if(a!==b && beats(out[mode][a], curS[mode][a]) && loses(out[mode][b], curS[mode][b])) out.flags.push({mode, wins: a, loses: b}); }
    return out; });
  const thin = {}; for(const mode of ['entries','max']) thin[mode] = groups.filter(g=>count[mode][g].slates < SIZE_THIN);
  return {groups, names, count, cur: curS, rules, gap: SPLIT_GAP, thin, thinN: SIZE_THIN};
}
/* How a slate's ROI weighs its contests. Slate ROI = slate payout / slate fees, so each contest counts by its fees
   (entries x fee): one big contest can carry the slate. weighCheck reports, for the current rules in each mode, how
   often one contest holds most of a slate's fees; contestMean(F) is the same run re-scored with each slate's ROI = the
   plain average of its contests' ROIs (every contest on a slate counts the same), so verdicts can be compared. */
function weighCheck(F){
  const M = modeView(F, 'max'); if(!F.cur || !M.cur) return null;
  const one = c => { const by = new Map(); for(const x of c.rows){ const p = x.picker; if(!p || !p.n || !p.cost) continue; (by.get(x.slate) || by.set(x.slate, []).get(x.slate)).push({cost: p.cost, roi: p.pay/p.cost-1, size: x.size}); }
    let multi = 0, over50 = 0, over75 = 0, shareSum = 0, flip = 0, gapSum = 0; const sizeCost = {};
    for(const [, L] of by){ for(const x of L) sizeCost[x.size] = (sizeCost[x.size]||0) + x.cost;
      if(L.length < 2) continue; multi++;
      const tot = L.reduce((s, x)=>s+x.cost, 0), top = Math.max(...L.map(x=>x.cost))/tot; shareSum += top; if(top >= 0.5) over50++; if(top >= 0.75) over75++;
      const w = L.reduce((s, x)=>s+x.cost*x.roi, 0)/tot, m = L.reduce((s, x)=>s+x.roi, 0)/L.length; gapSum += Math.abs(w-m); if((w > 0) !== (m > 0)) flip++; }
    const tc = Object.values(sizeCost).reduce((a, b)=>a+b, 0);
    return {slates: by.size, multi, over50, over75, avgTop: multi ? shareSum/multi : null, avgGap: multi ? gapSum/multi : null, flip, costShare: Object.fromEntries(Object.entries(sizeCost).map(([g, v])=>[g, tc ? v/tc : 0]))}; };
  return {entries: one(F.cur), max: one(M.cur)};
}
// rows re-scored so a slate's "pay/cost" is the mean of its contests' ROIs (+1): each contest cost 1, paid its ROI+1
const meanRows = rows => rows.map(x=>x.picker && x.picker.n && x.picker.cost ? {...x, picker: {...x.picker, pay: x.picker.pay/x.picker.cost, cost: 1}} : x);
function contestMean(F){
  if(F._cm) return F._cm;
  const re = c => { if(!c) return c; const r = {...c, agg: BC.slateAgg(meanRows(c.rows))}; if(c.max && c.max!==c) r.max = {...c.max, agg: BC.slateAgg(meanRows(c.max.rows))}; else if(c.max===c) r.max = r; return r; };
  const cands = F.cands.map(re), cur = F.cur ? cands[F.cands.indexOf(F.cur)] : null;
  return F._cm = {...F, cands, cur, plain: re(F.plain), plain0: re(F.plain0), you: re(F.you), _views: {}, _blh: null, weighting: 'contest mean'};
}
/* Dollars (person, Dec 21: "I want dollar figure"). Totals across the run, not per-slate averages: fees, estimated
   payout (Dupe Checker model) and net $, in each mode, overall and by sport and by site. Net without best slate = net
   minus the single slate that made the most. Rules: current, no diversification, your entries (what you played; the
   same in both modes), the head-to-head rules and the top n rules that win both modes. */
function moneyOf(c, keep){
  const o = {fees: 0, pay: 0, contests: 0}, bySlate = new Map(); if(!c) return null;
  for(const x of c.rows){ const p = x.picker; if(!p || !p.n || (keep && !keep(x))) continue;
    o.fees += p.cost; o.pay += p.pay; o.contests++; bySlate.set(x.slate, (bySlate.get(x.slate)||0) + p.pay - p.cost); }
  const nets = [...bySlate.values()]; o.slates = nets.length; o.net = o.pay - o.fees; o.roi = o.fees ? o.pay/o.fees - 1 : null;
  o.best = nets.length ? Math.max(...nets) : 0; o.trimNet = nets.length > 1 ? o.net - o.best : o.net; o.up = nets.filter(v=>v > 1e-9).length;
  return o;
}
function money(F, n){
  const M = modeView(F, 'max'); if(!F.cur || !M.cur) return null;
  const rows = [], seen = new Set();
  const add = (i, kind) => { if(i < 0 || seen.has(i)) return; seen.add(i); rows.push({kind, c: F.cands[i], e: F.cands[i], m: M.cands[i]}); };
  add(F.cands.indexOf(F.cur), 'current');
  rows.push({kind: 'plain', e: F.plain, m: M.plain});
  rows.push({kind: 'you', e: F.you, m: null});
  const hid = new Set(h2h().map(ruleId)); F.cands.forEach((c, i)=>{ if(hid.has(ruleId(c.rule))) add(i, 'h2h'); });
  bothModes(F).slice(0, n==null ? 3 : n).forEach(x=>add(F.cands.indexOf(x.c), 'both'));
  const all = F.cur.rows.concat(M.cur.rows);
  const sports = [...new Set(all.map(x=>x.sport||'?'))].sort(), sites = ['DK','FD'].filter(st=>all.some(x=>(x.site||'DK')===st));
  for(const r of rows) for(const mode of ['e','m']){ const c = r[mode]; if(!c){ r[mode+'$'] = null; continue; }
    r[mode+'$'] = {all: moneyOf(c), sport: Object.fromEntries(sports.map(s=>[s, moneyOf(c, x=>(x.sport||'?')===s)])), site: Object.fromEntries(sites.map(st=>[st, moneyOf(c, x=>(x.site||'DK')===st)]))}; }
  return {rows, sports, sites};
}
/* Entries per tournament (person, Dec 22: "optimal entries per tournament"): the current rules at several entry counts in
   every multi-entry contest with standings. Your-entries and contest-max modes only compare your count with the full max.
   - Groups: sport x field size (under 5,000 / 5,000+, the real field) x entry limit (2-20 / 21-150, C.maxN). Each group
     runs every count in all its contests, held to a contest's own limit, so the counts compare on the same contests.
     The 5,000+ groups are also split by BANDS.
   - Each contest gets its own pick per count, by the rule the Picker plays there (contest-size split included).
   - Your picks share the prizes, as everywhere in this backtest (jointScore).
   - Free contests are left out (no fee, so no ROI). */
const ENTRY_COUNTS = {n20: [1, 3, 5, 10, 20], n150: [10, 20, 50, 100, 150]};
const ENTRY_SIZES = [['small','Less than 5,000'], ['large','5,000 or more']], ENTRY_LIMITS = [['n20','2-20'], ['n150','21-150']];
/* One slate: [{slate, sport, size, lim, id, yours, at: Map count -> {n, cost, pay}}], one row per contest. */
function entryItem(it0){
  if(ALL) return inSport(it0.sport, allCur => entryItem1(it0, forSport({...allCur}, allCur)));
  return entryItem1(it0, {...CURRENT});
}
function entryItem1(it, r){
  if(!canRun(it.S, r)) return [];
  const recOf = new Map((it.recs||[]).map(c=>[String(c.id), c])), sm = smallRule(r), byN = new Map(), out = [];
  for(const C of it.cs){ const lim = countGroup(C.maxN); if(lim==='n1' || C.free) continue;
    const small = !!sm && smallRec(recOf.get(String(C.id)), C), at = new Map();
    for(const c of ENTRY_COUNTS[lim]){ const N = Math.min(c, C.maxN), k = (small ? 's' : '')+N; if(!byN.has(k)) byN.set(k, pick(it.S, small ? sm : r, N).picks);
      const pts = byN.get(k).map(row=>ptsOf(it, C, row).points); at.set(c, {n: pts.length, cost: pts.length*C.fee, pay: jointPay(pts, C)}); }
    out.push({slate: it.key, sport: it.sport||'', size: BC.sizeOf(C), band: bandOf(fieldOf(C)), lim, id: String(C.id), maxN: C.maxN, yours: C.entries||0, at}); }
  return out;
}
const median = a => { if(!a.length) return null; const s = a.slice().sort((x, y)=>x-y), m = s.length>>1; return s.length%2 ? s[m] : (s[m-1]+s[m])/2; };
/* rows (every slate's entryItem) -> groups [{sport, size, band ('' = the whole size group), only (the one band all its
   contests are in), lim, slates, contests, yours (median of your entries where you
   entered), thin, counts: [{count, avgN, st (per-slate stats; "beat" = vs the full max), net, trimNet, up, fees}],
   bestRoi, bestNet (counts; by ROI and by net dollars, both without the best slate), hold}].
   hold: choose the best-ROI count on the other slates, score it on the left-out one, vs the full max; same = on how many
   of those the choice was bestRoi. */
function entryCounts(rows){
  const out = [];
  for(const sport of [...new Set(rows.map(x=>x.sport||'?'))].sort()) for(const [size] of ENTRY_SIZES) for(const [lim] of ENTRY_LIMITS){
    const all = rows.filter(x=>(x.sport||'?')===sport && x.size===size && x.lim===lim); if(!all.length) continue;
    const bands = BANDS.map(([b])=>b).filter(b=>all.some(x=>x.band===b));
    for(const band of ['', ...(bands.length > 1 ? bands : [])]){
    const R = band ? all.filter(x=>x.band===band) : all;
    const top = Math.max(...R.map(x=>x.maxN)), list = ENTRY_COUNTS[lim].filter((c, i, a)=>i===0 || a[i-1] < top);
    const cands = list.map(count=>{ const rs = R.map(x=>({slate: x.slate, picker: {...x.at.get(count), top1: 0}})); return {count, rows: rs, agg: BC.slateAgg(rs)}; });
    const full = cands[cands.length-1];
    const counts = cands.map(c=>{ const m = moneyOf(c); return {count: c.count, avgN: c.rows.reduce((s, x)=>s+x.picker.n, 0)/c.rows.length, st: BC.aggStats(c.agg, full.agg, null, true), net: m.net, trimNet: m.trimNet, up: m.up, fees: m.fees}; });
    const best = f => counts.reduce((b, c)=>f(c) > f(b) + 1e-9 ? c : b).count, bestRoi = best(c=>c.st.trim==null ? -Infinity : c.st.trim), bestNet = best(c=>c.trimNet);
    const H = BC.holdout(cands, full.agg, 'robust', c=>c.count, true), slates = full.agg.size;
    out.push({sport, size, band, only: !band && bands.length===1 ? bands[0] : '', lim, top, slates, contests: R.length, thin: slates < SIZE_THIN, yours: median(R.map(x=>x.yours).filter(n=>n > 0)), counts, bestRoi, bestNet,
      hold: H.roi==null ? null : {roi: H.roi, full: H.def.roi, beat: H.beat, of: H.of, same: H.picks.filter(x=>x.c.count===bestRoi).length}}); } }
  return out;
}
/* ---------- trust checks (person, Dec 27: "yes" to three checks instead of more rules) ----------
   1. New slates only (RULE_LOG): each sport's current rule scored on slates played since it was chosen, next to the rule it
      replaced and your entries on the same slates.
   2. Luck check (luckOf / compare): how often a rule still beats the current rules when whole days are redrawn.
   3. Watchlist (WATCH): the few close challengers, in every run, in dollars, over all slates and over the slates since each
      one joined the list.
   None of it changes the verdicts, the holdouts or what the Picker plays.

   RULE_LOG[format|sport]: from = first slate date that counts as new (US Eastern), checked against the merged PR: the slates
   the rule was chosen on all end before it. pr = that PR. prev = the rule it replaced (run with CURRENT = that sport).
   id = ruleSig() of the rule it describes. CHANGING A PICKER RULE: update from, pr, prev and id here (a test compares id
   with the live rule, and the page says so when they differ). */
const ruleSig = () => { const s = smallRule(CURRENT); return ruleId(CURRENT)+(FMT==='classic' ? '|'+curClText() : '|'+curSdText())+(s ? '|small '+ruleId(s) : ''); };
const RULE_LOG = {
  'showdown|NBA': {id:'current/same/5/1/10/off/off/savant/loosen/default/split/uf|no player cap, each captain\'s captain share +10 (NBA large-contest rule)|small share*2/same/5/2/10/off/off/p90 500/loosen/default/uf',
    from:'2026-12-25', pr:229, prev: () => noDrop(CURRENT)},
  'showdown|NFL': {id:'current/same/5/1/10/off/off/savant/loosen/default/split|pool share x1.5 (NFL large-contest rule)|small none/share+10/5/1/10/off/off/savant/loosen/default',
    from:'2026-12-18', pr:173, prev: () => ({...BASE})},
  'showdown|': {id:'current/same/5/1/10/off/off/savant/loosen/default|pool share x1.5 (current)',
    from:'2026-12-14', pr:147, prev: () => ({...BASE, cap:'share+5'})}, // pool share x1.5, chosen on NBA slates
  'classic|NBA': {id:'current/same/5/2/10/off/off/savant/stop/default|each player\'s pool share x2, 2 players different (NBA rule)',
    from:'2026-12-23', pr:215, prev: () => OUTGOING()[0]},
  'classic|NHL': {id:'current/same/5/2/10/off/off/p90 500/loosen/default|hard 50%, 2 players different, top 500 re-picked by P90 (NHL rule)',
    from:'2026-12-23', pr:215, prev: () => OUTGOING()[0]},
  'classic|NFL': {id:'current/same/5/1/10/off/off/savant/loosen/default/g5:top1*2/per:2/g5p:2|flat cap = top 3 avg + each player max pool share x2 (NFL rule)',
    from:'2026-12-20', pr:192, prev: () => noPer(CURRENT)},
  'classic|': {id:'current/same/5/1/10/off/off/savant/loosen/default/g5:top1*2/g5p:2|flat cap = top 3 avg',
    from:'2026-12-20', pr:192, prev: () => noPer(CURRENT)}}; // changed 5+ game slates only
const ruleLog = (sp, fmt) => RULE_LOG[fmt+'|'+sp] || RULE_LOG[fmt+'|'];
/* from = first slate date after the challenger was put on the list (or in the head-to-head), so it was not picked for doing
   well on those slates. That is its fair start, not the day the current rule was chosen. */
const WATCH = {
  'showdown|NFL': [{name:'Flat cap = top player\'s pool share +20', from:'2026-12-26', rule: () => ({...BASE, cap:'top1+20'})}],
  'showdown|NBA': [{name:'Current rule, top 5% of the pool only', from:'2026-12-27', rule: () => ({...CURRENT, depth:5})}],
  'classic|NBA': [{name:'Current rule at pool share x1.5 + top 500 by P90', from:'2026-12-27', rule: () => ({...CURRENT, cap:'share*1.5', order:'p90 500'})},
    {name:'Current rule, skip the chalkiest 10%', from:'2026-12-27', rule: () => ({...CURRENT, chalk:10})}],
  'classic|NHL': [{name:'Current rule with no player cap', from:'2026-12-23', rule: () => ({...OLD(), cap:'none'})}]};
/* Luck check. The slates of one day move together, so whole days are redrawn: from D days, draw D days with repeats, add up
   (rule - current) and count how often the rule comes out ahead; LUCK_DRAWS times, always the same draws (seeded), so a
   rerun on the same slates gives the same answer. A tie counts half. Under LUCK_DAYS days: null (too few to say).
   days: [[$ difference, sum of ROI differences]] -> {usd, roi}, each 0..1. */
const LUCK_DRAWS = 10000, LUCK_DAYS = 8;
function redraw(days){
  const D = days.length; if(D < LUCK_DAYS) return null;
  const A = Float64Array.from(days, d=>d[0]), B = Float64Array.from(days, d=>d[1]); let seed = 20261227, u = 0, r = 0;
  const next = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed>>>15), 1 | seed); t = (t + Math.imul(t ^ (t>>>7), 61 | t)) ^ t; return ((t ^ (t>>>14))>>>0)/4294967296; };
  const pt = v => v > 1e-9 ? 1 : v < -1e-9 ? 0 : 0.5;
  for(let k=0;k<LUCK_DRAWS;k++){ let a = 0, b = 0; for(let i=0;i<D;i++){ const j = Math.floor(next()*D); a += A[j]; b += B[j]; } u += pt(a); r += pt(b); }
  return {usd: u/LUCK_DRAWS, roi: r/LUCK_DRAWS};
}
/* One rule against another in one mode, slate by slate and day by day (cur = null: against breaking even, $0 / 0% ROI).
   keep(slate) limits the slates. Returns {slates, days, net, fees, roi (per slate), top1, curNet, curFees, curRoi, curTop1,
   diff ($), beat / worse (slates by ROI), trimDiff (without the day that helped the rule most), bestDay, luck}. */
function compare(c, cur, dateOf, keep){
  const zero = {pay: 0, cost: 0, top1: 0}, agg = c ? c.agg : new Map(), base = cur ? cur.agg : new Map(), by = new Map();
  const o = {slates: 0, days: 0, net: 0, fees: 0, roi: null, top1: 0, curNet: 0, curFees: 0, curRoi: null, curTop1: 0, diff: 0, beat: 0, worse: 0, trimDiff: 0, bestDay: null, luck: null};
  let ra = 0, na = 0, rb = 0, nb = 0;
  for(const s of new Set([...agg.keys(), ...base.keys()])){ if(keep && !keep(s)) continue;
    const a = agg.get(s) || zero, b = base.get(s) || zero; if(!a.cost && !b.cost && !a.pay && !b.pay) continue;
    const x = (a.pay - a.cost) - (b.pay - b.cost), qa = a.cost ? a.pay/a.cost - 1 : null, qb = b.cost ? b.pay/b.cost - 1 : null, q = qa==null || (cur && qb==null) ? 0 : qa - (qb||0);
    o.slates++; o.net += a.pay - a.cost; o.fees += a.cost; o.top1 += a.top1; o.curNet += b.pay - b.cost; o.curFees += b.cost; o.curTop1 += b.top1; o.diff += x;
    if(qa!=null){ ra += qa; na++; } if(qb!=null){ rb += qb; nb++; } if(q > 1e-9) o.beat++; else if(q < -1e-9) o.worse++;
    const d = (dateOf && dateOf.get(s)) || s, v = by.get(d); if(v){ v[0] += x; v[1] += q; } else by.set(d, [x, q]); }
  o.days = by.size; o.roi = na ? ra/na : null; o.curRoi = nb ? rb/nb : null; o.trimDiff = o.diff;
  for(const [d, v] of by) if(v[0] > 1e-9 && (!o.bestDay || v[0] > o.bestDay.usd)) o.bestDay = {date: d, usd: v[0]};
  if(o.bestDay) o.trimDiff = o.diff - o.bestDay.usd;
  o.same = !!cur && !o.beat && !o.worse && Math.abs(o.diff) < 1e-6; o.luck = o.same ? null : redraw([...by.values()]);
  return o;
}
// both modes; your entries are the same in both, so they only have the first
const compareBoth = (F, c, cur, keep) => ({e: compare(c, cur, F.dates, keep), m: c && c.max===c ? null : compare(c && (c.max||c), cur && (cur.max||cur), F.dates, keep)});
// a rule of the run against the current rules on every slate; the current rules themselves against breaking even
function luckOf(F, c){ if(!F.cur || !c) return null; return c._luck || (c._luck = compareBoth(F, c, c===F.cur ? null : F.cur)); }
/* In words, by dollars, using the weaker of the two modes for "ahead" and the stronger one for "behind". A rule that was put
   forward because it led these same slates reads too high here; only its new slates are a fair test. */
function luckWord(x){
  const L = [x && x.e, x && x.m].filter(Boolean); if(L.length && L.every(o=>o.same)) return 'same picks'; const p = L.filter(o=>!o.same).map(o=>o.luck && o.luck.usd);
  if(!p.length || p.some(v=>v==null)) return 'too few days'; const lo = Math.min(...p), hi = Math.max(...p);
  return lo >= 0.95 ? 'likely real' : lo >= 0.8 ? 'leaning better' : hi <= 0.05 ? 'likely worse' : hi <= 0.2 ? 'leaning worse' : 'could be luck';
}
/* A rule run outside F.cands (so the verdicts and holdouts stay as they were) on one sport's slates. make() builds it with
   CURRENT = that sport. The run's own result is used when the grid already has the rule. Slates whose pool can't run it
   (no P90 values, no ownership) are left out and counted. */
function trustCand(F, items, sport, make){
  const all = ALL; // read before inSport turns it off: an all-sports run's rule with the same id follows each sport, so it isn't this rule
  const go = () => { const r = make(), id = ruleId(r), have = !all && F.cands.find(c=>ruleId(c.rule)===id), text = ruleText(r, FMT);
    if(have) return {c: have, text, left: 0, keys: new Set(items.map(it=>it.key))};
    const ok = items.filter(it=>canRun(it.S, r));
    return {c: mkCand2(r, ok.flatMap(it=>runItem1(it, r)), ok.flatMap(it=>runItem1(it, r, false, 'max'))), text, left: items.length - ok.length, keys: new Set(ok.map(it=>it.key))}; };
  return all ? inSport(sport, go) : go();
}
/* The pieces of the check, so the page can pause between them: trustSteps -> [fn], each adds to T. */
function trustSteps(F, items, T){
  if(!F.cur) return []; const steps = [], fmt = FMT || 'showdown', groups = new Map();
  for(const it of items){ const sp = ALL ? String(it.sport||'').toUpperCase() : SPORT_RAW; if(!groups.has(sp)) groups.set(sp, []); groups.get(sp).push(it); }
  for(const [sport, its] of [...groups].sort((a, b)=>a[0] < b[0] ? -1 : 1)){
    const G = ruleLog(sport, fmt), since = d => { const k = new Set(its.filter(it=>it.date && it.date >= d).map(it=>it.key)); return s => k.has(s); };
    steps.push(()=>{ const keep = since(G.from), P = trustCand(F, its, sport, G.prev), sig = ALL ? inSport(sport, ruleSig) : ruleSig();
      T.fresh.push({sport, from: G.from, pr: G.pr, stale: !!G.id && G.id!==sig, cur: compareBoth(F, F.cur, null, keep), prev: compareBoth(F, P.c, F.cur, keep), prevText: P.text, you: compareBoth(F, F.you, F.cur, keep)}); });
    for(const w of WATCH[fmt+'|'+sport] || []) steps.push(()=>{ const P = trustCand(F, its, sport, w.rule), keep = since(w.from);
      T.watch.push({sport, name: w.name, from: w.from, text: P.text, left: P.left, all: compareBoth(F, P.c, F.cur, s=>P.keys.has(s)), fresh: compareBoth(F, P.c, F.cur, s=>P.keys.has(s) && keep(s))}); }); }
  return steps;
}
function trustRun(F, items){ const T = {fresh: [], watch: []}; trustSteps(F, items, T).forEach(f=>f()); return T; }
const api = {ruleSig, RULE_LOG, ruleLog, WATCH, LUCK_DRAWS, LUCK_DAYS, redraw, compare, compareBoth, luckOf, luckWord, trustCand, trustSteps, trustRun, digSteps, digPlans, digText, digOwn, digRun, digCand, digFinish, usage, RANK_BANDS, rankItem, rankBands, jointScore, BANDS, BAND_NAME, isBand, bandOf, ENTRY_COUNTS, ENTRY_SIZES, ENTRY_LIMITS, jointPay, entryItem, entryCounts, smallRule, smallRec, money, moneyOf, sportSplit, inSport, forSport, isAll, isAllRun: () => ALL, COUNT_GROUPS, countGroup, countSplit, groupSplit, BUDDY_SD, BUDDY_CL, idNamesFrom, contestFits, H2H_NBA, sizeSplit, SIZE_THIN, weighCheck, contestMean, checkIdx, siteSplit, SPLIT_GAP, H2H, H2H_NFL, H2H_CFB, h2h, h2hLabel, setSport, headToHead, pairHoldout, bothListHoldout, bothHoldoutBy, modeView, bothModes, poolCompare, prepareItem, CURRENT, KNOBS, LISTS, MIN_CAP, parseCap, parseLists, grid, gridCount, ruleId, isCurrent, ruleText, capText, prep, canRun, needsOwn, limitFn, pick, pickPlain, handOut, totalEntries, runItem, search, start, addRule, finish, stats, rank, holdout, verdict, oneAtATime, simpler, scoreRows: BC_scoreRows};
if(isNode) module.exports = api; else root.SsBacktestCore = api;
})(typeof window!=='undefined' ? window : globalThis);
