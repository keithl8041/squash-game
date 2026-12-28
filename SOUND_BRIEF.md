# Sound Recording List

Every sound in the game has a **synthesised placeholder** right now. To replace one, record it, trim it, name the file after its **id** below and drop it into `src/audio/sfx/`. The game picks it up automatically (restart `npm run dev` if it was already running). No code changes are needed.

- One take: `tin.ogg`
- Several takes, so the game varies them and repeats don't sound robotic: `tin.ogg`, `tin-2.ogg`, `tin-3.ogg`…
- Anything without a file keeps using its placeholder, so you can replace sounds one at a time.

The master list lives in `src/audio/sounds.ts`. A test checks that this brief covers every id in it.

---

## The list

**Takes** = how many different recordings to aim for. More is better for anything heard every few seconds.

### Racket (ball on strings)
| id | What to record | Takes |
|---|---|---|
| `racket_hard` | Hard hit: drive, boast, hard serve. A sharp "crack". | 8 |
| `racket_soft` | Soft touch: drop shot. A short, muted "tock". | 6 |
| `racket_lob` | Open-faced lift: lob, lob serve. A brushed "pock". | 6 |
| `racket_volley` | Overhead volley, punched, ball above head height. | 4 |
| `power_ready` | Power kill fully charged: a quick rising shimmer. | 1 |
| `power_hit` | Power kill: a deep thump under the racket crack. | 3 |
| `racket_whiff` | Swing and miss: racket swishing through air, no ball. | 4 |

### The club
| id | What to record | Takes |
|---|---|---|
| `coin` | A coin dropping into the light meter, then the dial being turned. | 2 |
| `lights_clunk` | The lights going off: the heavy clunk of the relay in the meter. | 2 |
| `knock_glass` | Three raps of a knuckle on the glass, from outside the court. | 2 |

### Ball on the court
| id | What to record | Takes |
|---|---|---|
| `wall_front` | Ball into the front wall: the hollow "thock". Record from mid-court. | 8 |
| `wall_side` | Ball glancing off a side wall. | 6 |
| `wall_glass` | Ball into the glass back wall, if your court has one (otherwise a plaster back wall is fine). | 4 |
| `floor_bounce` | Ball bouncing on the wooden floor. Drop it from waist height and from head height. | 8 |
| `tin` | Ball hitting the tin: the loud metallic clang. Hit it at different speeds. | 4 |
| `nick` | Ball dying in the nick: roll or throw it hard into the join of side wall and floor so it doesn't bounce. A dead "thup", then a short roll. | 3 |

### Feet and body
| id | What to record | Takes |
|---|---|---|
| `shoe_squeak` | Shoe squeak on a sharp stop or change of direction. | 8 |
| `shoe_burst` | Split-step: a little hop on the T, landing on both feet, then pushing off hard. | 4 |
| `shoe_lunge` | A big lunge: heel plant and a long skid. | 4 |
| `dive_thud` | Body landing on the floor, as in a dive. Knees or hip onto the wood; a padded bag dropped on the floor also works. | 3 |

### Referee
The placeholder for these is the browser's text-to-speech voice. A real voice is much better: neutral, clear, not shouted.
| id | What to record | Takes |
|---|---|---|
| `call_tin` | "Tin." | 1 |
| `call_down` | "Down." | 1 |
| `call_out` | "Out." | 1 |
| `call_not_up` | "Not up." | 1 |
| `call_fault` | "Fault." | 1 |
| `call_let` | "Yes let." | 1 |
| `call_stroke` | "Stroke." | 1 |
| `call_no_let` | "No let." | 1 |

### Crowd and game
| id | What to record | Takes |
|---|---|---|
| `applause` | Small club crowd applauding a long rally, 2–3 s. A few friends clapping in the gallery is perfect. | 3 |
| `point_won` | Short positive sting when a point ends (or keep the placeholder). | 1 |
| `match_won` | Longer win sting or cheer at the end of the match. | 1 |
| `ui_move` | Menu cursor move: a soft tick. | 1 |
| `ui_select` | Menu confirm: a brighter click. | 1 |
| `ui_back` | Menu back: a lower click. | 1 |

**Optional extra (not wired in yet):** 30 s of the empty court's room tone, and a loud **hand clap** in the middle of the court. The clap's echo can become the game's reverb, so every sound feels like your court.

---

## Recording tips
- **Phone is fine.** Use a recorder app that lets you turn off automatic gain or "voice enhancement". Hold the phone about 1 m from the action, and closer (30 cm) for racket hits.
- **Quiet court.** No music, no squeaks from the next court, no air-con if you can avoid it.
- **Leave a second of silence** between takes; it makes trimming easy.
- **Record dry.** The game adds the court's echo itself. Don't add reverb, and get as close as you can so the recording itself carries little echo. The exceptions are `applause` and the clap.
- **Two balls.** If you can, do the ball sounds with a lively ball (blue or red) and the double yellow as well. The game currently fakes the difference by pitch and volume.

## Preparing the files
Use **Audacity** (free, audacityteam.org):
1. Import the recording and select one take.
2. Trim so the sound starts within about 5 ms of the selection start. Leave the natural tail, but cut it once it's silent.
3. **Effect → Normalize** to −1 dB peak.
4. **Tracks → Mix → Mix Stereo Down to Mono.**
5. **File → Export → Export as OGG** (quality 5 is plenty), named exactly as the id: `racket_hard-3.ogg`.

OGG, MP3, WAV, M4A and WebM all work. Prefer OGG or MP3 to keep the download small: the whole set should come to under 1 MB.

## How the game uses them
- **Loudness and pitch follow the action:** a 25 m/s drive plays louder and brighter than a soft drop.
- **Placed on court:** sounds pan left/right with the ball, and get quieter and duller toward the front wall.
- **One shared reverb** so everything sounds like the same room.
- **Ball level:** the double yellow plays deader (quieter, lower) than the blue.
- **Triggers:** racket on every strike; wall/floor/tin on every ball contact; squeaks on hard stops and changes of direction; a split-step sound on the burst off the T; whiffs; dive thuds; a referee call when a rally ends; applause after rallies of 10+ shots.
- `0` (zero) toggles sound on and off.
