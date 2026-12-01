# DFS slate scheduler

A single web page that reads your DraftKings and FanDuel entry CSVs and shows each slate's first lock and late swap times in Eastern time. It can also schedule ntfy push alerts before each lock.

Open the GitHub Pages site, drop in your entry files, enter your ntfy topic, and tap "Schedule alerts".

- DraftKings times come from the file's "Game Info" column.
- FanDuel times are matched to same-day DraftKings games, then looked up on ESPN's scoreboard. If neither has a time, you can type it in.
- Everything runs in your browser. Files are never uploaded anywhere.

## Dupe Checker (`analytics.html`)

Post-contest duplication and strategy analytics (the former DFS Dupe Checker), linked from the Slate Locks header.

- `js/dupe-core.js`: calculations (no DOM). Definitions and conventions are documented at the top of the file.
- `js/dupe-db.js`: IndexedDB history (`dfsContestAnalytics`), schema migrations, gzip JSON backup/restore, import of old Dupe Checker backups.
- `js/analytics-ui.js`: the page.
- `js/dupe-sync.js`: optional History sync between devices through a private GitHub repo of yours (fine-grained token, Contents read/write, stored only in the browser). Index at `history/index.json.gz`, raw files at `history/src/<hash>.bin`; deletions sync too.
- `node tests/run-tests.js [fixture-dir]`: spec acceptance checks; with a fixture folder it also checks the real contest files (kept out of this public repo).

Everything runs in the browser; uploaded files and history stay on the device unless you export a backup or turn on sync (which writes only to your own private repo).

## Lineup Picker (`picker.html`)

Picks your lineups from a Sim Savant lineup pool with the rules the backtests settled on, and writes a DraftKings upload file.

- Works for DraftKings and FanDuel (FanDuel entries upload template; MVP shares IDs with FLEX). Drop in the Sim Savant pool CSV (needs the "Top 1%" column). The entries file you already added on Slate Locks is reused automatically (the newest saved file whose player list covers the pool; saved in this browser for 4 days, up to 12 files). With Dupe Checker History sync on, Slate Locks also puts each entries file in the sync repo (`entries/index.json.gz`, `entries/<sha256>.csv.gz`, 7 days, newest 40; `js/entry-sync.js`), and the Picker looks there when nothing on this device matches, so a file added on your phone is found on your computer (or between the iPhone home-screen app and Safari, which keep separate storage). You can still choose an entries file by hand.
- Sports: NFL, NBA and NHL on DraftKings and FanDuel, showdown / single game (CPT or MVP first) or classic (no captain cap). The sport comes from the Sim Savant file name (`nba-dk-...`), else the entries file's contest names, else the roster slots. NBA has its own defaults and its own saved rules: captain cap 75%, no Uniqueness floor and no field rule (best over 21 NBA contests). NFL has its own saved rules too, with Max multiple of field 2 (every top setting in the 11-slate NFL ledger backtest used 2x); NHL uses the defaults below (no backtest yet). Projections: FLEX/CPT Own, UTIL/MVP Own (FanDuel STAR and PRO Own count toward the total), or a single Own column on classic.
- Rules (editable, saved in the browser): sort by Top 1% (ties: Top 0.1%, then file order), captain cap 35%, player cap 90%, every pair of lineups at least 2 players different (a captain/flex swap of the same players counts as 0), Uniqueness floor 20 by default (set 0 to turn it off). Caps round half to even. Optional Min salary keeps only lineups at or above that total salary (blank = off). Sort by can switch to Top 0.1% first or Sim Savant ROI.
- Exposure: a Captain table (CPT %) and a Flex table (FLEX % with total in brackets); add the Sim Savant projections file to see projected field ownership beside them.
- Per-player caps: type a Max % next to any player in the Captain or Flex table (saved per slate on this device). Field rules (need the projections file): "Max pts over field" (field + N, off by default) and "Max multiple of field" (field x M, default 2 for NFL, 3 for NHL; clear it to turn off); with both, the lower wins; never below the "Field rule floor" (default 5%). Applied at CPT and in total. Caps round down.
- Lineup count defaults to the number of entries. Contests where you have fewer entries get the top lineups first.
- Players are matched by name from the entries file's player list; without it, by the showdown captain ID offset.
- Single entry only (checkbox, remembered on this device): the Picker fills only entries in contests with "Single Entry" in the name (DraftKings and FanDuel), and the upload file copies every other entry exactly as it is in the entries file (for example Sim Savant Top 1% Coverage lineups already in the GPPs). Other entries that are blank are left out, so they keep whatever they have on the site. Lineups defaults to the number of single-entry entries. It has its own saved rules per sport (`pickerRules:SE:<sport>`): the sport defaults, except NFL uses Uniqueness floor 60 (ledger backtest: best holdout setting for single entry).
- `js/picker-core.js`: calculations (no DOM). picker.html loads it with `?v=N`; bump N whenever the script changes so phones don't run a cached copy. `node tests/picker-tests.js [pool.csv entries.csv expected.txt]` runs the checks.

## Contest ledger (`js/ledger.js`, shown on the Picker)

A record of every slate you load into the Picker, for backtesting.

