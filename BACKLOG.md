# Backlog

Pseudo-tickets for the squash arcade game. IDs are stable; status is tracked inline.
Status: `todo` · `doing` · `done` · `later`

**MVP status (2026-12-19):** all MVP tickets are built and tested. What's left needs a human at the keyboard: CTL-005 (ghosting check), LVL-002 (difficulty tuning) and the CTL-004 playtest risk.

Platform target: browser build hosted on **Cloudflare Pages**. Online multiplayer comes later via **Cloudflare Workers + Durable Objects**. Until then, the MVP code follows the rules in MP-001 so that adding networking later doesn't need a rewrite.

---

## Epic: Foundation

### SQ-001 — Project scaffold `done`
Vite + TypeScript (strict) + Vitest. Scripts: `dev`, `build`, `test`, `typecheck`.
**Done when:** `npm run dev` serves a blank canvas, and `npm test` and `npm run build` pass.

### SQ-002 — Fixed-timestep game loop `done`
120 Hz simulation step with an accumulator; rendering gets an interpolation `alpha`; frame time is capped at 250 ms.
**Done when:** the game feels the same at 60 Hz and 144 Hz, and switching tabs doesn't cause a "spiral of death".

### SQ-003 — Keyboard input layer `done`
Per-step `isDown` / `wasPressed`; key repeat ignored; keys released when the window loses focus; page scrolling blocked for arrow keys and Space.
**Done when:** two players can hold keys at the same time with no dropped presses.

### SQ-004 — Canvas sizing & letterboxing `done`
Logical 1280×720 view, scaled to the window, DPR-aware, with letterbox bars.
**Done when:** the view is crisp on HiDPI screens and has no distortion at any window size.

### SQ-005 — Scene manager `done`
Scenes: Title → Setup → Match → Game Over, with pause inside Match.

---

## Epic: Graphics engine (behind-the-back 3/4 view)

### GFX-001 — Perspective camera `done`
Pinhole camera behind and above the back wall. `project(x,y,z) → {sx, sy, scale, depth}`, with auto-fit so the court fills the view.
**Done when:** a unit test confirms nearer points get a larger scale.

### GFX-002 — Court renderer `done`
Floor with wood planks, side walls with the sloping out line, front wall (tin, service line, out line), floor lines (short line, half line, service boxes), faint lines for the glass back wall, and a highlighted T with a "ready zone" ring.

### GFX-003 — Entity renderer `done`
Depth-sorted players and ball. The ball's floor shadow is the main height cue. The ball is drawn slightly larger than life for readability, with a motion trail. A faint ball "ghost" outline is drawn on top so the ball never disappears behind a player.

### GFX-004 — Vector player characters `done`
Body, head, legs animated by running, and a racket that swings on the forehand or backhand side. Each player has a distinct colour and a name tag. No art assets yet (SPR-001 swaps in sprites later).

### GFX-005 — HUD `done`
Scores, server marker, ball-type badge, T-control meters, rally result banner, pause overlay.

---

## Epic: Physics & shots

### PHY-001 — Ball physics `done`
3D position and velocity, gravity scaled by ball speed, wall/floor restitution, floor friction, rolling detection. Emits events: `front`, `back`, `left`, `right`, `floor`, `tin` (each with an `out` flag).
**Done when:** unit tests check restitution per ball type and the out-line checks.

### PHY-002 — Shot solver `done`
Analytic launch-velocity solve. Rally shots are defined by (landing x, landing depth, front-wall height); boasts use the mirror method off the side wall. Speed cap.
**Done when:** with zero aim error, every shot from a grid of court positions hits the front wall between the tin and the out line and lands in court.

### PHY-003 — Aim error & timing quality `done`
Gaussian error on the target, scaled by timing quality (sweet spot vs. edge of reach), the shot's base error and the CPU's skill.

---

## Epic: Controls

### CTL-001 — Bindings & intents `done`
`PlayerIntent {mx, mz, hard, soft}`; humans and the CPU produce the same intent. Default keys: P1 `WASD` + `F`/`G`, P2 arrows + `K`/`L`. Bindings live in one file.

### CTL-002 — Movement model `done`
Acceleration and deceleration (no instant top speed), slower movement while swinging, court bounds, players pushed apart when they overlap.

### CTL-003 — Swing model `done`
Buffered press (0.35 s), auto-swing when the ball reaches the sweet spot, whiff if it never arrives, forehand/backhand picked automatically.

### CTL-004 — Shot selection by direction `done`
| Button | Neutral | Toward far side | Held back | Back + far side |
|---|---|---|---|---|
| Hard | Drive | Cross-court drive | Boast | Boast |
| Soft | Drop | Cross-court drop | Lob | Cross-court lob |

**Playtest risk:** holding "back" while running to a deep ball may trigger accidental boasts. Re-evaluate after the first playtest (options: read direction at press time, or use a dedicated modifier key).

### CTL-005 — Ghosting check `todo`
Test the default bindings on a typical laptop keyboard with both players holding diagonals and pressing shots at once. Adjust the defaults if any combination drops keys.

---

## Epic: Rules & scoring

### RUL-001 — Rally referee `done`
State machine: `idle → toFront → live → over`. Calls: TIN, DOWN (floor before the front wall), OUT, NOT UP (second bounce), FAULT (serve below the service line).
**Done when:** a unit test covers each call.

### RUL-002 — Match scoring `done`
Point-a-rally to 11, win by 2. Serve stays with the rally winner, and the server alternates boxes. Best of 1 game (configurable).

### RUL-003 — Simplified serve `done`
Server locked in the box; a button press plays an automatic lob serve to the opposite back quarter; only the service-line check applies.

---

## Epic: Back to the T

### T-001 — Ready stance boost `done`
A player within 0.8 m of the T when the opponent strikes gets faster acceleration and extra reach for the next shot. A ring glows under them.

### T-002 — Recovery cue `done`
After a player strikes, the T pulses in their colour, a floor arrow points from them to the T, and a "BACK TO THE T!" prompt shows until they arrive.

### T-003 — T-control stat `done`
Share of the opponent's strikes where the player was on the T. Shown in the HUD and on the game-over screen.

---

## Epic: Levels (ball types)

### LVL-001 — Ball type data `done`
Blue → Red → Single Yellow → Double Yellow. Each sets floor restitution, speed multiplier, dot colour and count, and the CPU skill profile.

### LVL-002 — Per-level tuning pass `in progress`
First data point from headless CPU-vs-CPU matches: rallies average 9.8 shots (blue) down to 5.1 (double yellow). Almost every rally ends NOT UP and unforced tins are rare, so CPU aim error probably needs raising on the lower levels.
**Done when:** the blue ball is clearly forgiving, the double yellow clearly "dead", and a blue match against the CPU is winnable for a new player.

**Playtest (2026-12-19):** a good squash player lost 11-2 to the blue CPU. A human-like bot (`tests/difficulty.test.ts`) found the cause: positioning. A bot that perfectly judges where to stand beat blue 6–0. One that misjudges by about 0.7 m, roughly a human reading depth from this camera, lost 6–0, around 11-3, almost all by NOT UP. Changes:
- **Assist per level** (`BallType.assist`: blue 1, red 0.8, yellow 0.6, double 0.4). It adds up to +0.45 m reach and +0.3 m of sweet spot, and once a shot is committed it slides you toward the ball (up to 2.6 m/s).
- **Stretch hits:** a ball inside reach that's about to go past is hit (quality 0.5) instead of missed.
- **Running keys aren't shot modifiers:** holding a direction you're running in at more than 1.8 m/s doesn't turn the shot into a boast or cross-court. In bot play, accidental boasts dropped from about 30 to 3 a match.
- **The CPU misjudges position too** (`CpuSkill.posError`), most on blue. Yellow and double yellow CPUs react a little slower.
- **Landing marker for every shot** on blue and red, not just lobs.
- Result for the bot that misjudges by 0.7 m: wins on blue (about 11-8), loses red narrowly, and loses yellow and double. A sharper bot (0.4 m) wins red, is about even on yellow, and loses on double. The test keeps "blue winnable, double hard" true.
- **Still needs a human:** play it and see whether blue now feels right.

