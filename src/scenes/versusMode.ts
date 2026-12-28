import type { Camera } from '../engine/camera';
import { button } from '../render/button';
import { roundRect, text } from '../engine/draw';
import { VIEW_W } from '../engine/view';
import { keyLabel, keysLabel } from '../game/controls';
import { shaken } from '../game/between';
import { markerCall, openingCall } from '../game/marker';
import type { GuideLevel } from '../game/ballTypes';
import { COURT, inServiceBox } from '../game/court';
import type { Player } from '../game/player';
import type { RallyResult } from '../game/referee';
import { RallyRecorder } from '../game/replay';
import { SHOT_LABEL, isServe, type ServeKind } from '../game/shots';
import type { SimEvent } from '../game/sim';
import { MatchStats } from '../game/stats';
import { drawServeBox, drawServeMeter, drawServeTarget, serveVerdict } from '../render/serveGuide';
import { drawBanner, drawHud, type Banner } from '../render/hud';
import { saveBoxMatch } from '../game/boxLeague';
import { saveWin } from '../game/ladder';
import { HONOURS, HonoursWatch, type HonourId } from '../game/honours';
import { GameOverScene } from './gameOver';
import type { MatchMode, ModeHost } from './matchMode';
import { CONFIRM_KEYS, type Scene } from './scene';

/** Middle of the call banner ("NOT UP"), px from the top. */
const BANNER_Y = 74;
/** How long the result of your serve stays up (s). */
const SERVED_SHOWN = 2.6;
/** The marker gives the score this long after the referee's call (s). */
const SCORE_AFTER = 0.9;
const OUT_OF_BOX = 'Get back in the box, or it\'s a foot fault!';
const HITSTOP = 0.045;
const HITSTOP_MIN_SPEED = 13;
const POWER_HITSTOP = 0.09;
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
  'FOOT FAULT': 'FOOT FAULT',
  'TOO SLOW': 'TOO SLOW',
  NICK: 'NICK!',
  LET: 'LET',
  STROKE: 'STROKE',
  'NO LET': 'NO LET',
};

/** A scored match: 1 player vs CPU, the club ladder, or 2 players. */
export class VersusMode implements MatchMode {
  readonly courtTop = 24;
  readonly hideHeldBall = false;
  protected banner: Banner | null = null;
  /** The serve a player here just hit: how it was timed and where it landed, shown for a moment. */
  private served: { kind: ServeKind; t: number; miss: number; right: boolean; assist: number; age: number; landed: { x: number; z: number } | null } | null = null;
  protected stats = new MatchStats();
  private recorder = new RallyRecorder();
  private stepEvents: SimEvent[] = [];
  /** The point's replay has been watched (once per point). */
  protected replayed = false;
  private bestShown = false;
  /** A nick just happened: replay it once its frame is recorded. */
  private ladderUnlocked = false;
  /** A box league match: how it leaves you. */
  private boxNews: string | null = null;
  /** Your matches count for the honours board (not two at one keyboard, nor a computer playing for you). */
  protected honours: HonoursWatch | null = null;
  private nickReplay = false;

  /** What the marker has yet to say: once it's time to serve, or a moment after the point. */
  private toSay: { text: string; serving: boolean } | null = null;
  /** Games finished when the marker last opened one. */
  private opened = 0;
  /** Who's serving, or served the rally that's just ended. */
  private serverWas: number;

  constructor(protected host: ModeHost) {
    const { match } = host.sim;
    this.serverWas = match.server;
    const { mode, rung } = host.app.settings;
    if (mode !== '2p' && host.controllers[match.scoring === 'king' ? 0 : host.you].kind !== 'cpu') this.honours = new HonoursWatch(host.you, mode === 'ladder' ? rung : null);
    if (match.scoring !== 'king') this.toSay = { text: openingCall(match), serving: true };
  }

  private markerSpeaks(): void {
    const { sim, app } = this.host;
    const s = this.toSay;
    if (!s || (s.serving ? sim.state !== 'serve' : sim.state === 'point' && sim.sincePoint < SCORE_AFTER)) return;
    this.toSay = null;
    if (app.options.marker === 'score') app.sound.say(s.text);
  }

