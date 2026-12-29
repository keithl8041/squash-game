# Back to the T

Arcade squash in the browser. Hit the front wall, pick your shot, and **get back to the T**.

## Run

```bash
npm install
npm run dev      # http://localhost:5173 (or: npx vite --port 5391)
npm test         # physics, shot solver, rules, full CPU-vs-CPU matches
npm run build    # static site in dist/ (for Cloudflare Pages)
```

## Deploy (Cloudflare)

The site is one Cloudflare Worker: it serves the game's files and runs online rooms (a Durable Object per room). One-off from your machine:

```bash
npx wrangler login       # once: opens Cloudflare in the browser
npm run deploy           # builds, then deploys the "back-to-the-t" Worker
```

The first deploy creates the Worker and prints its link, `https://back-to-the-t.<your-subdomain>.workers.dev`. No domain needed: Cloudflare gives every account a free `workers.dev` subdomain, and a custom domain goes under `routes` in `wrangler.toml` (this one's at https://squash.psyclone.co.za; change or remove that to deploy your own). Durable Objects (SQLite-backed) work on the free plan. Or deploy on every push to `main` with the GitHub Action in `.github/workflows/deploy.yml`: add repository secrets `CLOUDFLARE_API_TOKEN` (a token with *Workers Scripts: Edit*, and *Workers Routes: Edit* on the domain's zone) and `CLOUDFLARE_ACCOUNT_ID`.

**Who's playing online:** the server logs a line each time someone joins a room (what kind, and their country): the Worker's *Observability* tab in the Cloudflare dashboard, or `npx wrangler tail` to watch live.

**Trying online play locally:** `npm run dev:worker` builds the game and runs the Worker, rooms and lobby with Cloudflare's own runtime at http://localhost:8787. Open it in two browser windows. Or keep `npm run dev:worker` running and use `npm run dev` as usual: the Vite dev server forwards `/api` to it.

**Live tests** (two CPU players over real WebSockets against a running server, local or deployed): `LIVE_URL=http://127.0.0.1:8787 npx vitest run tests/live.test.ts`. They're skipped in the normal `npm test`.

The site works offline once loaded, and can be added to a phone or desktop home screen.

## Controls

| | Player 1 | Player 2 |
|---|---|---|
| Move | Arrow keys | `W A S D` |
| Hard shot | `<` | `1` (or `F`) |
| Soft shot | `>` | `2` (or `G`) |
| Dive | `<`+`>` | `1`+`2` (or `F`+`G`) |

**Keyboard or gamepad:** on the setup screen, each player's card has an input choice: **arrows**, **WASD** or **gamepad** (move down to the card, then ←→). Only the chosen input controls that player, so a pad and a keyboard never fight over the same player. Two players can't pick the same keys; if both pick a gamepad, the first pad connected is Player 1's. Until you pick an input on the setup screen, Player 1 follows whatever you last used: press a pad button anywhere (even on the title) and you're on the gamepad; press your keys and you're back on the keyboard. With 2 players you get one each: if Player 1 is on the keyboard, the first pad to press a button is Player 2, and if Player 1 is on a pad, Player 2 gets the keyboard, arrows or WASD, whichever they press. Online, single-player, the ladder, drills and the tutorial use Player 1's choice.

| | Gamepad |
|---|---|
| Move | Left stick (analog: a gentle push walks) or d-pad |
| Hard shot | X / □ (also A / ✕, RB) |
| Soft shot | Y / △ (also B / ○, LB) |
| Dive | Hard + soft together |
| Menus | Stick or d-pad, A / ✕ to pick, B / ○ back |
| Pause | Start; Back / Select quits from the pause screen |

**On a phone or tablet** (held sideways): touch anywhere on the left half and slide to move; the stick appears under your thumb. HARD, SOFT and DIVE are on the right, and shift toward where you actually tap. Menus are all tappable (and clickable with a mouse). For full screen, use the button on the title screen, or on an iPhone add the game to your home screen. To try local changes on a phone, run `npm run dev -- --host` and open the Network address on the same Wi-Fi.