---

## Epic: CPU opponent

**Playtest (2026-12-20):** after the changes, the same player won 11-0 on blue. Blue is now forgiving; red to double yellow still need a human playtest to check the curve.

### CPU-001 — Intercept prediction `done`
Forward-simulate a copy of the ball to find the earliest reachable hittable point, then move to a stance beside it.

### CPU-002 — Shot choice `done`
Weighted by court zone and the opponent's position (drop when the opponent is deep, length when the opponent is forward, lob under pressure). A `shotSense` skill sets how smart the choices are.

### CPU-003 — Recovery & reaction `done`
Returns to the T after every shot. Reaction delay, speed, timing jitter and aim error all come from the ball type.

---

## Epic: Game feel

### FX-001 — Hitstop & screen shake `done`
About 40 ms hitstop on hard hits; a small shake on the tin.

### FX-002 — Impact marks & floating text `done`
Fading marks where the ball hits walls and floor; floating shot labels ("DRIVE", "BOAST") and call text.

---

## Epic: Telegraphing & player art

### ART-001 — Commit shot at press + visible backswing `done`
The press locks in button and direction. Preparation (the backswing) shows until contact, up to 0.4 s, then the swing, or a whiff if the ball never arrives. This also removes the accidental-boast problem when running back (CTL-004): the direction only matters at the moment of the press.

### ART-002 — Procedural 3D placeholder rig `done`
`src/render/rig.ts`: keyframed poses (prep / contact / follow) per shot family, forehand and backhand, with two-bone IK for arms and legs. Drawn in 3D through the game camera, with a racket face that shows open or closed.

### ART-003 — Pose Lab `done`
Title → `L`. Loops every shot at near and far court, with freeze-frames (1/2/3), slow-mo and a run cycle. Used for tuning and as the reference for the art.

### ART-004 — CPU reads the telegraph `done`
`CpuSkill.read` (0 on blue → 0.85 on double yellow) is the chance the CPU reads your preparation, drifts toward where the shot is going and reacts faster.

### ART-005 — Pose tuning pass `in progress`
Playtest whether each preparation is readable in real matches; adjust `SHOT_POSES`. Consider lengthening the telegraph (CPU `PRESS_LEAD`, human press window).
- Done (first pass from coaching material): drive prep has the racket high and cocked, contact by the lead foot, compact follow-through toward the front wall; cross-courts open the shoulders and take the ball further in front; the head stays on the front wall; players square up to the wall they're hitting at (the side wall for a boast).

### ART-010 — Grounded feet `done`
Run strides are matched to speed and step along the real direction of movement, so planted feet don't slide. The pelvis drops when needed so feet always reach the floor. Planted feet get contact shadows. When running, players turn at most about 70° from the front wall, side-on when going back.

### RUL-004 — Serve options `done`
There are three serves: lob (soft), hard (hard) and corner (back + either). Each commits a 0.25 s preparation the receiver can read, with the hard and corner serves sharing a high backswing as disguise. The corner serve uses its own solver: front wall, then the far side wall, then the floor. The referee now enforces the back-quarter rule: a serve's first bounce, unless volleyed, must be in the opposite back quarter. Serve risk is measured through the sim: lob 0%, corner about 3%, hard about 5% faults. The CPU mostly lob-serves on blue and mixes in the others as the level rises.

