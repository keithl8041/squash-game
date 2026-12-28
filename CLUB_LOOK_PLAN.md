# Club look plan

Make the club around the court feel like the one in Keith's photos and videos of 28 December 2026. Inspired by it, not a copy. See Progress at the end.

## Ground rules
- **Looks only.** No change to the court's size, the ball or how anyone plays.
- **The court stays the brightest thing on screen.** Every colour from the photos gets darkened to suit, as the club's colours are now.
- **Invent the details.** No real names from the honours boards, no posters, notices, sponsors or other clubs' names. The club is still Burbage Squash Club, plum and yellow tin included.
- **No photos or video in the game or the repo.** They're for reference. Bystanders in them stay out altogether.
- **Speed.** Fixed things go in the building layer that's painted once. The moving parts cost about 0.9 ms a frame today; aim to stay within 0.2 ms of that.

## What the club has, and what to do with it

| In the photos | In the game now | Change |
|---|---|---|
| Pitched white ceiling, dark timber beams | Flat, dark ceiling | Sloping beams above the bar and Court 2 |
| Mustard and teal drum lampshades on long flexes | Three small cone lamps | Drum shades in both colours at mixed heights, each with a soft glow |
| Tub chairs in teal, slate and mustard, pale wooden legs | Thin wooden chairs | Tub chairs at the table, and two empty ones by the glass |
| Seafoam-green bar with a skyline painted along the front, wooden top | Brown panelled bar | Green front, wooden top, and a made-up rooftop skyline |
| Chrome stools with black seats | None | Three or four stools at the bar |
| Chalkboards over the bar | None | One, with opening hours and a joke or two of our own |
| Big windows on to a sunny playing field, navy curtains | Street at dusk | Curtains first. A daytime field is a separate choice (below) |
| Long wooden honours boards high on the wall | One small board | Add two high up, with lines of gold too small to read. The working one stays put |
| White-framed viewing window, with a small court number above | Court 2 in a grey frame | White frame with uprights and a small number plate |
| Painted brick, grey carpet with a blue strip by the glass | Plain wall and carpet | Faint brickwork, and a blue strip beside the court |
| Pool table by the windows, wall clock | Pool table already there | Add a clock that shows the real time |

**On court:** paler maple in narrow strips and slightly deeper red lines. The real side walls are solid white; keep ours glass, or the club disappears.

## Alex
**Who:** taken to be the player in the white shirt and headband, who serves in most of the clips. The other player wears blue.

**Look:** a stylised character, not a scan of anyone's face.
- Strong build, short dark hair, white headband
- White shirt, black shorts, bright blue shoes, black wristband
- Black and yellow racquet

All of it exists already except the wristband and a fixed kit. Shirts currently take the player's scoreboard colour, so that needs an optional kit for named characters, with the scoreboard colour kept on the headband or sleeve trim so you can still tell who's who.

**The serve** (`PXL_20261228_110620438.LS.mp4`, from the right-hand box):
1. Side-on, feet wide, racquet up in front.
2. The racquet drops back and low as the other arm reaches out, palm up.
3. A small throw, not much above head height.
4. A low-to-high swing, hitting the ball out to the side about 0.4 s after letting go.
5. Finishes high, then straight off to the T.

That's close to the game's lob serve (`src/render/clips.ts`). Use it to improve that animation for everyone, then give Alex the lob serve as a favourite. Keep the game's higher throw: players need it to time the hit.

**Where they turn up:** as a named opponent for a one-off match, and in the bar at other times. Not on the ladder, because a new rung would shift the progress people have saved.

## Order of work

| Step | What | Size | Mainly in |
|---|---|---|---|
| 1 | **Colours and bar:** green bar, skyline, stools, chalkboard, lampshades | Medium | `paintBar`, `barCounter`, `barLamps` |
| 2 | **Building:** beams, brick, curtains, honours boards, Court 2 frame, blue carpet strip, clock | Medium | `paintBuilding`, `paintHonours`, `paintCourtTwo` |
| 3 | **Furniture:** tub chairs. Check that people sit in them properly | Small | `chair` |
| 4 | **Court:** maple floor and line colour, in both the 3D and flat versions | Small | `courtRenderer.ts`, `figure/` |
| 5 | **Alex:** kit, wristband, one-off opponent, seat in the bar | Medium | `looks.ts`, `outfit.ts`, `figure/` |
| 6 | **Lob serve** from the footage | Medium | `clips.ts` |

Functions named above are in `src/render/clubhouse.ts` unless it says otherwise.

**Each step is done when:** before and after pictures are side by side, the ball is still easy to follow against it, the frame time is within budget (checked on a phone with `#fps`), and all tests pass.

## Decided (Keith, 2026-12-28)
1. Alex is the one in the white shirt and headband, and is happy to be in the game.
2. It stays dusk for now.
3. Steps 1 and 2 first.

## Progress
- **Steps 1 and 2: built, 2026-12-28.** Two changes from the plan: the roof is out of view in a match, so the timber went on the front of the gallery and a post and brace by the window; and the bar has three lamps, two teal and one mustard. Costs about 0.05 ms more a frame (0.97 to 1.01 ms, headless Chrome, classic people). Not yet checked on a phone.
- **Steps 5 and 6: built, 2026-12-28.** Alex is picked on the opponent card in 1 Player setup (`GUESTS` in `ladder.ts`), and is as good as the ball chosen. The kit is fixed, with the scoreboard colour as trim. When not playing, Alex watches from the gallery instead of the bar, where they're easier to spot. The new lob serve is for everyone; its timing is unchanged. Not yet checked on a phone.
- **Step 4: built, 2026-12-28.** Pale maple with light and dark boards and deeper red lines, in both styles, and Court 2 to match. The landing marker, ball trail and T ring are stronger so they show on it. The classic court is now painted once and kept: 0.94 to 0.13 ms a frame. Not yet checked on a phone.
- **Step 3: built, 2026-12-28.** Teal and mustard tub chairs at the table, and an empty mustard and slate pair by the right-hand glass. The drinkers get up through the open front. Costs about 0.13 ms a frame. Not yet checked on a phone. Christmas decorations were dropped (Keith, 2026-12-28).