With **Shot control → Direction** in the settings, hold a direction as you hit:

| | Neutral | Toward far side | Forward | Forward + far side | Back | Back + far side |
|---|---|---|---|---|---|---|
| **Hard** | Drive | Cross-court drive | Kill | Cross-court kill | Boast | Boast |
| **Soft** | Drop | Cross-court drop | Drop | Cross-court drop | Lob | Cross-court lob |

**Your timing picks the shot** (the default). The racket goes back by itself, and the press is the swing:

| | Early (out in front) | On time | Late (behind you) |
|---|---|---|---|
| **Hard** | Cross-court drive | Drive | Boast |
| **Forward + hard** | Cross-court kill | Kill | Boast |
| **Soft** | Cross-court drop | Drop | Loose drop |
| **Back + soft** | Cross-court lob | Lob | Loose lob |

A **kill** is hit hard and low, just over the tin: it's over quickly if it's good, and in the tin if you mistime it. A **lob** goes up high and buys you time. Forward and back count even while you're running that way, so let go for a plain drive or drop. Left and right only move you.

The middle of each window is the most accurate, and far too early or late is a miss. Windows are wider on easier balls. Blue and red paint them on the floor along the ball's path (blue = cross, green = straight, orange = boast) and ring the ball in the colour for right now; yellow only tells you afterwards, and double yellow doesn't. There's no disguise by holding (that winds up a power kill). Online, each player uses their own choice.

With Direction, pressing a shot key **commits** the shot and starts your backswing, which your opponent can read. Press a little before the ball reaches you (up to 0.4 s); the swing fires when the ball is in the sweet spot. If you're on the T when your opponent hits, you get a split-step burst, a speed boost and extra reach. High balls can be volleyed overhead. With Direction, a key you're running with doesn't change the shot, so you can chase a deep ball holding back and still drive. The easier balls help out: a bigger hitting zone, a slide toward the ball once you've committed, and a ring showing where every shot will land. **Dive** (both shot keys) reaches a low ball that's out of reach and digs it back as a loose lob, but it leaves you on the floor for about a second.

**Power kill:** when a lob gives you all day, hold **hard** and keep holding. A ring fills round your feet over about a second, then glows. Let go as the ball arrives, just as you'd time any other shot, and it goes flat and hard with a flame trail, skidding so low that few come back. Winding up slows your feet, everyone can see the ring, and letting go late wastes it on a boast. Hold on too long and the ball's gone. With Timing, let go a little early to send it across; with Direction, hold toward the far side. Computer players don't use it yet.

**Volleys:** hit the ball before it bounces and it's a volley: it comes off quicker, taking time away from your opponent, but it's a little less accurate. Standing on the T is what gives you the chance. The results screen counts your volleys.

**Disguise:** keep the shot key **held** and the swing waits for you to let go, so your opponent stares at the same backswing for longer. Let go to play it, and the direction you're holding then can still change the shot. Or, while holding, press the *other* shot key to switch to its shot at the last moment: show a drive, play a drop. Your opponent only ever sees the first backswing. Late changes cost a little accuracy, and a ball about to get past forces the swing anyway. The sharper CPUs (yellow, double yellow, the Shot-Maker and the Champion) fake drops on you too.

**Serving** is two taps. The first picks the serve and throws the ball up. The second, with either button, hits it: tap when the needle on the meter is in the **green**.

| Serve | First tap | What it does |
|---|---|---|
| Lob | Soft | High and slow into the back corner: the safe one. |
| Hard | Hard | Low and fast, just over the service line. |
| Corner | Back + either | Into the far side wall by the back of the service box, so it dies low in the corner. |

- **Green, perfect:** it goes where you aimed, and rushes the receiver, so their return is much less accurate.
- **Amber, a bit off:** still in, but no pressure on them.
- **Red, badly off:** late hard and corner serves usually fault; otherwise it's an easy ball for them, or out.

The easier the ball, the wider the green. If you don't hit it, the ball drops and you throw it again.

Take your time: until you tap, your player bounces the ball on the floor with the racquet. Tap at any point and they gather it and throw it up.

