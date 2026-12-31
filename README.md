# DFS slate scheduler

A single web page that reads your DraftKings and FanDuel entry CSVs and shows each slate's first lock and late swap times in Eastern time. It can also schedule ntfy push alerts before each lock.

Open the GitHub Pages site, drop in your entry files, enter your ntfy topic, and tap "Schedule alerts".

- DraftKings times come from the file's "Game Info" column.
- FanDuel times are matched to same-day DraftKings games, then looked up on ESPN's scoreboard. If neither has a time, you can type it in.
- Everything runs in your browser. Files are never uploaded anywhere.

## Slate Locks (`index.html`, `js/slate-status.js`)

- Each slate has one status and one button: **Needs pool** (Add pool opens the Picker on it), **File ready** (Upload to DK / FD downloads the slate's file; the site's upload page is linked in the slate's details), **Did it upload?** (Mark uploaded) and **Uploaded**. The page can't see DraftKings or FanDuel, so you confirm the upload. "Uploaded" is the same mark as the First Lock dot, which is what the lock alerts go by. When the lineups change after that (never for a new file name alone), the slate asks for **Upload again** until its first lock.
- Reminders for building in Sim Savant (none now; the Balanced diversity one for NBA showdowns was removed Dec 31, 2026). When there is one, it shows as a filled purple tag on the slate, in the graph and the to-do list. It pulses while the slate is in the next lock and still needs its pool (steady with reduced motion), then stays. The first-lock alert starts with the slates that still need such a pool. They are one list by sport and slate type, `BUILD_TIPS` in `js/slate-status.js`; each has a switch in Settings, shared between devices through `settings/build-tips.json`.
- Within one lock time, late swaps always go below every first lock: in the graph (slates that only have a swap left then), the to-do list and the List view. In an alert they go below the first locks of their site.
- Every slate shows how many entries its upload file holds (`entriesOf()`; before there's a file, the ones in its entries file). A file that fills fewer than the slate has says so in amber: "58 of 60 entries", or 58/60 where a graph row is short of room (×150 there = 150 entries). The count comes from the Picker (`e` in `PickerEngine.info()`), and other devices read it from `settings/pool-files.json`.
- **Download all N (M entries)** saves every file that's ready and not uploaded yet, or changed since, one CSV per slate (`freshUps()`). Locked slates are left out.
- "File ready" comes from the Picker: it notes each upload file it hands over (contest IDs, time, device) in localStorage `poolFiles` and, with History sync, in `settings/pool-files.json`.
- The top line counts today's slates and always covers all of them. Sport, type and site filters narrow the graph, the list and the to-do list, never the alerts.
- Today's graph starts a little before now and moves on with the clock, so the now line and the gap to the next lock always show. Long stretches without a lock are drawn shorter, hatched and labeled ("4h cut").
- The to-do list has one group per lock time, the next one first. A group stays in place, open, when all its slates are uploaded; it moves to the bottom once its lock has passed. Click a slate there or in the graph for its lock marks, notes, entries file and Remove (with Undo).
- Colors are by status: grey needs a pool, blue has a file, green is done, amber is a swap you flagged. Upload buttons are filled in their site's color (DraftKings green, FanDuel blue). In the graph only slate names, ready uploads and the next lock are bright; SD means Showdown or FanDuel Single game. A failed sync or alert shows as a red bar; the rest of the sync text is under the gear.
- `node tests/slate-status-tests.js` runs the checks.

## Soccer (`js/soccer.js`)

- Every competition (EPL, UCL, SER-A, MLS ...) is one sport, `SOC`, on every page. DraftKings' "TOT vs BHA" is read as `BHA@TOT`, like FanDuel and the other sports write it.
- FanDuel start times and live scores come from ESPN's `soccer/all` scoreboard; a game needs both teams to match, or the page asks for the time.
- The to-do list says when starting lineups usually come out (75 minutes before kickoff in the Premier League, about an hour elsewhere).
- The Savant Score Picker uses its "Other sports" rules until there are soccer results. FanDuel classic has a 100-point budget.
- `node tests/soccer-tests.js` runs the checks.

## Play table (button at the top of Slate Locks)

What to play and skip per sport and slate type, from the latest backtests. It opens in a pop-up, full screen on a phone.

- The rows are in `play-table.json`, read fresh on every visit: after a backtest, edit only that file (`updated`, `change`, `rows`; keep the row ids; each row has one `sizes` line per contest size with its `entries`).
- Dollar amounts per slate are private and never go in this repo. Type them into the table, or open the page with `#spend=<row id>:<dollars>,...`, which also opens the pop-up. They stay in the browser and sync through the private History repo (`settings/play-spend.json`).
- `js/play-table.js`; `node tests/play-table-tests.js` runs the checks.

## Dupe Checker (`analytics.html`)

Post-contest duplication and strategy analytics (the former DFS Dupe Checker), linked from the Slate Locks header.

- `js/dupe-core.js`: calculations (no DOM). Definitions and conventions are documented at the top of the file.
- `js/dupe-db.js`: IndexedDB history (`dfsContestAnalytics`), schema migrations, gzip JSON backup/restore, import of old Dupe Checker backups.
- `js/analytics-ui.js`: the page.
- `js/dupe-sync.js`: optional History sync between devices through a private GitHub repo of yours (fine-grained token, Contents read/write, stored only in the browser). Index at `history/index.json.gz`, raw files at `history/src/<hash>.bin`; deletions sync too.
- `node tests/run-tests.js [fixture-dir]`: spec acceptance checks; with a fixture folder it also checks the real contest files (kept out of this public repo).

Everything runs in the browser; uploaded files and history stay on the device unless you export a backup or turn on sync (which writes only to your own private repo).

## Projected dupes (Savant Score Picker)

`ss-score.html` shows the average projected dupes of your picks (other entries expected to hold exactly the same lineup), plus averages per contest and a Dupes column in the picks table. `SsScoreCore.dupeRate` works out each player's ownership from the pool's summed Own column and combines it with the lineup's Savant Score rank; the coefficients (`DUPE_FIT`) were fitted on saved pools and contest standings, because ownership alone came out several times too low for top-ranked lineups. Contest size is estimated from the prize pool in the contest name; without an entries file the number is per 10,000 entries. There is no estimate for classic sports other than NBA, NFL and NHL.

## Balanced vs Maximum diversity (Backtest tab, `js/diversity.js`)

`backtest.html#balanced` lists the NBA showdowns from before Dec 29, 2026 (built with Maximum diversity) and takes each one's pool built again with Balanced. It is saved as the ledger file `sv_bal`, next to the slate's own pool (`sv_pool`), which never changes. Compare plays both pools through the Picker's current rules on the same contests.

- A slate counts only when both pools come from the same projections: lineups found in both files must have the same Proj. Others are listed apart.
- The list starts with slates whose first pool was also exported after the games, one site per game.
- No verdict before 30 slates; after that a pool has to win in both modes, without its best day, on more slates than it loses, and in 80% of redraws of the days.
- `node tests/diversity-tests.js` runs the checks.

## Lineup Picker (`picker.html`)

Picks your lineups from a Sim Savant lineup pool with the rules the backtests settled on, and writes a DraftKings upload file.

- Works for DraftKings and FanDuel (FanDuel entries upload template; MVP shares IDs with FLEX). Drop in the Sim Savant pool CSV (needs the "Top 1%" column). The entries file you already added on Slate Locks is reused automatically (the newest saved file whose player list covers the pool; saved in this browser for 4 days, up to 12 files). With Dupe Checker History sync on, Slate Locks also puts each entries file in the sync repo (`entries/index.json.gz`, `entries/<sha256>.csv.gz`, 7 days, newest 40; `js/entry-sync.js`), and the Picker looks there when nothing on this device matches, so a file added on your phone is found on your computer (or between the iPhone home-screen app and Safari, which keep separate storage). You can still choose an entries file by hand.
- Sports: NFL, NBA and NHL on DraftKings and FanDuel, showdown / single game (CPT or MVP first) or classic (no captain cap). The sport comes from the Sim Savant file name (`nba-dk-...`), else the entries file's contest names, else the roster slots. NBA has its own defaults and its own saved rules: captain cap 75%, no Uniqueness floor and no field rule (best over 21 NBA contests). NFL has its own saved rules too, with Max multiple of field 2 (every top setting in the 11-slate NFL ledger backtest used 2x); NHL uses the defaults below (no backtest yet). Projections: FLEX/CPT Own, UTIL/MVP Own (FanDuel STAR and PRO Own count toward the total), or a single Own column on classic.
- Rules (editable, saved in the browser): sort by Top 1% (ties: Top 0.1%, then file order), captain cap 35%, player cap 90%, every pair of lineups at least 2 players different (a captain/flex swap of the same players counts as 0), Uniqueness floor 20 by default (set 0 to turn it off). Caps round half to even. Optional Min salary keeps only lineups at or above that total salary (blank = off). Sort by can switch to Top 0.1% first or Sim Savant ROI.
- Exposure: a Captain table (CPT %) and a Flex table (FLEX % with total in brackets); add the Sim Savant projections file to see projected field ownership beside them.
- Per-player caps: type a Max % next to any player in the Captain or Flex table (saved per slate on this device). Field rules (need the projections file): "Max pts over field" (field + N, off by default) and "Max multiple of field" (field x M, default 2 for NFL, 3 for NHL; clear it to turn off); with both, the lower wins; never below the "Field rule floor" (default 5%). Applied at CPT and in total. Caps round down.
- Ownership caps (off by default, mainly for classic): "Max sum own (pool %)" keeps only that share of the pool with the lowest summed ownership (Sim Savant's Own column, else the projections file); "Max product own (pool %)" does the same with the players' ownerships multiplied together (needs the projections file; showdown uses CPT own for the captain; a player missing or at 0% counts as 0.1%). Percentiles of the pool rather than raw numbers, so one value means the same on a 2-game and a 10-game slate. Applied with the Uniqueness floor and min salary, before the quality floor.
- Lineup count defaults to the number of entries. Contests where you have fewer entries get the top lineups first.
- Players are matched by name from the entries file's player list; without it, by the showdown captain ID offset.
- Single entry only (checkbox, remembered on this device): the Picker fills only entries in contests with "Single Entry" in the name (DraftKings and FanDuel), and the upload file copies every other entry exactly as it is in the entries file (for example Sim Savant Top 1% Coverage lineups already in the GPPs). Other entries that are blank are left out, so they keep whatever they have on the site. Lineups defaults to the number of single-entry entries. It has its own saved rules per sport (`pickerRules:SE:<sport>`): the sport defaults, except NFL uses Uniqueness floor 60 (ledger backtest: best holdout setting for single entry).
- "Rules for every sport" (folded section under Files) lists the rules this device uses for NFL, NBA and NHL, regular and single entry, with values that differ from the default in bold and where they came from (defaults, your changes, or the Backtest tab).
- `js/picker-core.js`: calculations (no DOM). picker.html loads it with `?v=N`; bump N whenever the script changes so phones don't run a cached copy. `node tests/picker-tests.js [pool.csv entries.csv expected.txt]` runs the checks.

## Savant Score Picker (`ss-score.html`, what the Picker tab opens; the Top 1% Picker and contest ledger are linked at its top)

- Drop a Sim Savant lineup pool export that has the "Savant Score" column (found by name; the page says so when it's missing), plus optionally the DK / FD entries file (the one added on Slate Locks is found by itself).
- Walks the pool in Savant Score order (highest first; switchable) and skips a lineup when a player would go over his share of the pool's lineups plus a tolerance (default 5 points), never below a min cap (default 5% of picks; every player may appear once). Showdown captains have their own limit from their captain share of the pool. Picks differ by at least 1 player (no exact copies or captain swaps; 2 or 3 selectable).
- NBA showdown small contests ask for 2 players different; when lineups run out, 1 player different is allowed before any cap loosens (`sUniqDrop`, since Dec 25).
- Only the pool's top 25% by Savant Score is used until the last loosening step, so the caps loosen before weak lineups get in. When that runs out, the tolerance loosens (+5, +10, +20, +40 points, then no limit), keeping earlier picks.
- Sim Savant's export (Dec 13) has no Savant Score column; the file comes sorted by it, best first, so without the column the page ranks by file order.
- Several pools can be chosen at once: each is a slate with its own chip, matched to its entries file, and stays in this browser for 12 hours (IndexedDB `dfsSavantPage`). "Add pool" on Slate Locks opens the page on that slate (`?for=<slate key>`). The download button is in the sticky header (on a phone the tabs scroll away and the button stays); after a download it offers the site's upload page and the next slate. "Downloaded" only shows while the picks still match the file you downloaded.
- Exposure table: pool vs picks per player (and captain), sortable. Download: DK / FD upload file, only with the slate's entries file. Without one the main button asks for it, and "Picks list only" saves a list named "NOT FOR UPLOAD ..." (DK and FD reject it: no entry IDs or contests). Not part of the contest ledger.
- Upload files for every slate at once (`js/pool-folder.js`, `node tests/pool-folder-tests.js`):
  - Computers (Chrome / Edge): choose the folder you export Sim Savant pools to (not Downloads itself). While the page is open, each slate's upload file is kept in `Ready to upload/<date>/` there, with entries files taken from Slate Locks. It's remade when a newer pool, a newer entries file or your settings change it, and left alone from the slate's first lock on. Upload files saved into the pool folder itself are skipped (`isOurs()`), and so are late swap files named `...-entries-swapped.csv` (`isSwap()`, never used as a slate's entries file). A DK / FD entries file in the folder is mentioned on Slate Locks only when its slate isn't there yet and hasn't locked: one gray line with "Add entries file" (`foundNew()`). Names start with the site: `DK NBA BOS-NYK upload.csv`, `FD CFB Tue Main 3 games 200 PM upload.csv`.
  - Slate Locks does all of this too: it runs this page hidden (`ss-score.html?engine=1`, `window.PickerEngine`), so the files come from the same code. It uses the folder already chosen here. With both pages open only one writes files (Web Lock `dfsPoolFolder`), and slates stay the same in both (BroadcastChannel `dfsSavantPage`).
  - Phone: "Upload pool files" on Slate Locks takes every pool at once, then each slate's "Upload to DK / FD" saves its file (share sheet). A pool that matches no slate says so.
  - A file you download here from your own pool, or with this slate's own settings, isn't replaced by an automatic one. When a newer pool or setting would change it, both pages say so and "Use the new one" switches (`held()`).
  - Phones and other browsers, on this page: choose every pool at once, then "Get all files" (iPhone: the share sheet, Save to Files).
  - With History sync on, `settings/pool-files.json` records which pool and lineups each device has per slate (`js/pool-folder.js`: `newerElsewhere()`, `current()`). A pool counts from the first time any device had it, so an old one added again by mistake doesn't win. A device with an older pool, or with an automatic file for a slate you made by hand elsewhere, says so, stops offering its file and takes back the folder file it wrote. "Use this device's anyway" overrides.
  - A pool added on a phone is recorded as soon as its file is made. Slate Locks reads the records and marks every minute while open, when you come back to it, and right before each download; if that check fails, the first tap says so and a second one downloads anyway. Records made offline are sent later, and two devices writing at once both keep theirs (`SettingsSync.update()`).
  - Can't be closed: a computer that is asleep or offline keeps its old file in `Ready to upload` until it's back (up to a minute), files already in Downloads stay there, and an old pool no device has seen before looks new when a phone stamps it with the current time.
  - Nothing here reads from or signs in to Sim Savant, DraftKings or FanDuel: exporting and uploading stay by hand.
- `js/ss-score-core.js` (no DOM); `node tests/ss-score-tests.js` runs the checks.

## Rooting (`rooting.html`)

Who to root for and against, from the final upload files the pickers hand you.

- Every upload downloaded from a picker is saved as one record per slate (`Rooting.save`), in IndexedDB `dfsRooting` and, with History sync on, in the private repo (`settings/rooting.json`). A newer file for the same slate replaces its entries one by one (matched on entry ID). Slates drop out 36 hours after their last game. Files can also be added by hand on the page.
- Slates with no saved download (other browser) are rebuilt once they start, from the Savant pool and entries file in the contest ledger with the Savant Score Picker's rules (`Rooting.rebuild`); a real download always replaces a rebuilt one.
- Money = entry fees riding on a player, across all slates and both sites. Field = projected ownership worked out from the pool's Own column (`SsScoreCore.poolOwn`); "above the field" = his money minus what the field's share would be. Root against = you're at least 8 points under the field.
- One player on DraftKings and FanDuel: same team, names compared without accents, dots and Jr / III; team defenses by team; then last name plus first letter (Alex / Alexandre Sarr), or a last name only he has on that team with a shared position. Two players on one site are never joined. See `people()` in `js/rooting.js`.
- Scores and game status come from ESPN's scoreboard every minute; finished games fold away and leave the lists.
- `node tests/rooting-tests.js [DK entries.csv FD entries.csv [sport]]` runs the checks; with two real files of the same games it lists the names it joined.

## Trust checks (Backtest tab, Savant Score backtest)

At the top of every run and in both copies. They don't change the verdicts or the Picker.

- New slates only: each sport's current rule on slates played since it was chosen, next to the rule it replaced and your entries. The start dates are in `RULE_LOG` (js/ss-backtest-core.js). When a Picker rule changes, update that entry (from, pr, prev, id); a test fails until you do.
- Watchlist: the close challengers (`WATCH`), in dollars against the current rules, on all slates and on the slates since each one joined the list.
- Luck check: the run's days are redrawn 10,000 times, whole days together, to count how often a rule still beats the current rules. Under 8 days it says "too few days". A rule noticed because it led on the same slates reads too high there.

## How deep to dig, and what to loosen (Backtest tab, Savant Score backtest)

- Every run also tests the current rules with only the digging and loosening steps changed (`SsBacktestCore.digSteps`): depth 5 / 10 / 25 / 50 / 100% of the pool, loosening before or after digging, smaller steps, letting go of "players different" first, the whole pool at +40 before the caps go, and never loosening. The table also shows how many picks were made after something loosened.
- "Better / worse" counts only slates where the plan changed the result. These plans stay out of the verdicts and holdouts of the other sections.
- "Lineups by pool rank" enters every pool lineup on its own in every paid contest and groups them by Savant rank.

## Entries per tournament (Backtest tab, Savant Score backtest)

Each run also plays the current rules at several entry counts in every multi-entry contest with a fee: 1, 3, 5, 10, 20 where the limit is 2-20, and 10, 20, 50, 100, 150 where it is 21-150.

- Grouped by sport, field size (under 5,000 / 5,000+) and entry limit. The 5,000+ groups are also split into 5-10k, 10-20k, 20-50k, 50-100k and 100k+ (`BANDS`), as is "By contest size"; that is a report only, the Picker still splits at 5,000. A count above a contest's own limit stops at the limit, so all counts cover the same contests.
- Your lineups share the prizes, here and in the rest of the Savant Score backtest (`jointScore`, since Dec 22, 2026; earlier runs don't compare). The older Top 1% backtest still scores each lineup on its own.
- In both copies; "Copy entry counts only" copies just this section.

## Contest ledger (`js/ledger.js`, shown on the Picker)

A record of every slate you load into the Picker, for backtesting.

- Saved when a Sim Savant pool is loaded with the projections or the entries file: date and slate (from the entries file's Game Info, e.g. MIN@SAC; FanDuel files from the player list's Game column, e.g. LV@CLE, with the start time when Slate Locks has it), site, sport, each contest with your entry IDs, the Picker rules, and the files (pool, projections, entries, and the upload CSV when you download it). A newer file of the same kind for the same slate replaces the older one.
- A slate saved before its entries file was known gets its contests filled in later from the entries files on this device or in the sync repo. If none matches, it is still prompted: add each contest's standings and your entries are found by your DK name (first tracked player on Dupe Checker), then press Done.
- A slate that was never loaded on the Picker can be started from its DK/FD entries file ("Start a slate from an entries file": date, matchup, sport, contests and entry IDs come from the file; it then asks for standings, pool, projections and sets like any slate), or logged with "…or from standings" (date, sport, slate, then its standings files). Under "Show all slates", any slate can get its pool, projections or entries file added later; an entries file fills in contest names, fees and entry IDs.
- Sim Savant sets: each DraftKings slate also asks for seven Sim Savant lineup sets (Top 1% Coverage with no and with recommended dupe mitigation; Top 1% Diversified at Lowest, Low, Medium, High and Highest penalty). They're DraftKings upload files; add them per set, or several at once / by dropping them on the Picker (slate found by your entry IDs; Sim Savant's file names are arbitrary, so you pick which set each file is from a dropdown). A newer file replaces the older one. "Skip sets" stops asking for that slate. The Backtest tab scores each saved set as an "SS" column beside your entries and the Picker runs.
- From the day after the slate's last game (a Monday + Thursday slate waits until Friday), the Picker tab pulses on every page until each DraftKings contest has its finished standings (contest-standings-<id>.zip or .csv) added or skipped. Add them per contest, or drop them anywhere on the Picker: they're matched by the contest ID in the file name, then by your entry IDs. A file that holds none of your entries for that contest is refused. Asks for three weeks, then stops. Buttons above the list filter it (and "Show all slates") by sport, site and showdown/classic; the choice is remembered on this device.
- Contests tab results use real prizes. FanDuel files carry them; DraftKings standings don't and DraftKings refuses its prize tables to web pages, so `.github/workflows/dk-prizes.yml` in the History repo (copy of `scripts/dk-prizes.yml`) runs `scripts/dk_prizes.py`, which saves the table of every finished DraftKings contest you entered to `prizes/dk-<month>.json`. It runs every morning and whenever the page finds a contest without a table (it writes `settings/dk-prizes.json`). Tied places share their prizes. A contest shows "est." until its table is there.
- Getting results in faster: "Get next" stays in one spot and opens the next waiting contest (DK standings download, FanDuel scoring page), your own contests first; one opened in the last 12 hours isn't offered again until "Start over". "Add all files" takes any number of results files and matches each one. On a computer (Chrome / Edge), `js/results-folder.js` can watch one folder you choose while the page is open and adds new results files by itself, read only (contests that already have results are left alone; Chrome doesn't allow Downloads itself, so use a folder inside it). Each download is still your own tap.
- Storage: index in localStorage `ledger`; files wait in IndexedDB `dfsLedger`. With Dupe Checker History sync on, it syncs through the same private repo (`ledger/index.json.gz`, `ledger/files/<sha256>.gz`) and local copies are dropped once uploaded. Every file can be downloaded again from "Show all slates".

## Backtest (`backtest.html`)

Reruns the Lineup Picker on every slate in the contest ledger that has its pool and finished DraftKings standings, and compares it with what you actually played.

- Rules per sport (Picker defaults to start; NBA has its own). Each run adds a column, so you can change a rule and compare. Lineups per contest: your entries (one Picker run per slate, handed out like the upload file: contests with fewer entries get the top lineups first) or the contest max ("(k/M)" in the standings).
- Your lineups: your entry IDs in the standings. Picker lineups: points from the standings' player results (CPT 1.5x when nobody captained that player; undrafted players score 0 and are listed), each taking the place of one of your entries in the field.
- Estimated payouts from the Dupe Checker model (13% rake, 20% paid), the same for both. Results by sport and by site + format (showdown / classic), plus per contest, with a CSV download.
- Find best settings: per sport, tries every mix of the values under "Values to try" (editable, saved on this device as `findGrid`; default captain cap 25-100%, player cap 20/30/40/70/90/100%, uniques 1-3, Uniqueness floor 0/20/40, field multiple off/2x/3x/4x, field floor 5%, sum and product ownership caps off/75/50 (classic only; showdown searches leave them off), sort by Top 1%: 2,160 settings for showdown, 1,944 for classic; Top 0.1% and ROI sorting can be added), up to 20,000 settings, with a count and time estimate. Min salary floors (default $45K-$49.5K) are tried on the defaults and the 10 best settings. Results lead with a call per sport (switch or keep the defaults, with a confidence level), then the top settings ranked by ROI without each setting's best contest (or slates beating the defaults, or plain ROI), with slates beaten, top 1% finishes, a flag when one contest is half or more of the payout, and how often the holdout check picked each setting. The holdout check hides one slate at a time, picks the winner from the rest, and scores it on the hidden slate; "Which ranking holds up" runs it for each ranking. Below the call, "All three rankings" shows the top 10 by each ranking side by side, each with its own holdout and call, and lists the settings (★) in the top 10 of all three. Contest size, min salary and Sim Savant sets are folded sections. Classic searches can also be narrowed to slates of 2, 3-4, 5-7 or 8+ games ("Games"; the count comes from the entries file's Game Info), with a "By number of games" overview and a section per group in the exports. "Use" saves a setting as that sport's Picker rules on this device (`pickerRules:<sport>`, marked as from the Backtest). Exports cover every contest size and all three rankings whatever the dropdowns show: "Copy results" is a plain-text summary to paste into a chat (calls, holdouts and picks, top settings, Sim Savant sets with a head to head, min salary, per slate and per contest lines); "Per-contest CSV" has one row per contest with defaults, you, each ranking's top setting and all 7 sets; "Full data (JSON)" has every distinct setting per slate, per-contest results for the leaders, and holdouts per contest size.
- Sim Savant sets in the search: the sets saved on each slate are candidates too. "Sim Savant sets vs the rules" ranks them with every rule setting on the contests that have all saved sets (with its own leave-one-slate-out over rules and sets), and shows each set on its own contests against the best rules, the defaults and you.
- Contest size: the search results (rules and sets) can be limited to single entry (max 1 entry per user), small multi-entry (under 5,000 entries) or large GPP (5,000+), and a "By contest size" table shows each group's best rules, the defaults, you and its own leave-one-slate-out result.
- With sync on, files come from the sync repo. `js/backtest-core.js` (no DOM); `node tests/backtest-tests.js` runs the checks.

## Contests (`contests.html`)

Every contest in the contest ledger as a month calendar and a list.

- Calendar: per day, entry fees and the real bankroll change from the Bankroll tab (default, also the big number per day in the list; pulled from `settings/bankroll.json`), or the contest result (winnings minus fees from the saved standings) with the toggle. Tap a day to list just that day.
- List: by day, one row per slate (site, sport, showdown/classic), filters for site, sport, slate type and text, plus an option to show the extra DK contests you didn't enter. Tap a slate for its contests: fee, entries, field, best rank, top 1% (top 0.1%), cashed, result, with a link to the contest on DK/FD.
- Results: your entry IDs looked up in the finished standings. FanDuel files carry real winnings; DraftKings winnings are estimates from the Dupe Checker payout model, marked "est.". Each contest is read once and kept in localStorage `contestSums`.
- `js/contests-core.js`: calculations (no DOM). `node tests/contests-tests.js` runs the checks.

## Scout (`scout.html`)

Look up another player in any contest with saved standings (the "Scout" tag next to each contest on Contests, or `scout.html?k=<slate key>&c=<contest id>&u=<username>`).

- Their entries, best finish, top 1%, cashed, estimated net, captain and player exposure next to the field, how often their lineups were duplicated, and every lineup with its rank in your Sim Savant pool.
- Sim Savant check: your pool for that slate is ranked by Top 1%. Sim Savant sets take lineups from the top of the pool, the field's lineups sit much deeper, so the check is the share of the player's lineups in the pool's top 3% (300 of 10,000) against the field's share. "Looks like Sim Savant" at half or more and 3x the field. "Closest to" compares the rank spread with the Sim Savant sets saved on the slate. It can't prove the tool: anything picking by sim Top 1% looks the same.
- "Likely Sim Savant players" lists everyone with enough entries, sorted by how sure the match is. "Find in all my contests" runs the same check on every saved contest.
- `js/scout-core.js`: calculations (no DOM). `node tests/scout-tests.js` runs the checks.

## Lock alerts since Dec 16, 2026

ntfy.sh no longer accepts messages published from web pages on other sites ([announcement](https://blog.ntfy.sh/2026/12/16/abuse-cross-site-publishing/)).
The page now writes the alerts it wants to your private History repo (`settings/lock-alerts.json`, using the History token from Dupe Checker > History),
and a GitHub Actions workflow there (`.github/workflows/ntfy-relay.yml`, copy in `scripts/ntfy-relay.yml`) runs `scripts/ntfy_relay.py` to publish them to ntfy.sh.
A second alert goes out 10 minutes before a first lock (Settings, 0 = off) when a slate there isn't marked uploaded, its lineups changed since, or its file left entries without a lineup. Marking a slate cancels or updates it, usually within half a minute.
The relay reports what it did in `relay/ntfy-sent.json`, which the page shows under the header. Bankroll sync uses the History repo too (`settings/bankroll.json`).