  get guides(): GuideLevel {
    return this.host.sim.ballType.guides;
  }

  get shown(): readonly Player[] {
    return this.host.sim.players;
  }

  update(dt: number): void {
    if (this.banner) this.banner.age += dt;
    if (!this.host.online && this.host.sim.breakLeft > 0 && this.host.app.input.wasPressed(...CONFIRM_KEYS)) this.host.sim.endBreak();
    // Seen enough of the knock after the match.
    if (this.knocking && this.host.app.input.wasPressed(...CONFIRM_KEYS, ...REPLAY_KEYS)) this.host.sim.stateTimer = 0;
    if (this.served && (this.served.age += dt) > SERVED_SHOWN) this.served = null;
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

  /** They've shaken hands, and one of them is having a knock (it can be skipped, but not online). */
  private get knocking(): boolean {
    const { sim, online } = this.host;
    return !online && sim.matchOver && sim.between !== null && shaken(sim.between);
  }

  onEvent(ev: SimEvent): void {
    const { sim, effects, audio } = this.host;
    this.stats.onEvent(ev);
    this.stepEvents.push(ev);
    audio.onEvent(ev, sim.players);
    if (ev.type !== 'rallyEnd') this.honours?.onEvent(ev);
    switch (ev.type) {
      case 'strike': {
        const p = sim.players[ev.player];
        if (ev.miss !== undefined) {
          const yours = this.host.controllers[ev.player].kind === 'human' && isServe(ev.kind) ? ev.kind : null;
          if (yours && this.guides >= 2) {
            this.served = { kind: yours, t: ev.tossT ?? 0, miss: ev.miss, right: sim.referee.serveToLeft === true, assist: p.assist, age: 0, landed: null };
          } else {
            // No meter on this ball: at most a word on the timing.
            const v = yours && this.guides === 1 ? serveVerdict(yours, ev.miss) : null;
            // To the court side of the server, clear of their own labels.
            effects.float(ev.x + (p.x > COURT.width / 2 ? -0.9 : 0.9), ev.y + 0.2, ev.z, v ? v.title : SHOT_LABEL[ev.kind], v ? v.color : p.color, 18, 0.9);
          }
        } else if (ev.power) {
          effects.float(ev.x, ev.y + 0.6, ev.z, ev.volley ? 'POWER SMASH!' : 'POWER KILL!', '#ffb02e', 28, 1.1);
          effects.shake(7);
        } else {
          const label = ev.volley ? `VOLLEY ${SHOT_LABEL[ev.kind]}` : SHOT_LABEL[ev.kind];
          // Timing control: say when it was met, so the link to the shot is plain.
          const timed = this.guides >= 1 && ev.zone && ev.zone !== 'on' ? `${ev.zone.toUpperCase()}: ${label}` : label;
          effects.float(ev.x, ev.y + 0.5, ev.z, ev.zone ? timed : ev.quality >= 0.95 ? label : `${label}…`, p.color, 18, 0.8);
        }
        if (ev.speed > HITSTOP_MIN_SPEED) this.host.hitstop(ev.power ? POWER_HITSTOP : HITSTOP);
        break;
      }
      case 'ball':
        if (this.served && !this.served.landed && ev.e.surface === 'floor') this.served.landed = { x: ev.e.x, z: ev.e.z };
        break;
      case 'toss':
        this.served = null;
        if (ev.dropped) effects.float(sim.ball.x, 1.4, sim.ball.z, 'THROW IT AGAIN', '#dfe4f2', 16, 0.9);
        break;
      case 'rallyEnd': {
        // Saved on the winning point, so closing the game during the replay can't lose it.
        const { mode, rung, box } = this.host.app.settings;
        // (Not if a computer's playing for you.)
        if (ev.outcome.matchWon && mode === 'box' && this.honours) this.boxNews = saveBoxMatch(box!, ev.result.winner === 0, sim.match.gameScores);
        if (ev.outcome.matchWon && mode === 'ladder' && ev.result.winner === 0) this.ladderUnlocked = saveWin(rung);
        const winner = sim.players[ev.result.winner];
        const reign = sim.king?.records[sim.king.seats[ev.result.winner]].reign;
        this.toSay = { text: markerCall(sim.match, { ...ev, reign, served: this.serverWas }, [sim.players[0].name, sim.players[1].name]), serving: false };
        const call = CALL_TEXT[ev.result.call];
        this.celebrate(this.newHonours(ev));
        this.banner = {
          title: call,
          sub: ev.result.replay ? 'Play the point again' : this.pointLine(ev, winner),
          color: ev.result.replay ? '#ffffff' : winner.color,
          age: 0,
        };
        effects.float(ev.at.x, ev.at.y + 0.3, ev.at.z, call, '#fff', 26, 1.2);
        if (ev.result.call === 'TIN') effects.shake(12);
        if (ev.result.call === 'NICK' && !ev.outcome.matchWon) this.nickReplay = true;
        break;
      }
      case 'serveReady':
        this.serverWas = sim.match.server;
        if (sim.match.scoring !== 'king' && sim.match.gameScores.length > this.opened) {
          this.opened = sim.match.gameScores.length;
          this.toSay = { text: openingCall(sim.match), serving: true };
        }
        this.banner = null;
        this.replayed = false;
        break;
    }
  }

  protected newHonours(ev: Extract<SimEvent, { type: 'rallyEnd' }>): HonourId[] {
    return this.honours?.onEvent(ev) ?? [];
  }

  /** Your name's just gone up on the board. */
  private celebrate(ids: HonourId[]): void {
    if (!ids.length) return;
    const { effects, app } = this.host;
    const h = HONOURS.find((x) => x.id === ids[ids.length - 1])!;
    effects.float(COURT.width / 2, 0.7, 4.2, `ON THE HONOURS BOARD: ${h.title.toUpperCase()}`, '#ffd23a', 22, 2.8);
    app.sound.play('power_ready', { vol: 0.5 });
  }

  /** What the point meant, under the call. */
  protected pointLine(ev: Extract<SimEvent, { type: 'rallyEnd' }>, winner: Player): string {
    const { match } = this.host.sim;
    if (ev.outcome.matchWon) return `${winner.name} wins the match!`;
    if (ev.outcome.handOut) return `Hand out: ${winner.name} to serve`;
    if (ev.outcome.gameWon) return `Game to ${winner.name}  ·  ${match.games[0]}-${match.games[1]}`;
    if (ev.result.call === 'STROKE') return `Point to ${winner.name}: clear the ball!`;
    if (ev.result.call === 'NICK') return `Point to ${winner.name}: unreturnable!`;
    return `Point to ${winner.name}`;
  }

  /** The screen after the match. */
  protected results(): Scene {
    const { app, sim } = this.host;
    return new GameOverScene(app, sim.players, sim.match, sim.ballType, this.stats, this.ladderUnlocked, this.honours ? [...this.honours.fresh] : [], this.boxNews);
  }

  protected drawScores(ctx: CanvasRenderingContext2D): void {
    const { sim } = this.host;
    drawHud(ctx, sim.players, sim.match, sim.ballType, sim.warmth);
  }

  afterStep(): void {
    const { app, sim } = this.host;
    this.recorder.record(sim, this.stepEvents);
    this.stepEvents = [];
    this.markerSpeaks();
    if (this.nickReplay && !this.host.online && !this.replayed && sim.sincePoint > 0.5) {
      // Let the ball roll out a moment, then show it again, slowly.
      this.nickReplay = false;
      const clip = this.recorder.tail(NICK_REPLAY_SECONDS);
      if (clip) {
        this.replayed = true;
        this.host.replay(clip, NICK_REPLAY_SPEED, 'THE NICK');
      }
    }
    if (sim.matchOver && sim.stateTimer <= 0) {
      const toResults = () => app.go(this.results());
      this.recorder.finish();
      const best = this.recorder.best;
      if (!this.bestShown && best && best.shots >= BEST_RALLY_MIN_SHOTS) {
        this.bestShown = true;
        this.host.replay(best, 1, 'RALLY OF THE MATCH', `${best.shots} shots`, toResults);
      } else toResults();
    }
  }

  tPlayer(): Player | undefined {
    const { sim } = this.host;
    return sim.players.find((p) => p.recovering && p.id === sim.lastStriker);
  }

  drawFloor(ctx: CanvasRenderingContext2D, cam: Camera): void {
    const { sim, controllers } = this.host;
    const g = this.guides;
    const s = this.served;
    if (s) {
      if (g >= 3) drawServeTarget(ctx, cam, s.kind, s.right, s.landed, serveVerdict(s.kind, s.miss).color);
    } else if (g > 0 && sim.state === 'serve' && controllers[sim.match.server].kind === 'human') {
      const server = sim.players[sim.match.server];
      const right = sim.match.box[server.id] === 'R';
      if (g >= 2 || !inServiceBox(server.x, server.z, right)) drawServeBox(ctx, cam, server, right);
      if (g >= 3 && sim.toss !== null) drawServeTarget(ctx, cam, sim.tossKind, right, null, '#ffffff');
    }
  }

  drawHud(ctx: CanvasRenderingContext2D, time: number): void {
    const { sim } = this.host;
    this.drawScores(ctx);
    if (sim.state === 'serve' && this.guides > 0) this.drawServePrompt(ctx, time);
    const s = this.served;
    if (s) drawServeMeter(ctx, this.host.cam, s.right, s.kind, s.t, s.assist, { miss: s.miss }, Math.min(1, (SERVED_SHOWN - s.age) / 0.3));
    if (this.banner) {
      // Up on the front wall, between the scores, clear of the players.
      drawBanner(ctx, this.banner, BANNER_Y);
      const inp = this.host.app.input;
      if (this.knocking) {
        if (inp.touch) button(ctx, inp, VIEW_W / 2 - 100, BANNER_Y + 52, 200, 48, 'CARRY ON', 'Enter', { size: 20 });
        else {
          roundRect(ctx, VIEW_W / 2 - 75, BANNER_Y + 50, 150, 24, 8, 'rgba(10,14,26,0.78)');
          text(ctx, 'ENTER: carry on', VIEW_W / 2, BANNER_Y + 62, { size: 14, color: '#dfe4f2', shadow: true, weight: '600' });
        }
      }
      if (sim.breakLeft > 0) {
        this.drawBreak(ctx);
        return;
      }
      if (!this.host.online && sim.state === 'point' && !sim.matchOver && !this.replayed) {
        if (inp.touch) {
          button(ctx, inp, VIEW_W / 2 - 100, BANNER_Y + 52, 200, 48, 'REPLAY', 'KeyR', { size: 20 });
          return;
        }
        roundRect(ctx, VIEW_W / 2 - 75, BANNER_Y + 50, 150, 24, 8, 'rgba(10,14,26,0.78)');
        text(ctx, 'R / Back: replay', VIEW_W / 2, BANNER_Y + 62, { size: 14, color: '#dfe4f2', shadow: true, weight: '600' });
      }
    }
  }

  /** Between games: how they've gone, and how long until the next. */
  private drawBreak(ctx: CanvasRenderingContext2D): void {
    const { sim, online, app } = this.host;
    const { match } = sim;
    const inp = app.input;
    const y = BANNER_Y + 52;
    roundRect(ctx, VIEW_W / 2 - 220, y, 440, online || inp.touch ? 44 : 64, 12, 'rgba(10,14,26,0.85)');
    const w = 74;
    match.gameScores.forEach(([a, b], i) => {
      const x = VIEW_W / 2 - 200 + w / 2 + i * w;
      text(ctx, `${a}-${b}`, x, y + 22, { size: 19, weight: '800', color: sim.players[a > b ? 0 : 1].color });
    });
    text(ctx, `next game in ${Math.ceil(sim.breakLeft)}`, VIEW_W / 2 + 200, y + 22, { size: 15, align: 'right', color: '#dfe4f2', weight: '600' });
    if (online) return;
    if (inp.touch) {
      button(ctx, inp, VIEW_W / 2 - 210, y + 52, 200, 48, 'PLAY ON', 'Enter', { size: 20 });
      if (!this.replayed) button(ctx, inp, VIEW_W / 2 + 10, y + 52, 200, 48, 'REPLAY', 'KeyR', { size: 20 });
    } else text(ctx, `ENTER: play on${this.replayed ? '' : '   ·   R / Back: replay'}`, VIEW_W / 2, y + 49, { size: 13, color: '#9aa4bf', weight: '600' });
  }

  private promptLine(ctx: CanvasRenderingContext2D, line: string, color: string): void {
    roundRect(ctx, VIEW_W / 2 - 200, 74, 400, 38, 10, 'rgba(10,14,26,0.85)');
    text(ctx, line, VIEW_W / 2, 93, { size: 18, color });
  }

  private drawServePrompt(ctx: CanvasRenderingContext2D, time: number): void {
    const { sim, controllers, app } = this.host;
    const server = sim.players[sim.match.server];
    const b = controllers[server.id].bindings?.();
    if (!b) return;
    const [hard, soft, down] = [keysLabel(b.hard), keysLabel(b.soft), keyLabel(b.down)];
    const right = sim.match.box[server.id] === 'R';
    const up = sim.toss !== null;
    const out = !inServiceBox(server.x, server.z, right);
    if (this.guides === 1) {
      // Just whose serve it is, and a warning when they've strayed.
      if (!up || out) this.promptLine(ctx, out ? OUT_OF_BOX : `${server.name} to serve`, out ? '#ff5d5d' : '#ffffff');
      return;
    }
    if (sim.toss !== null) drawServeMeter(ctx, this.host.cam, right, sim.tossKind, sim.toss, server.assist, null);
    const pad = b.pad >= 0 && app.input.padConnected(b.pad);
    // On a plate: the wall behind is white.
    const title = out ? OUT_OF_BOX : up ? 'Tap again when the needle is in the GREEN' : `${server.name} to serve: tap to pick a serve`;
    roundRect(ctx, VIEW_W / 2 - 290, 74, 580, up ? 38 : pad ? 104 : 82, 10, 'rgba(10,14,26,0.85)');
    text(ctx, title, VIEW_W / 2, 93, { size: 18, color: out ? '#ff5d5d' : up ? '#46d98a' : '#ffffff', alpha: up || out ? 1 : 0.8 + 0.2 * Math.sin(time * 5) });
    if (up) return;
    if (b.touch) {
      [['LOB', 'tap SOFT'], ['HARD SERVE', 'tap HARD'], ['CORNER', 'pull back + tap']].forEach(([name, how], i) => {
        const x = VIEW_W / 2 + (i - 1) * 190;
        text(ctx, name, x, 118, { size: 19, color: '#ffd23a', weight: '800' });
        text(ctx, how, x, 142, { size: 18, color: '#dfe4f2', weight: '600' });
      });
      return;
    }
    const picks = [[soft, 'LOB', 'high and safe'], [hard, 'HARD', 'fast, can fault'], [`${down} + either`, 'CORNER', 'tricky, can fault']];
    picks.forEach(([key, name, what], i) => {
      const x = VIEW_W / 2 + (i - 1) * 185;
      text(ctx, `${key}   ${name}`, x, 118, { size: 16, color: '#ffd23a', weight: '800' });
      text(ctx, what, x, 140, { size: 13, color: '#dfe4f2', weight: '600' });
    });
    if (pad) text(ctx, 'Gamepad:  Y/△ lob   ·   X/□ hard   ·   stick down + either: corner', VIEW_W / 2, 163, { size: 13, color: '#9aa4bf', weight: '600' });
  }
}