**The warm-up:** a match starts with 45 seconds of hitting, one of you each side. Hit it straight and it comes back to you; hit it cross-court and it goes to your opponent. You swap sides halfway. It's not just for show: a cold ball bounces lower, and this warms it. Then your opponent spins their racquet, you call **up** or **down**, and whoever wins it serves. `Enter`, or Back / Select on a gamepad, skips to the match (with the ball as cold as you left it), and **Settings → Warm-up** turns it off. A rematch goes straight in with a warm ball.

**The court lights** are on a coin meter. The last booking left you two minutes. When it runs out the lights drop with a clunk: finish the rally in the gloom, and whoever loses it pays to bring them back. A coin buys four minutes, and `L` puts one in early. It's only for matches here, not online. **Settings → Court lights** keeps them always on.

**Your look:** press `L` on the setup screen to choose how players 1 and 2 look: skin, face (with realistic graphics), hair, build, beard, glasses, headband, shorts or skirt, and racquet. `R` picks one at random and `U` goes back to how they usually look. Shirts stay blue and orange so you can tell who's who. Saved in your browser. Online, only you see it for now.

**Box league:** pick *Box League* on the setup screen. The club is split into three boxes of four, and you start in the bottom one. Play everyone in your box once, in any order: 3 points for a win, and 1 for losing if you took a game or got to 7 in the last one. The others play each other as you go. Then whoever won each box goes up and whoever came last goes down. The bottom box plays with the blue ball, the middle one red and the top one double yellow. Three members only turn up here: the Junior, the Veteran and the Left-Hander. Saved in your browser.

**The bar** has a pool table by the glass. Two members play proper frames of reds and yellows on it, with a drink on the go: they put it down to take a shot, sip while they wait, and go up for another when it's empty. When a game's over they leave, and another couple come in, put a coin in the slot for the balls, rack up and break.

**The honours board** hangs at the end of the bar; press `H` on the title screen for a closer look. It has the club champion, the longest rally, the most winners in a game, the most matches won in a row and the longest reign as King. Club members hold every line until you do better, then your name goes up, with the date. Matches against the computer and online count; two players at one keyboard don't. Saved in your browser.

**The next booking** is the pair on the bench. About two and a half minutes in, they get up and stand at the glass, and soon after that one of them knocks. They only knock between points, they get a bit more pointed each time, and asking for a rematch doesn't go down well. You can take as long as you like. Matches here only, not online.

**The marker** calls the score from the back of the court after every rally, the server's first: "Hand out, three-four", "Ten-eight, game ball". King of the Court gets "New King" and how long they've stayed on. The voice is your browser's own. **Settings → Marker** keeps just the referee's calls, or turns both off.

**Between games**, in a best of 3 or 5, both players go to the back wall for a drink and a towel, with the game scores up. It lasts 9 seconds, and `Enter` cuts it short (not online).

**Before a serve** everyone has their habits. The server looks round to see where you are, straightens their strings, taps a shoe or loosens their shoulders, then bounces the ball their usual number of times. The receiver bounces on their toes, twirls the racquet, hitches their shorts, wipes their brow or, now and then, ties a lace. Each ladder player and club member has their own favourites. Pressing anything stops them at once, so they never hold up a serve.

**Between points** the players see to themselves for two or three seconds. Whoever can get to the ball first picks it up and carries it, or throws it over, to the server, and you're back in control once both are in place. They react to how the point went: a clenched fist after a long rally or a saved game ball, a hard look at the strings after a tin, arms out to the referee over a stroke or no let. After most points they just get on with it. When the match is won they celebrate, pass the racquet to the left hand and shake with the right. A rematch is against the same person.

Where you stand in the box picks your stance: step left and the ball goes to your left (a backhand for a right-hander), step right and it goes to your right (a forehand). Left-handers are the other way round.

While serving you can walk around, and shuffle a little once the ball is up (it stays where you threw it). Hit it with your feet outside the service box and it's a FOOT FAULT: the point goes to your opponent.