### RUL-007 — Throw and strike serve `done`
`src/game/serve.ts`. The first tap picks the serve and throws the ball up; the second times it, on one meter (`src/render/serveGuide.ts`) that stops where you hit and says what it did. A perfect serve puts pressure on the return (`servePressure`, a multiplier on the receiver's aim error); a mistimed one lands shorter and further from the wall, floats or drops low. Measured between even CPUs, all balls: perfect serves win about 58–63% of rallies, slightly off about 48–57%, badly late hard or corner serves about 20–30%, with rallies as long as before. (Measured before the throw was made 15% quicker and the green a third narrower, which makes bad misses cost more.) The first version (three marks, second tap picks the serve) was too hard to read, and timing hardly changed who won. The server can walk about before the throw and shuffle after it; striking with the body's centre outside the box is a FOOT FAULT. Online through the shared sim.

### CRT-GLS — Glass side walls `done`
The club watches through glass now, not plaster: `drawSideGlass` in `src/render/courtRenderer.ts` (tint, panel joints, sheen). The front wall stays solid white so the black ball reads; in front of the glass (`overGlass`) the ball gets a thicker white rim. The passer-by walks up to the glass, watches and leaves, instead of passing behind the court.

### MP-KNOCK — Knock-about while waiting online `done`
`OnlineScene` runs a `MatchScene` with a `KnockMode` (`src/scenes/knockMode.ts`) while queued, hosting or joining from the queue: a practice sim with a partner (`sim.partner`) who feeds each rally. No score, serving or calls. Tests: `tests/knock.test.ts`.

### MOB-001 — Touch controls `done`
`src/engine/touch.ts` (stick that appears under the left thumb and trails it; button cluster that creeps toward the right thumb), drawn by `src/render/touchOverlay.ts` over the side bars too. `Input` sends each touch to a tappable zone, the thumb controls, or 'Tap'. Scenes list their zones as they draw (`clearZones` / `zone`, or `button`), so menus work by mouse as well. Upright shows "turn your phone"; switching apps pauses. Small print in the HUD is still small on a phone. Tests: `tests/touch.test.ts`.

### CTL-TIM — Timing shot control `done`
`src/game/timing.ts`, option `shotControl`, on by default. Online, each client sends its choice at the start (`timed`) and snapshots carry it. A press is judged by how far it is from the ideal contact: the closest the ball comes to the player, found by running it forward, less a little for "in front". `Player.timed` turns it on; `timedHitCheck` raises the racket (`anim.auto`) and swings 80 ms after the press. Guide: `src/render/timingGuide.ts`. The CPUs choose shots as before, and can't read a timed player's backswing. In bot matches (60 ms wobble) about 85–90% of swings land in the window aimed for, and the bot wins somewhat more points than one using directions, so it may want to be harder. Tests: `tests/timing.test.ts`.

### HUD-GUI — Guides fade with the ball `done`
`BallType.guides` (3 blue to 0 double yellow) sets how much a match coaches you on the T and the serve; README has the table. Drills and the tutorial always use 3. The landing ring keeps its own level (`landingHint`) and setting. Tests: `tests/guides.test.ts`.

### RUL-006 — Lets and strokes `done`
If the player due to hit is held up for 0.25 s, the referee stops play. Held up means touching the opponent, who stands between them and the ball, while they head for it and are not getting through (moving toward the ball at under 60% of running speed). No call if they can still play it: the ball spot is within reach + 0.3 m, or they're already preparing the shot. (Tightened after players found lets called on balls they could still reach: bot matches went from about 5–17 lets per 90 rallies to about 1.) A ball forecast decides the call: unreachable anyway is **no let**; the opponent in the line from the ball to the front wall is a **stroke**; anything else is a **let** (point replayed). The CPU now clears after hitting: it steps out of the opponent's path and shot lane before going to the T. In bot matches, about 1–2 lets a match and no strokes, so the calls mostly land on humans who don't clear, which is the lesson. Rules live in `src/game/interference.ts`; tests in `tests/interference.test.ts`.

### CLB-BAR — Life at the bar `done`
`src/render/barLife.ts` runs the bar: drinkers sip until they run dry, then take turns to go up for another or have one brought over; one barman pours, hands over and delivers. Stout comes from the tap in two pours (about half, a wait while it settles from the bottom up, then the rest), wine from the bottle and coffee from its own machine. `clubhouse.ts` draws it.

### PHY-CEIL — Nothing leaves the building `done`
Shots struck hard and close to the front wall could fly 10-25 m up, or bounce out of court over the back wall. `solveShot` now limits every shot's height to 5 m (`MAX_APEX`), which also limits the bounce. A ball that still reaches the 6.5 m ceiling (`COURT.ceiling`) is out.

### PRG-001 — Club ladder `done`
A third mode on the setup screen. There are eight opponents (`src/game/ladder.ts`), two per ball level. Each takes its ball level's CPU skill with multipliers, plus a style that scales its shot and serve weights. Beating a rung unlocks the next, saved in `localStorage` with a fallback when storage is blocked. The game-over screen shows the unlock and ENTER plays the next rung. Human-like bot point share by rung: Newbie 0.69, Lobber 0.59, Boaster 0.49, Retriever 0.43, Shot-Maker 0.41, Grinder 0.38, Captain 0.29, Champion 0.20. Needs a human playtest.

The win is saved on the winning point, so closing the game during the closing replay doesn't lose it.

### KNG-001 — King of the Court `built, needs a playtest`
The way in to online play: an endless game to wait in, on three quarters of a court. Rules in `src/game/king.ts` (plain-data `KingState`, in snapshots) with a `'king'` scoring in `Match`. `MatchSim` still has two seats, but every one of the 8 places has a body, and `step` takes an intent per place, so people waiting in the back-right quarter are moved by the same code as people playing. A first bounce in that quarter is OUT. The newcomer serves; the King receives. Your own keys always beat the automatic walk on and off. Members fill in up to three on court. On the public courts' ball between CPUs: about 3.6 shots a rally, 2 s between rallies. Tests: `tests/king.test.ts`.
**Playtest:** the public courts use the blue ball. Two good players can keep a rally going for half a minute on it; is that too long for five people to wait?

### KNG-002 — King's courts online `built, needs a playtest`
`KingRoom` (`src/net/kingRoom.ts`) runs a court for up to 6 people, dropping in and out at any time; a member takes over from anyone who leaves mid-rally. Private courts for friends use a code, and have no members on them (`KingState.members`): a seat can be empty, alone you wait, and with two the loser comes straight back on. `src/net/courts.ts` (in the `GameLobby` Durable Object) sends arrivals to the busiest court with room and opens another when they're full. Each court is a Durable Object of its own, so there's no fixed limit; the allocator is the one shared part, and it is only asked once per arrival. Tests: `tests/courts.test.ts` (1,000 arrivals), `tests/kingOnline.test.ts`.

### KNG-003 — Challenges `built, needs a playtest`
`src/scenes/challenge.ts`: ask anyone on your court for a singles match; both get a fresh room code. Members accept at once, as a local match. Only people on the same court can be challenged. The prompts name the buttons of whatever you're playing with ("X" on a pad is a hard shot, not the X key).

### SRV-HAB — Habits before the serve, server and receiver `built, needs a playtest`
**Requirements**
- Server, ball in hand: look back at the receiver (toward whichever side they're on), straighten the strings, tap a shoe, loosen the shoulders. Then bounce the ball. Kept waiting, they catch it and start again.
- Receiver: bounce on the toes, twirl the racquet, hitch the shorts, wipe the brow, and rarely tie a lace.
- Everyone has two favourites for each and a usual number of bounces (1 to 3), so you come to know them.
- Never in the way: habits fill waiting that was already there. A tap, a movement key or the throw ends them at once, and serve timing is unchanged.
- The same at both ends of an online match, and safe in snapshots.

**Built:** `src/game/habits.ts` (who does what, picked with `mix()`), run by `MatchSim.settle` and `fidget`, posed in `gestures.ts`. Between CPUs about 9 serves in 10 have at least one. Tests: `tests/habits.test.ts`.
**Dropped:** wiping a hand on the side wall. The server has the ball in that hand, and the receiver isn't near a wall.
**Playtest:** charming or distracting?

### WRM-001 — Warm-up and racquet spin `built, needs a playtest`
**Requirements**
- Before 1 player, ladder and 2 player matches. Not drills, the tutorial, King or online (which has its knock-about).
- 45 s, one player each side, swapping sides halfway. A straight ball comes back to you; a cross-court goes to the other player. A rally still going at time gets 5 s to finish.
- It really warms the ball. A match without it starts cold.
- The CPU hits tidily whoever it is, and is its usual self once the match starts.
- Then the spin: player 2 spins their racquet, player 1 calls up or down (called for them after 6 s), and whoever wins it serves.
- Everyone walks to their marks: no cut. The score and stats start from nothing.
- ENTER (Back on a pad, as A is a shot) skips it at any moment, with the server picked at random. A **Warm-up** setting turns it off (player 1 then serves first, as before). A rematch goes straight in with a warm ball.

**Built:** `src/scenes/warmUpMode.ts` on `MatchSim.open`, with `Referee.due` saying whose ball it is, decided by the half it'll land in. `ModeHost.startMatch` hands over to the match. Between tidy players: 35 to 45 shots, about a third to themselves, and the ball ends 83 to 96% warm. Tests: `tests/warmUpMode.test.ts`.
**Not in snapshots:** it's local only. Taking it online would need `open` and `partner` added.
**Playtest:** is 45 s too long before every match? Should whoever wins the spin choose to serve or receive?

### MRK-001 — The marker calls the score, and a break between games `built, needs a playtest`
**Requirements: the marker**
- After the referee's call, the score with the server's first: "Hand out, three-four", "Four all", "Ten-eight, game ball" (or "match ball"). A let just repeats the score.
- "Love all" to start each game, "Best of three games" before the first, and the games score when one ends.
- All three scorings: English says "Eight all, set two"; point-a-rally says how ten all is settled; King has "New King" and "stays on, three in a row".
- Said about a second after the call, and never over the top of it. Local and online.
- A **Marker** setting: calls and score, calls only (as before), or off.

**Requirements: the break**
- Best of 3 or 5, between games only: both go to the back wall, drink and towel off, with the game scores and a countdown up. 9 s.
- ENTER ends it at any moment, except online. They walk from there to their marks: no cut.
- It's part of the sim, so both ends of an online match agree.

**Built:** `src/game/marker.ts` (words only), `SoundEngine.say`, `Between.rest` and `MatchSim.breakLeft` / `endBreak`, the `drink` and `towel` acts. Tests: `tests/marker.test.ts`.
**Changed from the plan:** they rest by the back wall, not at a door, as the King redesign dropped the door.
**Playtest:** is the browser's voice good enough, or is it worth recording a real one? A recording would need every score.

### LGT-001 — Court lights on a coin meter `built, needs a playtest`
**Requirements**
- For 1 player, ladder and 2 player matches, the warm-up included. Not drills, the tutorial, King or online.
- Two minutes left on it by the last booking; a coin buys four, and it holds eight at most.
- They fade over the last 20 s, then go out with a clunk. It's gloomy but playable: the ball keeps its outline, the club outside stays lit.
- Fades only, never flashes, so it's safe for people sensitive to flicker.
- A rally is always played out. Then its loser pays, by themselves: nobody has to press anything. `L` (or a tap on the meter) puts a coin in early.
- It stops with the match, and while paused or in a replay. Looks and sounds only: the rally is the same with it on or off.
- A **Court lights** setting: coin meter (default) or always on.

**Built:** `src/game/lightMeter.ts`, `src/scenes/courtLights.ts`, `drawGloom`; sounds `coin` and `lights_clunk` (placeholders, in `SOUND_BRIEF.md`). Tests: `tests/lights.test.ts`.
**Playtest:** fun or annoying? Is it dark enough, or too dark on a phone outdoors?

### BKG-001 — The next booking knocks on the glass `built, needs a playtest`
**Requirements**
- For 1 player, ladder and 2 player matches. Not drills, the tutorial, King or online.
- It's the two already on the bench. At 2:30 they get up and walk to the right-hand glass; from 3:00 one of them knocks, then again every 45 s at most. The other keeps looking at their watch.
- Only between points, and not over the referee's call. Never during a rally or a serve.
- They say something with each knock, more pointed each time, and give up after five. Fixed lines.
- A rematch finds them still standing there ("Another one?!"). When it's over they're pleased.
- No pressure: it never cuts a match short, and it's looks and sounds only.

**Timing:** an even game to 11 lasts 2 to 5 minutes, about 3:30, plus the warm-up, so most matches get a knock or two.
**Built:** `src/render/nextBooking.ts` (where they are), `src/scenes/nextOn.ts` (when, and what they say); sound `knock_glass` (placeholder). Tests: `tests/nextOn.test.ts`.
**Changed from the title:** they knock on the glass, as there's no door.
**Playtest:** funny, or nagging?

### HON-001 — Honours board by the bar `built, needs a playtest`
**Requirements**
- A wooden board with gold names on the wall at the end of the bar, and the same board close up (`H` on the title screen, or its button on touch).
- Five lines: club champion, longest rally, most winners in a game, matches won in a row, longest reign as King.
- Members hold them all to begin with, at figures that take some beating: 14 shots, 10 winners, 5 matches, a reign of 4. You have to do better, not equal it.
- Your name goes up the moment you do it (once a match for each line), and the results screen says so. With the month and year.
- 1 player, ladder, challenges, online singles and King count. 2 players at one keyboard, drills and the tutorial don't, nor does a computer playing for you.
- Saved in the browser only. Nothing's sent anywhere.

**The figures:** in 48 even games between computer players, the longest rally beat 14 shots in 7, and a player hit more than 10 winners about 1 time in 6.
**Built:** `src/game/honours.ts`, `src/scenes/honours.ts`, `paintHonours` in the clubhouse. Tests: `tests/honours.test.ts`.
**Later:** a board everyone online shares would need accounts or names, and someone to look after it.

### BAR-002 — A pool table in the bar `built, needs a playtest`
Asked for by Keith: less pub-table drinking, more pool.
**Requirements**
- A 6-foot pub pool table in place of the nearer drinking table. The two who sat there now play on it; the other table stays.
- Every match opens with the balls racked in a triangle, and a break.
- Real frames of reds and yellows: pick a shot, walk round the table, sometimes chalk up, get down, feather the cue, shoot, and watch. They miss a fair few. Pot one and stay on; go in-off and lose your turn; pot the black early and lose. When it's over they leave with their drinks and another couple come in (three couples, in turn). One of them puts a coin in the slide on the front of the table; the balls, which wait in the window beside it once they're potted, run out; they rack up and the other one breaks. (The coin slot was spotted missing by Keith's 7-year-old.)
- The balls are a small simulation: they roll, knock into each other, come off the cushions and drop.
- Drinks, cues and chalk are where the hands are: a fist round the cue, fingers round the glass, the chalk on the tip. A cue nobody's holding leans on the tall table.
- A drink on the go: on a tall table while they're playing, in their hand while they wait. When it's empty they go to the bar, and the game waits if it's their turn.
- They never walk through the table or each other: whoever's finished is back by the drinks before the other sets off, and they go to the bar one at a time.
- They look up when a point's won, and nobody starts a shot during it, but one under way is finished.
- Looks only: no sound, and nothing changes in the squash.

**Built:** `src/render/pool.ts` (the game), `poolTable`, `table8`, `coinSlide`, `cueInHand` and `overCue` in the clubhouse. Close-ups: `spike/pool.html`. Tests: `tests/pool.test.ts`.
**Left out:** the lamp, which would hang in front of the people behind it, and the cue rack, as there's no wall in view near the table.
**Playtest:** is it a distraction during rallies?

### BOX-001 — Box league `built, needs a playtest`
**Requirements**
- Twelve people in three boxes of four: you, the ladder's eight and three new members (Junior, Veteran, Left-Hander) with their own looks, habits and style. You start in the bottom box.
- Each round you play the other three once, in the order you like. When you play one, the other two play each other, so everyone's always played the same number.
- 3 points for a win. 1 for losing if you took a game or got 7 or more in the last. Level on points: average points difference, then whoever started the round higher.
- After your third match the box winner goes up and the bottom player goes down, in every box, and the next round starts.
- The box sets the ball: blue, red, double yellow. Everyone in it plays at that ball's level, with their own style on top.
- The members' own results are made up from how good they are: the better one usually wins.
- The table, who's left and how last round went are on the setup screen; the results screen says how the match leaves you and who's next.
- Counts for the honours board. Warm-up, lights and the marker work as in any match. Quitting a match loses nothing: it's still to play. Saved in the browser.

**Built:** `src/game/boxLeague.ts`, `boxCard` on the setup screen. Tests: `tests/boxLeague.test.ts`.
**To judge:** is red to double yellow too big a step up to the top box?
**Later:** real people in a shared league needs accounts.

### LOOK-001 — Choosing your own look `built, needs a playtest`
**Requirements**
- A changing room off the setup screen (`L`, or its button on touch), with the player turning on the spot as you choose.
- Skin, hair, hair colour, build, beard, glasses, headband, shorts or skirt, and racquet. For player 1 and player 2. Anything goes with anything.
- Shirts stay blue and orange: that's how you tell who's who, on court and on the scoreboard.
- Surprise me, and back to usual. Until you choose, players look as they always have. The Christmas hat still turns up in December.
- Worn everywhere you play, replays included. If the other player's racquet is the same as yours, they use another.
- Looks only: build changes nothing about how you play.
- Saved in the browser.

**Built:** `src/render/outfit.ts`, `src/scenes/dressing.ts`. Tests: `tests/outfit.test.ts`.
**Later:** online, the other player sees you as usual, because looks (like left-handedness) aren't sent. Sending them needs a change to the server.

### TRN-001 — Coaching drills `done`
A fourth setup mode with three drills (`src/game/drills.ts`): Length & Recover, Drop & Recover and Ghosting. Drills run on a `MatchSim` in practice mode, where player 2 is an unseen feeder and `feed()` plays any shot spec. The ball drills score the shot (bounce zone) and the recovery (on the T within 2 s); ghosting is timed. Floor guides show the target zone or spot. Bests are saved in `localStorage`.

### STA-001 — Post-match stats `done`
`MatchStats` (`src/game/stats.ts`) builds the breakdown from sim events: winners (opponent NOT UP) and errors (TIN, OUT, DOWN, FAULT) by the shot that caused them, rally count, average and longest rally, and where each player's shots first bounced. The game-over screen shows it per player, with a top-down landing map.

### PAD-002 — Choose keyboard or gamepad per player `done`
Setup cards have an input choice per player: arrows, WASD or gamepad (`Settings.devices`). `bindingsOf(device, padSlot)` gives only that device's controls, so inputs never cross; `padSlots` hands pads to the players who chose one, in order; `nextDevice` stops both players taking the same keys. Until a player picks an input on setup, player 1 follows the last input used (`followLastUsed`, applied each step in `main.ts`), and matches read the choice every step. This fixed the tutorial and drills ignoring a pad: the old rule only switched when a pad was plugged in while the setup screen was open. With two players the second thing used goes to the other player (`shareOut`), so a pad and a keyboard don't both end up as player 1. Single-player modes and online use player 1's device. Replaces the automatic "one pad goes to player 2" rule.

### PAD-001 — Gamepad support `done`
`Input.pollPads()` reads the Gamepad API each step and turns pads into virtual codes: per player slot (`Pad0Hard`, `Pad1Up`…) and for menus from any pad (`PadA`, `PadB`, `PadUp`…, `PadStart`, `PadBack`). The first connected pad is player 1 and the second player 2. The left stick is analog with a 0.25 deadzone, so a gentle push walks. The setup screen shows whether each player's pad is connected, and the serve prompt adds pad labels. Tested with fake pads (`tests/input.test.ts`) and a stubbed `navigator.getGamepads` in Chrome, not yet with a real pad. A pad also sidesteps keyboard ghosting (CTL-005).

### SFX-001 — Sound engine + placeholders `done`
Built on the browser's Web Audio API: one shared court reverb, panning and distance by court position, loudness and pitch from shot and ball speed, and a deader sound for harder balls. Every sound in `src/audio/sounds.ts` has a synthesised placeholder. Referee calls use the browser's speech voice until recorded. Triggers cover racket strikes, wall/floor/tin contacts, squeaks on hard stops, the split-step, whiffs, dive thuds, calls, point stings, applause after long rallies, and menus. `0` mutes (it was `M`, which is next to the hard-shot key and kept getting hit).

### SFX-002 — Record real sounds `in progress`
Per `SOUND_BRIEF.md`: record at a court, trim in Audacity, drop the files into `src/audio/sfx/`. Optional: a hand clap to capture the court's real reverb.

First session 2026-12-28: 58 files for 10 of the 34 sounds (all the racket hits, whiffs, front wall, floor bounce, tin, squeaks), about 390 KB. The front wall sounds are cut from the hard hits. Still on placeholders: side wall, back wall, nick, the other footwork, club, crowd, referee, stings and menu.

### CTL-006 — Dive `done`
Both shot buttons together, or the second within 0.1 s of the first, dive in the held direction (or toward the ball). Reach is 1.85 m, but only for balls below 1.3 m. The ball goes back as a loose lob, and the diver is on the floor for about 1 s. The CPU sometimes dives on harder balls. Covered in the Pose Lab (`V`).

### ART-006 — Choose art route `waiting for Keith`
ART-011 recommends real 3D drawn by the game's own renderer, with no libraries or downloaded models. It's built on the `player-graphics` branch.

### ART-007 — A better head and body `proposed`
Replaces the Blender and Mixamo plan. There are now eight faces shaped from one model, and softer hairlines. Still missing: expressions, loose strands, and long hair that isn't a smooth helmet. Either model more, or start from a freely licensed realistic body such as MakeHuman's. That needs its licence checked and Keith's go-ahead to download it, and would add to the download. Only worth it if replays or the changing room get closer to people.

### ART-008 — Movement from real players `proposed`
Replaces the glTF clip plan. Poses are still set by hand; ART-011 adds breathing, weight shift, lag and follow-through on top. The next step up is copying positions from video of real strokes (our own, filmed at the club, so there's no licence to worry about) into `SHOT_POSES`. No squash motion capture with a clear licence turned up.

### ART-011 — Spike: make the players look real `built on a branch, waiting for Keith to pick`
**Problem (Keith, 2026-12-27):** the player animations and rendering look like *Alone in the Dark*: spooky, scary and from the 90s. How do we make them more realistic? Go deep, with plenty of analysis, before choosing. This comes before ART-006 to 008 and may replace them.

**First, why it looks that way.** Render today's players next to video of real players and list what's wrong, worst first. Suspects:
- *Shape:* limbs are flat-shaded tubes joined at visible balls; no neck, hands, knees or cloth to speak of; tiny feet; mask-like faces with dots for eyes.
- *Light:* one flat colour a part, no shading across it, no shadow from one part onto another, soft ellipses for shadows.
- *Movement:* poses are blended by hand, so weight doesn't shift, hips and shoulders don't lead the arm, and nothing follows through or settles. Heads stay level; everyone moves alike.
- *Setting:* the players are drawn in a different style from the club around them.

**Routes to prototype,** each on the same three shots (a running forehand drive, a backhand drop at full stretch, waiting to receive), through the game camera:
1. **Better drawing on the current rig:** smooth skinned outlines, two or three tones of shade, real hands and shoes, cloth, softer faces. Also try a deliberate flat, illustrated style: realism may be the wrong target at this size.
2. **3D models in WebGL** (three.js or similar) sharing the game camera, with a skinned character and proper lights and shadows.
3. **Sprites pre-rendered** from a 3D character at many angles.

**Movement, separately from looks:** motion-capture clips (check squash or tennis libraries and their licences), extracting motion from video, or physics on top of the current poses (springs, weight shift, follow-through). Any of them must still meet the ball where and when the sim says, and keep feet planted.

**Judge each on:** how it looks at game size and in replays; frame rate on a mid-range phone; download size (the whole game is about 260 kB now); 8 looks plus kit colours and left-handers; readable backswings; licences; time to finish.
**Done when:** there's a page of side-by-side pictures and clips, a recommendation with costs, and Keith has picked a route. Then ART-006 to 008 are rewritten to match.

**Found.** Worst first: no light or shade across a body; limbs that were separate shapes meeting at balls; nothing under the feet but an ellipse; bodies that held a pose perfectly still.
**Recommended: route 2.** Realism is the aim (Keith, 2026-12-28), and it's the only route that stays sharp at any size and angle, with every look, kit colour and left-hander for free. Better drawing (1) still looks like a drawing. Pre-rendered pictures (3) go soft, jump between frames, and would come to roughly 27 MB a look (4,800 pictures at 5.6 kB, an estimate).

**Built:** `src/render/figure/`.
- Bodies, kit, hair and racquets are modelled in code as solid shapes and turned into a skinned mesh in a background worker (about a second at the start; people are flat until then).
- Lit by the court's lamps, with shadows, reflections in the varnish, and a lit floor and front wall. Drawn on a hidden WebGL canvas and copied into the picture, so sorting, fading and replays work as before.
- Movement on top of the poses (`motion.ts`): breathing, getting out of breath, weight shift, the trunk lagging, eyes on the ball, blinking, cloth and hair that swing. Feet stay planted and the racquet still meets the ball.
- The whole club too: bar, pool, gallery, bench and Court 2, in street clothes.
- **Settings → Graphics:** Realistic or Classic. Without WebGL it's Classic. A device that can't keep up steps down by itself: softer, then a flat crowd, then Classic.

**Costs:** about 35 kB more to download, compressed. On a desktop with a fast graphics card, 1.4 ms of the page's time a frame against 1.2 for Classic. Drawn without a graphics card it's about 7 times the work of Classic, so weak phones are the risk. **Not yet tried on a real phone, or in Safari.**
**Pictures:** `spike/routes.html`, `spike/players.html`, `spike/match.html` and `spike/play.html`, with `npm run dev`. Tests: `tests/figure.test.ts`.
**After Keith's first look:** the neck is now a joint of fixed length (it used to stretch when someone leaned in or looked down), heads follow a close ball more calmly, and the club members have ten different builds (`BODIES` in `figure/crowd.ts`). There are eight faces (`FACES` in `looks.ts`; pick yours in the changing room), and hair thins out into the skin instead of ending in a hard edge.

**On a phone:** a Pixel 9a ran the first version at 35 to 55 fps. Phones now start on a light version (rougher models, simpler shading, no reflections), the hidden canvas is kept small, and the crowd is drawn in four lots taking turns. The graphics step down below about 46 fps, and step back up if that didn't help (`figure/pace.ts`). `spike/phone.html` times each level on a device. Waiting for its numbers from the Pixel.

**Known limits:** see ART-007 and ART-008. Glasses, cues, furniture and the dog are still drawn flat.

### ART-009 — Disguise / hold mechanic `moved`
Now DEP-001.

## Epic: Tech debt (do before new features)

### TD-001 — Code review of the 2026-12-20 batch `done`
Lets and strokes, ladder, drills, stats, gamepads, deploy and phone aids all landed in one day. Found and fixed:
- **Drills lost shot points on quick recoveries.** Getting back to the T before your shot bounced fed the next ball at once, wiping the shot in flight, so its length or drop point was never scored. A rep now ends only once the shot has landed and the recovery is in (or late). Test added.
- The feeder's strike event was dropped, so drills had no racket sound for the feed. The sim now queues it for the next step.
- The offline worker could cache an error page as the start page; it now caches only OK responses.
- Switching window focus while holding a pad button faked a fresh press when focus came back; blur now clears only keyboard keys.

### TD-002 — Split the match scene `done`
`src/scenes/match.ts` now only steps the sim, draws the court and handles pause. A `MatchMode` (`matchMode.ts`) owns the rules around it: `VersusMode` (scoring, banners, stats, serve prompt, game over) and `DrillMode` (drill runner, quiet calls, floor guides, drill HUD). `setUp()` builds the sim, controllers and mode from the settings in one place. A headless test (`tests/scenes.test.ts`) runs and draws every mode into a stub canvas.

### TD-003 — One place for "who controls each player" `done`
`src/game/controllers.ts`: a `Controller` per player (`HumanControl` keyboard + pad, `CpuControl`, `IdleControl` for the drill feeder) turns the match state into an intent and hears every event; `stepWith()` steps the sim with them. The scene, prompts and labels ask the controller instead of checking modes.

### TD-004 — Shared headless match runner for tests `done`
`tests/headless.ts`: `newSim`, `playOut`, `cpuMatch` and the `HumanLike` controller (the keyboard-style human proxy). The sim, stats, difficulty and drill tests use it.

---

## Epic: Depth

### DEP-001 — Disguise and holding the shot `done`
A press works as before. A key held past 0.18 s is a **hold**: the swing waits for the release (up to 1 s), and the direction at release re-aims it. Pressing the other key while holding switches to its shot and plays it as soon as the ball is in reach. A ball about to get past forces the swing. `ShotAnim.shown` keeps the first preparation; the rig draws it and the CPU reads it. Late changes cost accuracy (×0.9 hold/re-aim, ×0.8 switch). CPUs with `disguise` skill (yellow 0.15, double 0.3, Shot-Maker ×2, Champion ×1.3) show a drive, hold, and switch to the drop as the ball arrives. Tests in `tests/disguise.test.ts`. Needs a human playtest for the 0.18 s threshold and the penalties.

### DEP-008 — Power kill `built, needs a playtest`
Hold hard under a high ball to charge; let go to hit it. Works in both shot controls, on keys, pad and touch.
- **Charge:** full after 1 s (`PLAYER.chargeFull`), and it only counts once the opponent has hit. The median time between shots is 0.85 to 1.33 s after a drive and 1.4 to 1.8 s after a lob, so in practice it needs a lob or a loose ball. Feet slow to half pace.
- **Timing control:** a press that's too soon for the ball, and still held, winds up instead of missing. Letting go is the swing: early goes across, on time straight, late is an ordinary boast. A quick tap is judged as before.
- **Direction control:** let go up to 0.25 s before the ball's in reach. A boast, or a ball you have to stretch for, gets no power.
- **The shot** (`POWER` in `shots.ts`): 1.2 times the pace, aimed deeper, with a low first bounce (`Ball.skid`) and a rushed return. Without the skid it won no more points than a plain kill on blue and red, because it sat up. From in front of a CPU on the T it wins outright 76 to 86% of the time on every ball; a kill wins 44 to 58%.
- **On screen:** a ring round the feet fills, then glows with a few sparks; "LET GO!" on the timing guide; a flame trail, a small shake and a thump on the hit. The opponent sees the ring too.

Tests: `tests/power.test.ts`.
**Playtest:** is a second right? Does it come up often enough? Should the sharper ladder players have it?

### DEP-002 — Deliberate volleys `done`
A strike after the front wall and before the bounce is a volley (`strike.volley`): launched at ×1.08 pace with ×1.3 aim error. "VOLLEY …" label, the punchier racket sound, and a count in the stats and results. New drill **Volley & Recover**: feeds that pass the T at about 1.4 m; +1 for a volley that reaches the front wall, +1 for the recovery. The ball drills now share one rule table (`BALL_DRILLS` in `drills.ts`). Pace and error need a human playtest.

### DEP-003 — The nick `done`
In `Ball.step`, a floor touch within 1.2 cm of a side wall, or a side-wall touch within 4.5 cm of the floor while dropping, is a nick: the ball rolls out dead and the event carries `nick`. On the first bounce after the front wall, the referee calls NICK for the striker. Banner "NICK!", its own sound (`nick`, in the recording list) plus applause, counted as a winner in the stats, and a 0.3× replay of the last 2.5 s. Rate in CPU matches: about 1 rally in 40 (roughly one every two matches).

### DEP-004 — Ball warm-up `done`
`BallType.cold` is the floor bounce lost when cold (blue 0.02 … double 0.07); `MatchSim.warmth` rises over 45 s of rally play and sets the ball's restitution, which predictions share. Drills start warm. The HUD shows "cold ball" / "warming up" and a thin bar until warm.

### DEP-005 — Deader back glass `done`
Every wall gave back 72% of the ball's speed, so a hard shot could come off the back wall and land its second bounce near the front. The back wall now has its own rebound (`backRestitution` in `ball.ts`): 60% for a gentle touch down to 40% for a hard hit. In simulated mishit drives, cross-courts and lobs, the shortest second bounce on the blue ball went from 2.5 m to 5.3 m from the front wall (yellow 5.1 → 7.0 m). The front and side walls stay at 72%, which the shot solver aims with. CPU difficulty barely moved. Feel needs a human playtest.

### DEP-006 — Air resistance and more floor friction `done`
The ball loses 15% of its speed per second to the air (`AIR_DRAG`, scaled by ball speed), and a floor bounce takes 20% of its speed along the floor (was 14%). Drag goes with speed, not its square as in life, so `solveShot` still aims exactly: shots land where and when they did, launched about 7% harder. After the bounce the ball is slower: a typical yellow drive reaches the back wall at 7.4 m/s (was 8.9) and its second bounce is about 0.4 m deeper. Over 60 matches per ball, the human-like bot's share of points moved by 3 points at most.

---

## Epic: Sharing & polish

### SHR-005 — After the handshake, and into replays `done`
Both players used to stand facing each other after the handshake. Now the loser fetches the ball and hits a gentle drive or two just in front of the T while the winner celebrates, for 4.5 s (it was 8 s, always player 2 hitting and player 1 watching from the back, which looked like the match starting again) (`between.ts`, phase `knock`: real ball flight, and it's in the snapshots, so it works online). They shake right-handed: the `swap` act passes the racquet across and back (`Player.swapped`). Its shots are `handle` events, so they stay out of the stats and replays. Enter skips it, except online. Replays cut straight in and looked like a new match: now a panel wipes across with the title (`src/render/wipe.ts`), the replay is washed out between black bars with a progress line, and a second wipe goes back to the match.

### SHR-001 — Instant replays `done`
`src/game/replay.ts`: a `RallyRecorder` snapshots ball and players at 60 Hz (each frame interpolates from the previous one) with that frame's sound events; no re-simulation, so CPU randomness doesn't matter. `R` / pad Back during the point pause plays the last 4 s at 0.45× speed; at match end the longest rally (6+ shots) plays at full speed before the results. The scene pauses the sim during a replay and resumes the point pause after. Tests in `tests/replay.test.ts` and `tests/scenes.test.ts`. Not yet seen in a browser (the extension was offline).

### SET-002 — Settings screen `done`
`src/game/options.ts` + `src/scenes/settings.ts`, from the title or setup screen (`O`). Volume (0–100%); landing ring by ball/always/off; assist by ball/off (human players only; the CPU keeps its tuning); one game, best of 3 or best of 5; point-a-rally to 11 or English to 9 (only the server scores, hand-out otherwise, 8-all goes to 10). `Match` handles both scorings and keeps each game's score; the HUD shows games and the scoring, banners say "Hand out" and "Game to …", and the results show the games. Saved in `localStorage` with validation.

### TUT-002 — First-run tutorial `done`
`TutorialRunner` (`src/game/tutorial.ts`, DOM-free) on a practice sim, shown by `TutorialMode`. Six steps: run to a ring, back to the T, a hard shot, a soft shot, hit and recover within 2.5 s, then a closing card on clearing and directions. A wrong button or a miss gets a nudge and another feed. The first Enter on the title offers it in a panel (yes, or straight to setup); `T` starts it directly. It's marked seen when it starts or is turned down, so it doesn't nag (blocked storage counts as seen); Esc on the offer isn't an answer, so it asks again. The instructions use the player's real keys, pad included. A scripted pupil gets through every step in `tests/tutorial.test.ts`. Not yet seen in a browser.

### SHR-003 — Title-screen demo match `done`
`src/scenes/demo.ts`: two silent CPUs play behind the title. The levels alternate between yellow and double yellow, so the rallies are long. A new match starts 2.5 s after one ends. They add to the court wear like any match. A test in `tests/scenes.test.ts` checks it plays a match through and starts the next; `RENDER=1` draws `renders/title-demo-*.png`. Not yet seen in a browser.

### VIS-UMP — Umpire's-chair camera `done`
The camera sits higher and looks down more (6.8 m up, pitch 0.36 in `src/engine/camera.ts`), with the zoom set by what's in play rather than by the whole building: the front wall's out line near the top of the screen, the floor by the back glass at the bottom. Players are about 12% bigger at the front and 5% at the T, and a little smaller right at the back. To make room, the ball badge moved under the left score and the online status under the right one. Drills and the tutorial keep a lower wall (`courtTop` on the match mode) because their panel is in the middle. The ball only leaves the top of the screen above the out line's height.

### VIS-TTL — Title painted on the wall `done`
`src/render/wallTitle.ts`: a spray-can tag in faded club plum, made of our own strokes (no fonts), on the front wall on the title screen. The first version, big brush lettering in plum, yellow and red, is still there: set `STYLE` to `'brush'`. It fades off in the first second or so of a match.

### MOV-SMO — Smoother, calmer movement `done`
Players take long strides with time in the air (`src/render/footwork.ts`): about 4.8 steps a second at speed, from 8. A foot in the air follows a change of course. Speed builds and fades (`accel`, `decel`), the split-step pushes off hard instead of jumping to 60% of top speed, and the body eases round. CPUs plan on a ball they can reach in their stride, pace the run to arrive just before it, stick with a plan unless it really changes, and glide back to the T. They react about 25% sooner to make up for it, so rallies stay as long. `tests/grace.test.ts` guards it.

### SHR-004 — The club around the court `done`
Purely cosmetic, `src/render/clubhouse.ts`. The court now stands in a club: a bar and tables on the left with a street at dusk through the windows (a bus every 26 s), Court 2 with its own rally and a gallery on the right, people waiting on the bench, someone walking through, and the club dog (a scruffy white terrier with dark folded ears, drawn from a photo of the real one). When a point is won most people raise a glass, or nod if they haven't one; arms only go up for a game or the match (`REACTIONS`, `BIG_REACTIONS`). Nothing for lets, drills or the tutorial. Everything is placed in world metres through the game camera and drawn before the court, in darker colours so the ball and players stand out. The building is painted once into an offscreen layer (`src/engine/layer.ts`, shared with the court wear); the moving parts cost about 0.9 ms a frame in headless Chrome. Shown in matches, replays, the title demo and the Pose Lab's game view. Tests are in `tests/clubhouse.test.ts`; `RENDER=1` draws `renders/club-*.png`.

### CLB-LOOK — The club, after the real one `in progress`
See `CLUB_LOOK_PLAN.md`: the bar, lamps, chairs and beams, and Alex as an opponent. Built: the bar, lamps, curtains, timber, old honours boards, clock, Court 2's window, Alex (opponent and spectator), the lob serve, the maple court floor and the tub chairs. Left: a check on a phone. Tests for Alex are in `tests/alex.test.ts`.

### SHR-002 — Court wear `done`
Purely cosmetic, `src/render/wear.ts`. Every hard hit on the front (8 m/s+) or a side wall (6 m/s+) leaves a faint rubber imprint, darker the harder the hit, so the walls darken where the ball goes most. The marks last the whole session, carry from match to match, and the oldest go past 1,600. A session starts with about 140 faint marks above the tin and in the front corners, because it's a club court. The back wall is glass, so it gets none. A dive leaves a sweat patch where the body hits the floor, which dries off over about 50 s. The rubber is painted once into an offscreen layer, so a worn court costs one image per frame. Tests are in `tests/wear.test.ts`; `RENDER=1` draws `renders/wear-*.png`. Not yet seen in a browser.

---

## Epic: Animation v2 (realistic strokes and footwork)

Full plan: [ANIMATION_PLAN.md](ANIMATION_PLAN.md). Realistic shapes, slightly exaggerated timing, right- and left-handed players; gameplay unchanged.

- **ANI-001** Research and stroke reference sheet (`ART_BRIEF.md` section 7) `done`
- **ANI-002** Skeleton v2 `done`: two-part spine (lean and side bend through the waist), hips turning on their own, feet with a direction plus toe and heel (heel lift), knees tracking over the toes, elbow swing, head that looks at a target, left-handers (`skeletonFor` mirrors; H on the setup card; 1 CPU in 8). Hands move round the shoulder in arcs and the racket and face slerp. The racket arm stays target-driven (hand, aim, face) rather than full joint angles: wrist cock and lag come with the ANI-003 clips, with a wrist-angle test.
- **ANI-003** Strokes as clips `done`: `src/render/clips.ts`. Every shot is a timeline of 6–8 keys around contact (turn, top, slot, contact, extension, follow-through, finish), eased per segment. The kinetic chain samples the legs 45 ms, hips 30 ms and chest 15 ms ahead of the arm; the slot keys have the racket head trailing the hand, released at contact. The drive, drop and lob share the same backswing (disguise); the short strokes step into the lunge as they swing. Backhands mirror the forehand with their own free arm (on the racket throat in the backswing, opening back at contact) and an extra shoulder turn. Tests check key order, wrist cock then release, chain order and a compact follow-through. The forward swing is still squeezed into the start of the sim's swing until ANI-004.
- **ANI-004** Swings meet the ball `done`: `src/render/contact.ts` predicts the hit with the sim's own swing test (sweet band, else the closest point in reach); preparation then runs the clip so it reaches contact at that moment, and the swing carries on in real time. Around contact the whole stroke shifts to the ball's height and turns toward it (body, arm and feet), then the strings are pulled onto it (up to 0.45 m). Measured in a CPU match (`tests/contact.test.ts`): the racket head is a median 0.10 m from the ball at the hit when timed, against 1.7 m before. About a quarter of hits come on the press itself, with no preparation; those catch up from the slot in 60 ms. Render tool: `hits.png`, filmstrips of real hits through the game camera.
- **ANI-005** Footwork v2 `done`: `src/render/footwork.ts`. Feet stay planted in world space until they fall too far from where the stance (the pose, with no run cycle) wants them, then step there in an arc, landing ahead of the body by its speed; one at a time, overlapping at a run. Shuffles, backpedals, the step into a lunge and the push back come from that one rule. The split step is a hop landing slightly wider when the burst fires. Tests over a CPU match (`tests/footwork.test.ts`): planted feet never skate, legs never over-stretch, about 7.5 steps a second while running (no flight phase, lots of turns), split steps happen. Replays and the dive keep the pose's own feet.
- **ANI-006** Pose Lab v2 and checks `done`: the Pose Lab plays the clips themselves. Frame-by-frame scrub, play and pause, 1×–0.1×, game, behind, side and top views, onion skin, backhand and left-handed toggles, a ghost ball at the contact point, a timeline with the keys and playhead, and a footwork course on the stepper. Automated checks across ANI-002 to 005: bone lengths, knees never backwards, the left-handed mirror, arcs, wrist cock and release, chain order, compact follow-throughs, a curved racket path through contact, the racket meeting the ball, no skating, no over-stretched legs, cadence, split steps. Screens render headlessly too (`lab-*.png`).
- **ANI-007** Articulation v3 `done`: running arms come from shoulder and elbow angles (elbows by the ribs, about a right angle) instead of fixed hand targets, and swing against the legs you see (`gait` from the stepper); the racket arm swings less and keeps the racket up. Feet land ahead of the hips at a run, and the trailing heel lifts. From the top of the backswing each stroke is one spline (directions on the sphere), so the racket head no longer stalls at each key: a drive used to drop from 10 to 2 m/s at the slot and from 29 to 13 at contact. Bodies have shaped limbs, sleeves, socks and a trunk with depth (`src/render/shape.ts`). Tests in `tests/articulation.test.ts`; `RENDER=1` draws `form.png`.
- **ANI-008** Racquets `done`: `src/render/racquet.ts`. Eight made-up teardrop racquets with strings, two-tone frames and loud two-colour grips (wristband and shoe soles match). Picked by player name, so each opponent keeps theirs, and two players on court never share one.
- **ANI-009** Player looks `done`: `src/render/looks.ts` and `src/render/head.ts`. Heads are 3D with faces that turn with the player; eight hairstyles, a range of skin tones and builds, beards, glasses, headbands and skirts. Each ladder opponent is always the same person; one-off CPU opponents change every match. Shoes take the racquet's loud colour. Idea: let players choose their own look.

---

## Epic: Release

### REL-001 — Cloudflare deploy `done`
Live at https://squash.psyclone.co.za (`routes` in `wrangler.toml`) and still at https://back-to-the-t.keith-lawrence.workers.dev (first deploy 2026-12-21). The live tests pass against it: private room, quick match with counts, about 17 ms ping from home.

Now a Worker with static assets and the rooms' Durable Object (was Pages): `wrangler.toml`, and `npm run deploy` (`wrangler deploy`). A GitHub Action runs tests, builds and deploys on pushes to `main`. `public/` adds an SVG favicon, a web manifest (installable, landscape, fullscreen), an offline service worker (network-first page, cache-first hashed assets) and `_headers` (immutable assets, `sw.js` uncached). The tin carries Burbage Squash Club branding in every build.
**Needs from Keith:** `npx wrangler login`, then the first `npm run deploy`. For the Action, the two repository secrets.

---

### CLB-DOG — Pickles, from photographs `done`
`src/render/dog.ts`: the club dog redrawn after the real one (folded dark ears, tan past the eyes, white blaze, big nose, beard, ruff, grey flecks). Asleep, watching, pleased when you win a point (tongue and tail) and worried when you don't. Close-ups at `/spike/dog.html`. The photos aren't in the repo.

## Epic: Multiplayer-ready (cheap now, pays off later)

### MP-001 — Keep the simulation deterministic & input-driven `done` (MVP rule, not a feature)
- The simulation (`game/`) never touches the DOM, canvas or `Math.random` directly. It uses an injected seeded RNG.
- The only things that affect the simulation are `PlayerIntent`s per fixed step.
- Match state can be serialised to plain JSON (for snapshots and resync).
- Rendering reads state and never writes it.

Implemented as `src/game/sim.ts` (`MatchSim`). `tests/sim.test.ts` plays full CPU-vs-CPU matches headlessly.
**Why:** this makes lockstep, rollback, or an authoritative server running in a Durable Object possible later, reusing the same TypeScript simulation code.

### MP-002 — Online multiplayer via Cloudflare `built, needs a real test`
**Server-authoritative with client prediction.** A Durable Object per room code (`worker/index.ts`, `GameRoom`) runs the real `MatchSim` at 120 Hz through `MatchRoom` (`src/net/room.ts`, transport-free): inputs buffered by tick, late presses carried to the next tick, snapshots at 20 Hz, rally results pushed as events. Each browser runs `OnlineSession` (`src/net/session.ts`): it simulates ahead of the server with its own inputs and the opponent's last known input, rewinds to every snapshot and replays its inputs since, and nudges its clock ±5% to keep inputs arriving 2–10 ticks early. Rally results only ever come from the server. `src/game/snapshot.ts` saves and restores the full match state (seeded RNG included); restored matches replay bit-for-bit. Corrections are eased in on screen (`OnlineSession.eased`), and other players' hits are sent as events, since they can't be predicted. Because the server corrects everyone 20 times a second, small floating-point differences between browsers don't matter.
- Online screen (`src/scenes/online.ts`): straight on to a King's court (KNG-002), with codes for private King courts and private matches a step back; a knock-about when there's no court to be had; errors for no such room, full, connection lost; "opponent left" handling. This replaced the quick-match queue per ball.
- **Runs for real** on Cloudflare's runtime (`wrangler dev`): `tests/live.test.ts` plays a private room and a King's court with three CPU players over real WebSockets, checks everyone agrees, and takes a challenge through to its match.
- Hosting moved from Pages to one Worker with static assets plus the Durable Object (`wrangler.toml`); `npm run dev:worker` for local testing.
- Tests: whole matches over a simulated network at 40 ms and 120 ms each way end with both clients on the server's score (`tests/online.test.ts`); the real match screen plays a whole online match through a room (`tests/scenes.test.ts`).
**Not yet:** two people playing it over the internet (the deployed live tests pass, with CPU players), reconnecting after a drop, rematch in the same room.

### MP-005 — Quick chat and voice chat `built; voice untested in a browser`
**Quick chat**, all online matches: four fixed phrases (`QUICK_CHAT`), `C` / pad Back then `1`–`4` / X Y A B; shots are off while the menu is open; the room passes on one phrase per player every 1.2 s; shown over the sender on both screens. **Voice**, private rooms only (the room relays `rtc` setup messages only when it was made with a code; `start.private` tells the clients): `src/net/voice.ts`, WebRTC peer-to-peer audio, host offers, Cloudflare's STUN server, mic off by default, `V` toggles it with echo cancellation, and both mics' states are shown. No TURN relay yet, so pairs behind strict networks get "voice couldn't connect" (Cloudflare Realtime TURN would fix that, at a cost per GB). Voice hasn't been run in a real browser yet.

### MP-004 — Keep it on the free plan `done`
Durable Objects bill incoming WebSocket messages (20 per request) and awake time. Inputs now go in batches of 4 ticks (30 messages a second per player, presses sent at once), with the client's lead raised by a batch to absorb it: about 900 requests per 5-minute match, so roughly 110 matches a day on the free plan (it was about 27). On a King's court, someone standing still sends about 2-3 messages a second, and three minutes without a press gives up the place. A court stays awake while anyone is on it, so awake time is now worth watching: people can stay for hours where a match lasted minutes. Past the free plan, Workers Paid is US$5 a month.

### MP-003 — Netcode strategy spike `done`
Chose server-authoritative with client prediction and rewind (see MP-002) over lockstep (input delay hurts a reaction game, and browsers' maths can differ) and full rollback of both players (more complex for little gain with a server in the middle).

---

## Later / ideas

- **MOB-001** Touch controls for mobile `done` (see above)
- **SET-001** Key rebinding UI `later`
