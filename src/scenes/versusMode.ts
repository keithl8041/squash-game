import { roundRect, text } from '../engine/draw';
import { VIEW_W } from '../engine/view';
import { keyLabel, keysLabel } from '../game/controls';
import type { Player } from '../game/player';
import type { RallyResult } from '../game/referee';
import { RallyRecorder } from '../game/replay';
import { SHOT_LABEL } from '../game/shots';
import type { SimEvent } from '../game/sim';
import { MatchStats } from '../game/stats';
import { drawBanner, drawHud, type Banner } from '../render/hud';
import { GameOverScene } from './gameOver';
import type { MatchMode, ModeHost } from './matchMode';

/** Middle of the call banner ("NOT UP"), px from the top. */
const BANNER_Y = 74;
const HITSTOP = 0.045;
const HITSTOP_MIN_SPEED = 13;
/** Point replay: the last this-many seconds, at this speed. */
const REPLAY_SECONDS = 4;
const REPLAY_SPEED = 0.45;
/** A nick replays itself: the last this-many seconds, slower still. */
const NICK_REPLAY_SECONDS = 2.5;
const NICK_REPLAY_SPEED = 0.3;
/** The rally of the match is shown if it had at least this many shots. */
const BEST_RALLY_MIN_SHOTS = 6;
export const REPLAY_KEYS = ['KeyR', 'PadBack'];

const CALL_TEXT: Record<RallyResult['call'], string> = {
  TIN: 'TIN!',
  DOWN: 'DOWN',
  OUT: 'OUT!',
  'NOT UP': 'NOT UP',
  FAULT: 'FAULT',
  NICK: 'NICK!',
  LET: 'LET',
  STROKE: 'STROKE',
  'NO LET': 'NO LET',
};

/** A scored match: 1 player vs CPU, the club ladder, or 2 players. */
export class VersusMode implements MatchMode {
  readonly courtTop = 24;
  readonly hideHeldBall = false;
  private banner: Banner | null = null;
  private stats = new MatchStats();
  private recorder = new RallyRecorder();
  private stepEvents: SimEvent[] = [];
  /** The point's replay has been watched (once per point). */
  private replayed = false;
  private bestShown = false;
  /** A nick just happened: replay it once its frame is recorded. */
  private nickReplay = false;

  constructor(private host: ModeHost) {}

  get shown(): readonly Player[] {
    return this.host.sim.players;
  }

  update(dt: number): void {
    if (this.banner) this.banner.age += dt;
    const { sim, app } = this.host;
    if (!this.host.online && sim.state === 'point' && !sim.matchOver && !this.replayed && app.input.wasPressed(...REPLAY_KEYS)) {
      const clip = this.recorder.tail(REPLAY_SECONDS);
      if (clip) {
        // One replay per point: this one replaces the automatic nick replay.
        this.replayed = true;
        this.nickReplay = false;
        this.host.replay(clip, REPLAY_SPEED, 'REPLAY');
      }
    }
  }

  onEvent(ev: SimEvent): void {
    const { sim, effects, audio } = this.host;
    this.stats.onEvent(ev);
    this.stepEvents.push(ev);
    audio.onEvent(ev, sim.players);
    switch (ev.type) {
      case 'strike': {
        const p = sim.players[ev.player];
        const label = ev.volley ? `VOLLEY ${SHOT_LABEL[ev.kind]}` : SHOT_LABEL[ev.kind];
        effects.float(ev.x, ev.y + 0.5, ev.z, ev.quality >= 0.95 ? label : `${label}…`, p.color, 18, 0.8);
        if (ev.speed > HITSTOP_MIN_SPEED) this.host.hitstop(HITSTOP);
        break;
      }
      case 'rallyEnd': {
        const winner = sim.players[ev.result.winner];
        const call = CALL_TEXT[ev.result.call];
        this.banner = {
          title: call,
          sub: ev.result.replay
            ? 'Play the point again'
            : ev.outcome.matchWon
              ? `${winner.name} wins the match!`
              : ev.outcome.handOut
                ? `Hand out: ${winner.name} to serve`
                : ev.outcome.gameWon
                  ? `Game to ${winner.name}  ·  ${sim.match.games[0]}-${sim.match.games[1]}`
              : ev.result.call === 'STROKE'
                ? `Point to ${winner.name}: clear the ball!`
                : ev.result.call === 'NICK'
                  ? `Point to ${winner.name}: unreturnable!`
                  : `Point to ${winner.name}`,
          color: ev.result.replay ? '#ffffff' : winner.color,
          age: 0,
        };
        effects.float(ev.at.x, ev.at.y + 0.3, ev.at.z, call, '#fff', 26, 1.2);
        if (ev.result.call === 'TIN') effects.shake(12);
        if (ev.result.call === 'NICK' && !ev.outcome.matchWon) this.nickReplay = true;
        break;
      }
      case 'serveReady':
        this.banner = null;
        this.replayed = false;
        break;
    }
  }