As in real squash, a serve must hit the front wall above the service line and, unless it's volleyed, first bounce in the opposite back quarter. Otherwise it's a FAULT.

**The guides fade as the ball gets harder:**

| Ball | What's left |
|---|---|
| Blue | Everything: the arrow back to the T, the serve keys and meter, the box, where the serve is aimed and where it landed |
| Red | The T still lights up; the serve keys, meter and box stay. No arrow, no serve target |
| Yellow | A faint ring on the T, a word on how you timed your serve, and a warning if you leave the box |
| Double yellow | Nothing. Just squash |

The ladder follows its opponent's ball. Drills and the tutorial always show their guides. The landing ring has its own setting.

**Lets and strokes:** after you hit, **clear**: get out of your opponent's way to the ball and out of the line of their shot to the front wall. If you're running for the ball and your opponent is in the way, the referee stops play:

| Call | When | Result |
|---|---|---|
| **Stroke** | They were standing in the line of your shot to the front wall | Point to you |
| **Let** | They were in your way, but not in the line of your shot | Point replayed |
| **No let** | You couldn't have got to the ball anyway | Point to them |

Brushing past each other is fine. The call only comes if you're really held up: blocked for a quarter of a second while heading for the ball and not getting through. If you can still play it (it's nearly in reach, or you're already shaping to hit), play goes on.

**Club ladder:** pick *Club Ladder* as the mode on the setup screen. Eight club opponents, from Club Night Newbie on the blue ball up to the Club Champion on the double yellow, each with their own style: the Lobber, the Boaster, the Retriever, the Shot-Maker, the Box League Grinder and the Club Captain. Beat one to unlock the next. Progress is saved in your browser.

**King of the Court:** what a club does when there are more than two of you, and where you wait when you play online. It's on three quarters of a court. Everyone who isn't playing waits in the back-right quarter, and a ball whose first bounce is in there is out (through the air, or on its second bounce, is fine). It's one rally each: the winner stays on as King, the loser goes to the back of the queue, and the next one steps out and serves to the King. There's no winning score and no end; the board shows how many the King has won in a row and the longest reign. A challenger who hasn't served after 12 seconds loses the rally.

Your keys always move your own player: on court, coming on, or waiting. While you wait, **hard** claps, **soft** stretches and `C` (or Back on a pad) shouts something. If there aren't at least three people, club members make up the numbers.

**Coaching drills:** pick *Coaching Drills* as the mode. Each drill keeps your best score in the browser:

| Drill | What you do | Score |
|---|---|---|
| Length & Recover | A feeder sends 10 balls into the back corners. Drive them deep, then get back to the T. | +1 for each drive that bounces behind the service box, +1 for each time you're back on the T within 2 s (out of 20) |
| Drop & Recover | 10 balls fed short. Move up, drop, get back. | +1 for each soft shot that bounces in front of 3 m, +1 for each recovery (out of 20) |
| Volley & Recover | 10 balls fed over the T at chest height. Take them before they bounce. | +1 for each volley that reaches the front wall, +1 for each recovery (out of 20) |
| Ghosting | No ball. Touch each lit target, then get back to the T. | Time for 12 targets |

**Ball warm-up:** like a real ball, each one starts a little dead and gets livelier over the first 45 seconds of rallies. The double yellow changes the most. The scoreboard shows "cold ball" and a thin bar until it's warm.

**The nick:** very occasionally a ball lands right in the join of side wall and floor and rolls out flat. It can't be returned: an outright winner, replayed in slow motion. About one rally in 40 ends that way.

**Replays:** after a point, press `R` (or Back on a pad) while the call is up to watch the last few seconds in slow motion. At the end of a match the **rally of the match**, its longest, plays back before the results; Enter or `R` skips it. Before that, once you've shaken hands, the loser knocks the ball about in front of the T for a few seconds while the winner celebrates; Enter moves on.

**After a match** the results screen shows each player's T control, winners and errors, their best and costliest shot, rally lengths, and a small map of where each player's shots bounced.

