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

Hold a direction as you hit:

| | Neutral | Toward far side | Back | Back + far side |
|---|---|---|---|---|
| **Hard** | Drive | Cross-court drive | Boast | Boast |
| **Soft** | Drop | Cross-court drop | Lob | Cross-court lob |

Press a shot key just before the ball reaches you. The swing fires automatically when the ball is in the sweet spot. If you're on the T when your opponent hits, you get a speed and reach boost.

`Esc` pauses the game; `Q` from the pause screen quits to setup.

## Code layout

- `src/engine/`: loop, input, camera projection, drawing helpers
- `src/game/`: the simulation (no DOM): ball physics, shot solver, referee, scoring, players, CPU, `MatchSim`
- `src/render/`: court, entities, HUD, effects
- `src/scenes/`: title, setup, match, game over

See [BACKLOG.md](BACKLOG.md) for the ticket list.
