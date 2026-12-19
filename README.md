# Back to the T

Arcade squash in the browser. Hit the front wall, pick your shot, and **get back to the T**.

## Run

```bash
npm install
npm run dev      # http://localhost:5173 (or: npx vite --port 5391)
npm test         # physics, shot solver, rules, full CPU-vs-CPU matches
npm run build    # static site in dist/ (for Cloudflare Pages)
```

## Controls

| | Player 1 | Player 2 |
|---|---|---|
| Move | `W A S D` | Arrow keys |
| Hard shot | `F` | `K` |
| Soft shot | `G` | `L` |
| Dive | `F`+`G` | `K`+`L` |

Hold a direction as you hit:

| | Neutral | Toward far side | Back | Back + far side |
|---|---|---|---|---|
| **Hard** | Drive | Cross-court drive | Boast | Boast |
| **Soft** | Drop | Cross-court drop | Lob | Cross-court lob |

Pressing a shot key **commits** the shot and starts your backswing, which your opponent can read. Press a little before the ball reaches you (up to 0.4 s); the swing fires when the ball is in the sweet spot. If you're on the T when your opponent hits, you get a split-step burst, a speed boost and extra reach. High balls can be volleyed overhead. **Dive** (both shot keys) reaches a low ball that's out of reach and digs it back as a loose lob, but it leaves you on the floor for about a second.

`Esc` pauses the game; `Q` from the pause screen quits to setup.

**Pose Lab:** press `L` on the title screen to review every shot's preparation, contact and follow-through poses. See [ART_BRIEF.md](ART_BRIEF.md) for the player art plan.

## Code layout

- `src/engine/`: loop, input, camera projection, drawing helpers
- `src/game/`: the simulation (no DOM): ball physics, shot solver, referee, scoring, players, CPU, `MatchSim`
- `src/render/`: court, entities, HUD, effects
- `src/scenes/`: title, setup, match, game over

See [BACKLOG.md](BACKLOG.md) for the ticket list.