- Saved when a Sim Savant pool is loaded with the projections or the entries file: date and slate (from the entries file's Game Info, e.g. MIN@SAC), site, sport, each contest with your entry IDs, the Picker rules, and the files (pool, projections, entries, and the upload CSV when you download it). A newer file of the same kind for the same slate replaces the older one.
- A slate saved before its entries file was known gets its contests filled in later from the entries files on this device or in the sync repo. If none matches, it is still prompted: add each contest's standings and your entries are found by your DK name (first tracked player on Dupe Checker), then press Done.
- A slate that was never loaded on the Picker can be started from its DK/FD entries file ("Start a slate from an entries file": date, matchup, sport, contests and entry IDs come from the file; it then asks for standings, pool, projections and sets like any slate), or logged with "…or from standings" (date, sport, slate, then its standings files). Under "Show all slates", any slate can get its pool, projections or entries file added later; an entries file fills in contest names, fees and entry IDs.
- Sim Savant sets: each DraftKings slate also asks for seven Sim Savant lineup sets (Top 1% Coverage with no and with recommended dupe mitigation; Top 1% Diversified at Lowest, Low, Medium, High and Highest penalty). They're DraftKings upload files; add them per set, or several at once / by dropping them on the Picker (slate found by your entry IDs; Sim Savant's file names are arbitrary, so you pick which set each file is from a dropdown). A newer file replaces the older one. "Skip sets" stops asking for that slate. The Backtest tab scores each saved set as an "SS" column beside your entries and the Picker runs.
- From the day after the slate, the Picker tab pulses on every page until each DraftKings contest has its finished standings (contest-standings-<id>.zip or .csv) added or skipped. Add them per contest, or drop them anywhere on the Picker: they're matched by the contest ID in the file name, then by your entry IDs. A file that holds none of your entries for that contest is refused. Asks for three weeks, then stops.
- Storage: index in localStorage `ledger`; files wait in IndexedDB `dfsLedger`. With Dupe Checker History sync on, it syncs through the same private repo (`ledger/index.json.gz`, `ledger/files/<sha256>.gz`) and local copies are dropped once uploaded. Every file can be downloaded again from "Show all slates".

## Backtest (`backtest.html`)

Reruns the Lineup Picker on every slate in the contest ledger that has its pool and finished DraftKings standings, and compares it with what you actually played.

- Rules per sport (Picker defaults to start; NBA has its own). Each run adds a column, so you can change a rule and compare. Lineups per contest: your entries (one Picker run per slate, handed out like the upload file: contests with fewer entries get the top lineups first) or the contest max ("(k/M)" in the standings).
- Your lineups: your entry IDs in the standings. Picker lineups: points from the standings' player results (CPT 1.5x when nobody captained that player; undrafted players score 0 and are listed), each taking the place of one of your entries in the field.
- Estimated payouts from the Dupe Checker model (13% rake, 20% paid), the same for both. Results by sport and by site + format (showdown / classic), plus per contest, with a CSV download.
- Find best settings: per sport, tries every mix of the values under "Values to try" (editable, saved on this device as `findGrid`; default captain cap 25-100%, player cap 70/90/100%, uniques 1-3, Uniqueness floor 0/20/40, field multiple off/2x/3x/4x, field floor 5%, sort by Top 1%; Top 0.1% and ROI sorting can be added), up to 20,000 settings, with a count and time estimate. Min salary floors (default $45K-$49.5K) are tried on the defaults and the 10 best settings. Results lead with a call per sport (switch or keep the defaults, with a confidence level), then the top settings ranked by ROI without each setting's best contest (or slates beating the defaults, or plain ROI), with slates beaten, top 1% finishes, a flag when one contest is half or more of the payout, and how often the holdout check picked each setting. The holdout check hides one slate at a time, picks the winner from the rest, and scores it on the hidden slate; "Which ranking holds up" runs it for each ranking. Below the call, "All three rankings" shows the top 10 by each ranking side by side, each with its own holdout and call, and lists the settings (★) in the top 10 of all three. Contest size, min salary and Sim Savant sets are folded sections. "Use" saves a setting as that sport's Picker rules on this device (`pickerRules:<sport>`, marked as from the Backtest). Exports cover every contest size and all three rankings whatever the dropdowns show: "Copy results" is a plain-text summary to paste into a chat (calls, holdouts and picks, top settings, Sim Savant sets with a head to head, min salary, per slate and per contest lines); "Per-contest CSV" has one row per contest with defaults, you, each ranking's top setting and all 7 sets; "Full data (JSON)" has every distinct setting per slate, per-contest results for the leaders, and holdouts per contest size.
- Sim Savant sets in the search: the sets saved on each slate are candidates too. "Sim Savant sets vs the rules" ranks them with every rule setting on the contests that have all saved sets (with its own leave-one-slate-out over rules and sets), and shows each set on its own contests against the best rules, the defaults and you.
- Contest size: the search results (rules and sets) can be limited to single entry (max 1 entry per user), small multi-entry (under 5,000 entries) or large GPP (5,000+), and a "By contest size" table shows each group's best rules, the defaults, you and its own leave-one-slate-out result.
- With sync on, files come from the sync repo. `js/backtest-core.js` (no DOM); `node tests/backtest-tests.js` runs the checks.