  afterStep(): void {
    const { app, sim } = this.host;
    this.recorder.record(sim, this.stepEvents);
    this.stepEvents = [];
    if (this.nickReplay && !this.host.online && !this.replayed && sim.state === 'point' && sim.stateTimer < 1.2) {
      // Let the ball roll out a moment, then show it again, slowly.
      this.nickReplay = false;
      const clip = this.recorder.tail(NICK_REPLAY_SECONDS);
      if (clip) {
        this.replayed = true;
        this.host.replay(clip, NICK_REPLAY_SPEED, 'THE NICK');
      }
    }
    if (sim.matchOver && sim.stateTimer <= 0) {
      const toResults = () => app.go(new GameOverScene(app, sim.players, sim.match, sim.ballType, this.stats));
      this.recorder.finish();
      const best = this.recorder.best;
      if (!this.bestShown && best && best.shots >= BEST_RALLY_MIN_SHOTS) {
        this.bestShown = true;
        this.host.replay(best, 1, `RALLY OF THE MATCH  ·  ${best.shots} shots`, toResults);
      } else toResults();
    }
  }

  tPlayer(): Player | undefined {
    const { sim } = this.host;
    return sim.players.find((p) => p.recovering && p.id === sim.lastStriker);
  }

  drawFloor(): void {}

  drawHud(ctx: CanvasRenderingContext2D, time: number): void {
    const { sim } = this.host;
    drawHud(ctx, sim.players, sim.match, sim.ballType, sim.warmth);
    if (sim.state === 'serve') this.drawServePrompt(ctx, time);
    if (this.banner) {
      // Up on the front wall, between the scores, clear of the players.
      drawBanner(ctx, this.banner, BANNER_Y);
      if (!this.host.online && sim.state === 'point' && !sim.matchOver && !this.replayed) {
        roundRect(ctx, VIEW_W / 2 - 75, BANNER_Y + 50, 150, 24, 8, 'rgba(10,14,26,0.78)');
        text(ctx, 'R / Back: replay', VIEW_W / 2, BANNER_Y + 62, { size: 14, color: '#dfe4f2', shadow: true, weight: '600' });
      }
    }
  }

  private drawServePrompt(ctx: CanvasRenderingContext2D, time: number): void {
    const { sim, controllers, app } = this.host;
    const server = sim.players[sim.match.server];
    const b = controllers[server.id].bindings?.();
    if (!b || server.anim) return;
    const a = 0.6 + 0.4 * Math.sin(time * 5);
    const pad = b.pad >= 0 && app.input.padConnected(b.pad);
    // On a plate: the wall behind is white.
    roundRect(ctx, VIEW_W / 2 - 270, 74, 540, pad ? 82 : 60, 10, 'rgba(10,14,26,0.78)');
    text(ctx, `${server.name} to serve`, VIEW_W / 2, 92, { size: 18, color: server.color, shadow: true, alpha: a });
    const opts = `${keysLabel(b.soft)} lob (safe)   ·   ${keysLabel(b.hard)} hard (risky)   ·   ${keyLabel(b.down)} + either: corner (tricky)`;
    text(ctx, opts, VIEW_W / 2, 118, { size: 15, color: '#fff', shadow: true, weight: '600' });
    if (pad) {
      text(ctx, 'Gamepad:  Y/△ lob   ·   X/□ hard   ·   stick down + either: corner', VIEW_W / 2, 140, { size: 13, color: '#dfe4f2', shadow: true, weight: '600' });
    }
  }
}