**Tutorial:** the first time you press Enter on the title, you're offered a one-minute tutorial before the setup screen: move, back to the T, a hard shot, a soft shot, then hit and recover. Say no and it won't ask again. Press `T` on the title to play it any time, and Esc then Q to leave it.

**Online:** pick *Play Online* on the setup screen and you go straight on to a King of the Court court with whoever is about, up to six people. When a court is full the next arrivals get another one.
- **Challenge:** `X` (or Start on a pad) lists everyone on your court. Pick a person and they're asked for a singles match: `Y` to play, `N` for not now (Start and Back / Select on a pad, where X, Y, A, B and RB pick from the list). Say yes and you both go off to a court of your own: one game, point-a-rally, on the ball the challenger picked on the setup screen. Pick a club member and you play them straight away. Afterwards Enter takes you back to the King's court.
- **Friends:** `Esc` on the King's court opens the menu. *King with friends* and *Private match* each give you a four-letter code to send; they choose *Join with a code*. *King with friends* is only the people who join, no club members: it starts when there are two of you (the loser comes straight back on), and if someone leaves mid-rally, whoever's left is King. Whoever creates it picks the ball (and, for a match, the settings). While you wait for a private match you're on the King's court.
- **Away:** press nothing for three minutes and your place goes to someone else.
- **Quick chat** (online matches): `C` (or Back on a pad) opens it, `1`–`4` (or X / Y / A / B) sends *Nice shot!*, *Sorry!*, *Let?* or *Good game!*. The phrase pops up over your player on both screens. Fixed phrases only.
- **Voice chat** (private rooms only, never with strangers): `V` turns your mic on and off; it starts off, and the browser asks for permission the first time. The top line shows your mic and theirs. The audio goes straight between the two browsers. Some networks block that, and then it says *voice couldn't connect*.

 You play with your Player 1 keys or your gamepad, whichever side you're on. Your own player responds instantly: your browser plays the match a moment ahead of the server and corrects itself from the server many times a second, so the server's referee decides every point. Online, replays are off during the match and pausing doesn't stop play.

**Settings** (`O` on the title or setup screen, or Back on a pad from the title): volume; the landing ring by ball, always or off; assist by ball or off, so a good player can turn the help off even on blue; shot control by direction or timing; one game, best of 3 or best of 5; and point-a-rally to 11 or traditional **English scoring** to 9, where only the server scores and at 8-all the game goes to 10; and graphics, realistic or classic. Realistic players are 3D and need WebGL; if your device can't keep up, the game eases them down by itself. Saved in your browser.

`Esc` pauses the game; `Q` from the pause screen quits to setup. `0` (zero) toggles sound.

**Sound:** every sound is a synthesised placeholder until a recording replaces it. [SOUND_BRIEF.md](SOUND_BRIEF.md) is the recording list: drop files named after each sound's id into `src/audio/sfx/` and they're used automatically.

**Pose Lab:** press `L` on the title screen to review the animation. Step through any stroke frame by frame (`↑↓`, with `Space` to play or pause and `S` for slow motion down to 0.1×), from behind, the side, above or the game camera (`V`), with onion skin (`O`), as a backhand (`B`) or left-handed (`H`). `F` runs a footwork course on the stepping system. See [ANIMATION_PLAN.md](ANIMATION_PLAN.md) and [ART_BRIEF.md](ART_BRIEF.md) for how the animation works and the stroke reference it's checked against. `RENDER=1 npx vitest run tests/render.test.ts` draws pose sheets and filmstrips of real hits into `renders/` without a browser.

## Code layout

- `src/engine/`: loop, input, camera projection, drawing helpers
- `src/game/`: the simulation (no DOM): ball physics, shot solver, referee, scoring, players, CPU, `MatchSim`
- `src/render/`: court, entities, HUD, effects
- `src/scenes/`: title, setup, match, game over

See [BACKLOG.md](BACKLOG.md) for the ticket list.

## Licence

[MIT](LICENSE): the code, sounds and artwork are free to use, change and share, as long as the copyright notice stays with them. The Burbage Squash Club name isn't part of that: put your own on the tin.
