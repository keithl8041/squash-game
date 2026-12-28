import { Camera } from '../engine/camera';
import { button } from '../render/button';
import { ellipse, roundRect, text } from '../engine/draw';
import { mulberry32, type SeededRng } from '../engine/math';
import { VIEW_H, VIEW_W } from '../engine/view';
import { BALL_TYPES } from '../game/ballTypes';
import type { BallEvent } from '../game/ball';
import { knockContact } from '../game/between';
import { CpuControl, HumanControl, IdleControl, RemoteControl, stepWith, type Controller } from '../game/controllers';
import { distToT } from '../game/court';
import { DRILLS, DrillRunner } from '../game/drills';
import { kingName } from '../game/king';
import { TutorialRunner } from '../game/tutorial';
import { BOX_BALL, boxSkill, loadLeague, memberCalled, opponentIn, yourBox } from '../game/boxLeague';
import { GUESTS, LADDER, rungSkill } from '../game/ladder';
import { Match } from '../game/match';
import { ReplayPlayer, type Clip } from '../game/replay';
import type { Ball } from '../game/ball';
import { PLAYER, type Player } from '../game/player';
import { MatchSim, type SimEvent } from '../game/sim';
import type { OnlineSession } from '../net/session';
import type { RoomConnection } from '../net/socket';
import { drawBackGlass, drawBackdrop, drawCourt, drawGloom } from '../render/courtRenderer';
import { Clubhouse } from '../render/clubhouse';
import { drawReplayR } from '../render/replayR';
import { drawWipe } from '../render/wipe';
import { drawTimingGuide } from '../render/timingGuide';
import { drawWallTitle } from '../render/wallTitle';
import { memberAt, newOpponents } from '../render/looks';
import { loadOutfit } from '../render/outfit';
import { racquetAgainst } from '../render/racquet';
import { CourtWear } from '../render/wear';
import { Effects } from '../render/effects';
import { predictContact } from '../render/contact';
import { drawBall, drawLandingMarker, drawPlayer, drawShadows, drawTArrow, drawTrail, hidesBall, readyPlayers, type PlayerView } from '../render/entityRenderer';
import { KingMode } from './kingMode';
import { KnockMode } from './knockMode';
import { DrillMode } from './drillMode';
import { MatchAudio } from './matchAudio';
import type { MatchMode, ModeHost } from './matchMode';
import { BACK_KEYS, CONFIRM_KEYS, PLAYER_COLORS, type App, type Scene } from './scene';
import { NO_INTENT, bindingsOf, padSlots } from '../game/controls';
import { KING_CHAT, QUICK_CHAT } from '../net/protocol';
import { ChallengeDesk, type ChallengeMatch } from './challenge';
import { VoiceChat } from '../net/voice';
import { ONLINE_ERRORS, OnlineScene } from './online';
import { SetupScene } from './setup';
import { WarmUpMode } from './warmUpMode';
import { CourtLights } from './courtLights';
import { NextOn } from './nextOn';
import { TutorialMode } from './tutorialMode';
import { REPLAY_KEYS, VersusMode } from './versusMode';

const TRAIL_LEN = 10;
/** Show the landing marker only for balls above playable height. */
const LANDING_HINT_MIN_Y = 1.8;

interface Setup {
  sim: MatchSim;
  controllers: [Controller, Controller];
  drill?: DrillRunner;
  tutorial?: TutorialRunner;
  /** A match between players here: it can start with a warm-up. */
  versus?: boolean;
}

/** Builds the sim and decides who controls each player, from the setup screen's choices. */
/** A human player on the device they chose (`player` picks the device; the pad slot follows the choices). */
function human(app: App, player: 0 | 1, label: string, twoPlayer: boolean): HumanControl {
  // Read the choice every step: player 1 can switch to the pad they've just picked up.
  return new HumanControl(app.input, () => {
    const devices = app.settings.devices;
    return bindingsOf(devices[player], twoPlayer ? padSlots(devices)[player] : 0);
  }, label);
}

/** Into whatever they've picked. The other one swaps racquets if it's the same as theirs. */
function dress(p: Player, player: 0 | 1, other?: Player): void {
  p.outfit = loadOutfit(player) ?? undefined;
  if (p.outfit && other && !other.outfit) other.racquet = racquetAgainst(other.name, other.who, p.outfit.racquet);
}

/** Whether the last CPU was left-handed, in case you want a rematch. */
let wasLefty = false;

/** `rematch`: the same person again, not whoever's next about. */
function setUp(app: App, rng: SeededRng, rematch: boolean): Setup {
  const s = app.settings;
  const league = s.mode === 'box' ? loadLeague() : null;
  if (league) s.box = opponentIn(league, s.box);
  const box = league ? yourBox(league) : 0;
  const rung = league ? memberCalled(s.box!)! : s.mode === 'ladder' ? LADDER[s.rung] : null;
  // Taken up a challenge from the King's court: that member, on the ball you've chosen.
  const member = s.member !== undefined ? LADDER[s.member] : s.mode === '1p' ? GUESTS.find((g) => g.short === s.guest) ?? null : null;
  const ballType = BALL_TYPES[league ? BOX_BALL[box] : rung ? rung.ballIndex : s.ballIndex];
  const skill = league ? boxSkill(rung!, box) : rung ? rungSkill(rung) : ballType.cpu;
  const solo = s.mode === 'drills' || s.mode === 'tutorial';
  const names: [string, string] = ['PLAYER 1', solo ? 'FEEDER' : s.mode === '2p' ? 'PLAYER 2' : (rung ?? member)?.short ?? 'CPU'];
  if (!rematch) newOpponents();
  const o = app.options;
  const match = new Match(o.gamesToWin, o.scoring);
  const sim = new MatchSim(ballType, names, PLAYER_COLORS, [1, s.mode === '2p' || solo ? 1 : skill.aimError], rng, match);
  if (names[1] === 'CPU') sim.players[1].manner = memberAt(1);
  sim.players[0].lefty = s.lefty[0];
  sim.players[1].lefty = s.mode === '2p' && s.lefty[1];
  if (s.mode === '2p') dress(sim.players[1], 1, sim.players[0]);
  dress(sim.players[0], 0, sim.players[1]);
  const humansOff = (controllers: [Controller, Controller]) => {
    // Assist off: no help for the human players (a CPU keeps its tuning).
    if (o.assist === 'off') controllers.forEach((c, i) => c.kind === 'human' && (sim.players[i].assist = 0));
    if (o.shotControl === 'timing') controllers.forEach((c, i) => c.kind === 'human' && (sim.players[i].timed = true));
    return controllers;
  };

  if (s.mode === 'tutorial') {
    const p1 = human(app, 0, 'P1', false);
    const tutorial = new TutorialRunner(sim, () => p1.bindings());
    return { sim, controllers: humansOff([p1, new IdleControl()]), tutorial };
  }
  if (s.mode === 'drills') {
    const drill = new DrillRunner(DRILLS[s.drill], sim, Date.now() & 0xffff);
    return { sim, controllers: humansOff([human(app, 0, 'P1', false), new IdleControl()]), drill };
  }
  if (s.mode === '2p') {
    return { sim, controllers: humansOff([human(app, 0, 'P1', true), human(app, 1, 'P2', true)]), versus: true };
  }
  // `?demo`: the CPU plays player 1 too (for watching on a phone).
  const demo = typeof location !== 'undefined' && new URLSearchParams(location.search).has('demo');
  const p1 = demo ? new CpuControl(sim, 0, BALL_TYPES[3].cpu, rng, undefined, 'P1') : human(app, 0, 'P1', false);
  // About one CPU in eight plays left-handed, and one member always does.
  if (!rematch) wasLefty = (rng() < 0.125 && !GUESTS.some((g) => g.short === names[1])) || rung?.short === 'LEFTY';
  sim.players[1].lefty = wasLefty;
  return { sim, controllers: humansOff([p1, new CpuControl(sim, 1, skill, rng, (rung ?? member)?.style, GUESTS.some((g) => g.short === names[1]) ? names[1] : undefined)]), versus: true };
}

/** Gets to most things and hits it back tidily, whatever the ball. */
const STEADY = { reaction: 0.15, speed: 0.95, posError: 0.35, aimError: 1.2, shotSense: 0, disguise: 0 };

/** A knock-about with a club member: steady, friendly hitting on this ball. */
function knockSetup(app: App, ballIndex: number, rng: SeededRng): Setup {
  const ballType = BALL_TYPES[ballIndex];
  const skill = { ...ballType.cpu, ...STEADY };
  newOpponents();
  const sim = new MatchSim(ballType, ['YOU', 'CPU'], PLAYER_COLORS, [1, skill.aimError], rng);
  const you = sim.players[0];
  you.lefty = app.settings.lefty[0];
  dress(you, 0, sim.players[1]);
  you.timed = app.options.shotControl === 'timing';
  if (app.options.assist === 'off') you.assist = 0;
  // Keeps it going rather than going for winners.
  const partner = new CpuControl(sim, 1, skill, rng, { shots: { drop: 0.15, crossDrop: 0.1, boast: 0.15, kill: 0.1, crossKill: 0.1 } }, 'CLUBMATE');
  return { sim, controllers: [human(app, 0, 'YOU', false), partner] };
}

/** An online match in progress: the predicting session and its connection. */
export interface OnlineLink {
  session: OnlineSession;
  socket: RoomConnection;
  /** Where you go afterwards, if it isn't the online menu (why, if it wasn't your idea). */
  onQuit?: (reason?: 'left' | 'closed' | 'away') => void;
  /** King of the Court: a challenge has been taken up. */
  onMatch?: (m: ChallengeMatch) => void;
}

/** After the opponent leaves (or the connection drops), back to the lobby after this long. */
const LEFT_DELAY = 2.5;
/** Online: how long the match opens with "opponent found" (you may have been mid-rally in a knock-about). */
const FOUND_SHOWN = 2.5;
/** Quick chat: the menu closes by itself after this long. Picks: keys 1–4, or pad X / Y / A / B. */
const CHAT_OPEN = 3;
const CHAT_OPEN_KEYS = ['KeyC', 'PadBack'];
const CHAT_PICK: readonly string[][] = [
  ['Digit1', 'Numpad1', 'Pad0X'],
  ['Digit2', 'Numpad2', 'Pad0Y'],
  ['Digit3', 'Numpad3', 'Pad0A'],
  ['Digit4', 'Numpad4', 'Pad0B'],
];

/** Online: you play with your Player 1 keys whichever side you are; the opponent is remote. */
function onlineSetup(app: App, link: OnlineLink): Setup {
  const { you, sim } = link.session;
  if (sim.king) {
    // Who's in the seats changes with every rally: see `seatKing`.
    sim.bodies[you].lefty = app.settings.lefty[0];
    dress(sim.bodies[you], 0);
    link.session.setTimed(app.options.shotControl === 'timing');
    return { sim, controllers: [new RemoteControl(), new RemoteControl()] };
  }
  const controllers: [Controller, Controller] = you === 0
    ? [human(app, 0, 'YOU', false), new RemoteControl()]
    : [new RemoteControl(), human(app, 0, 'YOU', false)];
  // Your own handedness and look; the opponent's aren't sent, so they show right-handed and as usual.
  link.session.sim.players[you].lefty = app.settings.lefty[0];
  dress(link.session.sim.players[you], 0, link.session.sim.players[1 - you]);
  link.session.setTimed(app.options.shotControl === 'timing');
  return { sim: link.session.sim, controllers };
}

/** The wipe into a replay (s): longer when there's something to read. And back out to the match. */
const WIPE_IN = 0.9;
const WIPE_IN_TITLE = 1.8;
const WIPE_OUT = 0.6;

interface Replaying {
  player: ReplayPlayer;
  onDone?: () => void;
  /** Wiping in from the match, playing, or wiping back out to it; `t` of `len` seconds through the wipe. */
  stage: 'in' | 'play' | 'out';
  t: number;
  len: number;
}

/** Steps the sim, draws the court and handles pause; the mode owns the rules around it. */
/** The painted title is gone from the wall this long into a match (s), fading for the last part. */
const TITLE_GONE = 1.3;
const TITLE_FADE = 0.9;

export class MatchScene implements Scene, ModeHost {
  readonly sim: MatchSim;
  readonly controllers: [Controller, Controller];
  readonly effects = new Effects();
  readonly audio: MatchAudio;
  /** King of the Court: your controls, on court or off it; and challenges. */
  private me: HumanControl;
  private desk: ChallengeDesk | null = null;
  private mode: MatchMode;
  readonly cam = new Camera();
  /** The club around the court (cosmetic). */
  private club = new Clubhouse(this.cam);
  /** Rubber on the walls and sweat on the floor (cosmetic). */
  private wear = new CourtWear(this.cam);
  /** The last shot was a power kill. */
  private hot = false;
  /** The coin meter, in matches here. */
  private lights: CourtLights | null = null;
  /** Whoever has the court after you, in matches here. */
  private nextOn: NextOn | null = null;
  /** Players whose current dive has already left its sweat. */
  private sweated = new Set<Player>();
  private paused = false;
  private frozen = 0;
  private time = 0;
  private trail: { x: number; y: number; z: number }[] = [];
  private landing: { x: number; z: number } | null = null;
  private replaying: Replaying | null = null;

  private leftFor = -1;
  /** Quick-chat menu: seconds left open (0 = closed). */
  private chatOpen = 0;
  /** Voice chat, in private rooms only. */
  private voice: VoiceChat | null = null;

  constructor(
    readonly app: App,
    private link: OnlineLink | null = null,
    /** A knock-about on this ball instead of a match (the online lobby runs it, and handles leaving). */
    private knockBall: number | null = null,
    /** The same players again, straight away: no warm-up, and the ball's still warm. */
    rematch = false,
  ) {
    const rng = mulberry32(app.seed ?? Date.now() & 0xffffffff);
    const { sim, controllers, drill, tutorial, versus } = link ? onlineSetup(app, link) : knockBall !== null ? knockSetup(app, knockBall, rng) : setUp(app, rng, rematch);
    this.sim = sim;
    this.controllers = controllers;
    this.me = human(app, 0, 'YOU', false);
    if (sim.king && link) {
      this.desk = new ChallengeDesk(app, link.session, (m) => link.onMatch?.(m));
      this.seatKing();
    }
    this.audio = new MatchAudio(app.sound, sim.ballType, app.options.marker !== 'off');
    if (versus && app.options.lights === 'meter') this.lights = new CourtLights(app, sim, this.effects);
    this.club.onCourt = sim.players.map((p) => p.name);
    if (versus) this.nextOn = new NextOn(app, sim, this.club, this.effects, rematch);
    if (versus && rematch) sim.warmUp();
    const warmUp = versus && !rematch && app.options.warmUp;
    if (warmUp) this.easyHitters(rng);
    this.mode = knockBall !== null ? new KnockMode(this) : drill ? new DrillMode(this, drill) : tutorial ? new TutorialMode(this, tutorial) : sim.king ? new KingMode(this) : warmUp ? new WarmUpMode(this) : new VersusMode(this);
    // Voice is for friends who shared a code; quick matches are with strangers.
    if (link?.session.isPrivate) this.voice = new VoiceChat((d) => link.session.signal(d), link.session.you === 0);
    this.cam.fit(VIEW_W, VIEW_H, { top: this.mode.courtTop, bottom: 8, side: 40 });
  }

  /** The match's own controllers, and paces, while the CPU's just hitting in the warm-up. */
  private forMatch: { controllers: [Controller, Controller]; pace: [number, number] } | null = null;

  /** Warming up, a CPU hits steadily to itself and across, however good or bad it is. */
  private easyHitters(rng: SeededRng): void {
    const { sim, controllers } = this;
    this.forMatch = { controllers: [...controllers], pace: [sim.players[0].speedMul, sim.players[1].speedMul] };
    controllers.forEach((c, i) => {
      if (c.kind === 'cpu') controllers[i] = new CpuControl(sim, i as 0 | 1, { ...sim.ballType.cpu, ...STEADY }, rng, { shots: { drive: 1.6, crossDrive: 2.2, kill: 0, crossKill: 0, boast: 0, drop: 0, crossDrop: 0, lob: 0.4, crossLob: 0.5 } }, c.label);
    });
  }

  startMatch(server: number): void {
    const m = this.forMatch;
    if (m) m.controllers.forEach((c, i) => {
      this.controllers[i] = c;
      this.sim.players[i].speedMul = m.pace[i];
    });
    this.forMatch = null;
    this.sim.startMatch(server);
    this.trail = [];
    this.mode = new VersusMode(this);
  }

  get you(): number {
    return this.link?.session.you ?? 0;
  }

  /** Nothing to pause in a knock-about, or while you wait on the King's court: life goes on. */
  private get canPause(): boolean {
    return this.knockBall === null && !this.sim.king;
  }

  /** King of the Court: give each seat to whoever has it now, and everyone their name. */
  private seatKing(): void {
    const { sim, you } = this;
    const k = sim.king;
    if (!k) return;
    k.seats.forEach((n, i) => {
      if ((this.controllers[i] === this.me) !== (n === you)) this.controllers[i] = n === you ? this.me : new RemoteControl();
    });
    sim.bodies.forEach((p, n) => (p.name = kingName(k, n, you)));
  }

  get touchPlay(): boolean {
    return !this.paused && !this.replaying;
  }

  /** The knock-about's rally: shots so far, and the best. */
  get rally(): { shots: number; best: number } | null {
    return this.mode instanceof KnockMode ? this.mode : null;
  }

  get online(): boolean {
    return this.link !== null;
  }

  hitstop(seconds: number): void {
    if (!this.link) this.frozen = seconds;
  }

  replay(clip: Clip, speed: number, title: string, sub = '', onDone?: () => void): void {
    this.replaying = { player: new ReplayPlayer(clip, speed, title, sub), onDone, stage: 'in', t: 0, len: sub ? WIPE_IN_TITLE : WIPE_IN };
    this.app.sound.play('racket_whiff', { vol: 0.6, rate: 0.6 });
  }

  /** The replay is over or skipped: on to what's next, or back to the match. */
  private endReplay(r: Replaying): void {
    if (r.onDone || r.stage === 'out' || this.liveShown(r)) {
      this.replaying = null;
      r.onDone?.();
      return;
    }
    r.stage = 'out';
    r.t = 0;
    r.len = WIPE_OUT;
    this.app.sound.play('racket_whiff', { vol: 0.4, rate: 0.75 });
  }

  /** Either side of a replay, the match is still on screen until the wipe covers it. */
  private liveShown(r: Replaying): boolean {
    return (r.stage === 'in' && r.t < r.len / 2) || (r.stage === 'out' && r.t >= r.len / 2);
  }

  /** Replay in progress: play it (with its sounds) until it ends or a key skips it. */
  private updateReplay(dt: number): void {
    const r = this.replaying!;
    const inp = this.app.input;
    r.t += dt;
    if (inp.wasPressed(...CONFIRM_KEYS, ...BACK_KEYS, ...REPLAY_KEYS)) {
      this.endReplay(r);
      return;
    }
    if (r.stage === 'out') {
      if (r.t >= r.len) this.replaying = null;
      return;
    }
    if (r.stage === 'in') {
      // Hold the first frame until the wipe starts to clear.
      if (r.t < r.len * 0.65) return;
      if (r.t >= r.len) r.stage = 'play';
    }
    const events = r.player.update(dt);
    const f = r.player.frame();
    for (const ev of events) if (ev.type !== 'rallyEnd') this.audio.onEvent(ev, f.players);
    if (r.player.done) this.endReplay(r);
  }

  update(dt: number): void {
    const inp = this.app.input;
    this.time += dt;
    const { canPause } = this;
    if (canPause && inp.wasPressed('Escape', 'KeyP', 'PadStart')) {
      this.paused = !this.paused;
      this.app.sound.play(this.paused ? 'ui_back' : 'ui_select');
      // That was for the pause screen: Start mustn't also skip whatever's underneath.
      if (!this.paused && !this.link) return;
    }
    // Switched away from the page: wait here (online can't).
    if (canPause && inp.wasPressed('AutoPause') && !this.link) this.paused = true;
    if (this.paused) {
      if (inp.wasPressed('KeyQ', 'PadBack')) this.quit();
      // Online, the match carries on underneath the pause screen.
      if (!this.link) return;
    }
    this.club.update(dt);
    if (this.replaying) {
      this.updateReplay(dt);
      return;
    }
    this.effects.update(dt);
    this.wear.update(dt);
    this.mode.update(dt);
    if (this.frozen > 0) {
      this.frozen -= dt;
      return;
    }

    const sim = this.sim;
    for (const ev of this.step(dt)) {
      if (ev.type === 'ball') {
        this.effects.mark(ev.e);
        this.wear.hit(ev.e);
      }
      else if (ev.type === 'strike' || ev.type === 'serveReady') {
        this.trail = [];
        this.hot = ev.type === 'strike' && ev.power === true;
      }
      else if (ev.type === 'rallyEnd' && !ev.result.replay && !sim.practice) this.club.cheer(this.pleased(ev.result.winner) ? 0 : 1, ev.outcome.gameWon);
      else if (ev.type === 'mistime' && this.mode.guides >= 1) {
        const p = sim.players[ev.player];
        this.effects.float(p.x, 2.2, p.z, ev.early ? 'TOO EARLY' : 'TOO LATE', '#ff8a7a', 20, 0.9);
      }
      this.lights?.onEvent(ev);
      this.mode.onEvent(ev);
    }
    this.lights?.update(dt);
    this.nextOn?.update(dt);
    this.audio.afterStep(dt, sim.players);
    this.mode.afterStep(dt);

    const b = sim.ball;
    if (!b.held) {
      this.trail.push({ x: b.x, y: b.y, z: b.z });
      if (this.trail.length > TRAIL_LEN) this.trail.shift();
    } else this.trail.shift();
    this.landing = this.predictLanding();

    // A dive leaves sweat where the body hits the floor and slides.
    for (const p of sim.players) {
      if (!p.dive) this.sweated.delete(p);
      else if (p.dive.t >= PLAYER.diveSlide * 0.6 && !this.sweated.has(p)) {
        this.sweated.add(p);
        this.wear.sweat(p.x + p.dive.dx * 0.35, p.z + p.dive.dz * 0.35, p.dive.dx, p.dive.dz);
      }
    }
  }

  /** Did that go your way? (If you're waiting for your turn, it's all good.) */
  private pleased(winner: number): boolean {
    const seat = this.sim.king ? this.sim.king.seats.indexOf(this.you) : this.you;
    return seat < 0 || seat === winner;
  }

  /** One frame of the match: locally, or through the online session (which talks to the server). */
  private step(dt: number): SimEvent[] {
    const link = this.link;
    if (!link) return stepWith(this.sim, this.controllers, dt);
    for (const m of link.socket.take()) link.session.onMessage(m);
    if (link.session.status === 'away') this.quit('away');
    if ((link.session.status === 'left' || link.socket.state === 'closed') && !this.sim.matchOver) {
      if (this.leftFor < 0) this.leftFor = 0;
      this.leftFor += dt;
      if (this.leftFor > LEFT_DELAY) this.quit(link.session.status === 'left' ? 'left' : 'closed');
    }
    const you = link.session.you;
    let intent = this.paused ? NO_INTENT : (this.sim.king ? this.me : this.controllers[you]).think(dt, this.sim);
    const busy = this.desk?.open;
    const answered = this.desk?.update(dt, this.chatOpen > 0);
    if (!busy && !answered) this.updateChat(dt);
    // With the chat menu open, the pick buttons don't also play shots.
    if (this.chatOpen > 0 || busy) intent = { ...intent, hard: false, soft: false };
    const events = link.session.update(dt, intent);
    this.seatKing();
    for (const ev of events) for (const c of this.controllers) c.onEvent(ev);
    return events;
  }

  private get phrases(): readonly string[] {
    return this.sim.king ? KING_CHAT : QUICK_CHAT;
  }

  /** Quick chat: open the menu, pick a phrase, and show phrases as they arrive. */
  private updateChat(dt: number): void {
    const { session } = this.link!;
    const inp = this.app.input;
    if (this.chatOpen > 0) {
      this.chatOpen = Math.max(0, this.chatOpen - dt);
      const pick = CHAT_PICK.findIndex((keys) => inp.wasPressed(...keys));
      if (pick >= 0) {
        session.chat(pick);
        this.chatOpen = 0;
      } else if (inp.wasPressed(...CHAT_OPEN_KEYS)) this.chatOpen = 0;
    } else if (!this.paused && inp.wasPressed(...CHAT_OPEN_KEYS)) {
      this.chatOpen = CHAT_OPEN;
      this.app.sound.play('ui_move');
    }
    for (const d of session.rtc.splice(0)) void this.voice?.onSignal(d);
    if (this.voice && this.voice.state !== 'off' && inp.wasPressed('KeyV')) void this.voice.toggleMic();
    for (const c of session.chats.splice(0)) {
      const p = (this.sim.king ? this.sim.bodies : this.sim.players)[c.from];
      this.effects.float(p.x, 2.7, p.z, `"${this.phrases[c.id]}"`, p.color, 22, 2.2);
      this.app.sound.play('ui_select');
    }
  }

  /** Leave the match: back to setup, or online back to the lobby (with why). */
  private quit(reason?: 'left' | 'closed' | 'away'): void {
    this.voice?.close();
    if (this.link?.onQuit) {
      this.link.socket.close();
      this.link.onQuit(reason);
    } else if (this.link) {
      this.link.socket.close();
      this.app.go(new OnlineScene(this.app, reason ? ONLINE_ERRORS[reason] : ''));
    } else this.app.go(this.app.settings.member === undefined ? new SetupScene(this.app) : new OnlineScene(this.app));
  }

  /** Landing ring strength: the ball level's, unless the settings say always or off. */
  private landingHint(): number {
    const o = this.app.options.landing;
    return o === 'always' ? 1 : o === 'off' ? 0 : this.sim.ballType.landingHint;
  }

  /** Where the ball will first hit the floor, once it's off the front wall (per the landing hint). */
  private predictLanding(): { x: number; z: number } | null {
    const { ball, referee } = this.sim;
    const hint = this.landingHint();
    if (hint <= 0 || this.sim.state !== 'rally') return null;
    // Easy balls mark every shot's landing; harder ones only high balls, then none.
    const minY = hint >= 0.75 ? 0 : LANDING_HINT_MIN_Y;
    if (referee.phase !== 'live' || referee.floorBounces > 0 || ball.y < minY) return null;
    const b = ball.copy();
    const events: BallEvent[] = [];
    for (let i = 0; i < 480; i++) {
      events.length = 0;
      b.step(1 / 120, events);
      const floor = events.find((e) => e.surface === 'floor');
      if (floor) return { x: floor.x, z: floor.z };
    }
    return null;
  }

  render(ctx: CanvasRenderingContext2D, alpha: number): void {
    this.app.input.clearZones();
    const r = this.replaying;
    if (r) {
      // The match stands still behind the wipe.
      if (this.liveShown(r)) this.renderLive(ctx, 1);
      else this.renderReplay(ctx);
      if (r.stage !== 'play') drawWipe(ctx, r.t / r.len, r.stage === 'in' ? r.player.title : '', r.player.sub);
      this.app.input.clearZones();
      this.app.input.zone(-2000, -2000, 6000, 6000, 'Enter');
      return;
    }
    if (this.link) this.link.session.eased(() => this.renderLive(ctx, alpha));
    else this.renderLive(ctx, alpha);
  }

  private renderLive(ctx: CanvasRenderingContext2D, alpha: number): void {
    const { ball } = this.sim;
    const mode = this.mode;
    drawBackdrop(ctx, VIEW_W, VIEW_H);
    ctx.save();
    const sh = this.effects.shakeOffset(Math.random);
    ctx.translate(sh.x, sh.y);
    this.club.draw(ctx);

    const shown = mode.shown;
    const tPlayer = mode.tPlayer();
    drawCourt(ctx, this.cam, { tColor: tPlayer && mode.guides >= 2 ? tPlayer.color : null, bareT: mode.guides === 0, time: this.time });
    this.wear.drawWalls(ctx);
    // The title is on the wall as you walk on, and fades as the game starts.
    drawWallTitle(ctx, this.cam, Math.min(1, (TITLE_GONE - this.time) / TITLE_FADE));
    this.wear.drawFloor(ctx);
    mode.drawFloor(ctx, this.cam, this.time);
    this.effects.drawMarks(ctx, this.cam);
    if (mode.guides >= 3) for (const p of shown) if (p.recovering || p === tPlayer) drawTArrow(ctx, this.cam, p, alpha, this.time);
    if (this.landing) drawLandingMarker(ctx, this.cam, this.landing, this.landingHint(), this.time);
    if (mode.guides >= 2 && this.sim.state === 'rally') {
      for (const p of shown) if (p.timed && this.controllers[p.id].kind !== 'remote') drawTimingGuide(ctx, this.cam, ball, this.sim.referee, p, mode.guides >= 3);
    }
    const ballShown = !(mode.hideHeldBall && ball.held);
    const { king, bodies } = this.sim;
    const waiting = king ? king.queue.map((n) => bodies[n]) : [];
    const views = this.viewsOf(ballShown ? ball : null, shown, true, waiting);
    readyPlayers(ctx, this.cam, views, alpha, this.time);
    drawShadows(ctx, this.cam, [...shown, ...waiting], ballShown ? ball : null, alpha);
    drawTrail(ctx, this.cam, this.trail, this.hot);
    this.drawBodies(ctx, ballShown ? ball : null, views, alpha);
    const dark = this.lights?.meter.dark ?? 0;
    if (dark > 0) {
      drawGloom(ctx, this.cam, dark);
      // The ball still catches what light there is.
      if (ballShown && !ball.held) drawBall(ctx, this.cam, ball, this.sim.ballType, alpha, true);
    }
    drawBackGlass(ctx, this.cam);
    this.effects.drawTexts(ctx, this.cam);
    ctx.restore();

    mode.drawHud(ctx, this.time);
    // (Warming up on a phone, the skip button's there.)
    if (!(this.app.input.touch && mode instanceof WarmUpMode)) this.lights?.drawHud(ctx);
    if (this.link) this.drawOnline(ctx);
    this.desk?.draw(ctx);
    if (this.app.input.touch && !this.paused && this.canPause) this.drawPauseButton(ctx);
    if (this.paused) this.drawPause(ctx);
  }

  /** How everyone on (and waiting beside) the court is to be shown. */
  private viewsOf(ball: Ball | null, players: readonly Player[], cues: boolean, waiting: readonly Player[] = []): PlayerView[] {
    return [
      ...waiting.map((p): PlayerView => ({ p, label: p.name, showTCue: false, watch: ball, waiting: true })),
      ...players.map((p): PlayerView => {
        const c = this.controllers[p.id];
        const showTCue = cues && this.mode.guides >= 3 && c.kind === 'human' && p.recovering && distToT(p.x, p.z) > 1.4;
        // Live play: predict the hit so the swing meets the ball on time.
        const contact = cues && p.anim?.phase === 'prep' && !p.dive ? knockContact(this.sim.between, p) ?? predictContact(this.sim.ball, this.sim.referee, p) : null;
        return { p, label: this.sim.king ? p.name : c.label, showTCue, contact, watch: ball };
      }),
    ];
  }

  /** Players and ball, depth sorted (further from the camera first). */
  private drawBodies(ctx: CanvasRenderingContext2D, ball: Ball | null, views: readonly PlayerView[], alpha: number): void {
    const { ballType } = this.sim;
    const items: { z: number; draw: () => void }[] = [
      ...(ball ? [{ z: ball.z, draw: () => drawBall(ctx, this.cam, ball, ballType, alpha, false) }] : []),
      ...views.map((v) => ({ z: v.p.z, draw: () => drawPlayer(ctx, this.cam, v, alpha, this.time, !v.waiting && ball !== null && hidesBall(this.cam, v.p, ball, alpha)) })),
    ];
    items.sort((a, b) => a.z - b.z);
    for (const it of items) it.draw();
    // The outline that shows through players: not needed for a ball being carried between points.
    if (ball && !(ball.held && this.sim.state === 'point')) drawBall(ctx, this.cam, ball, ballType, alpha, true);
  }

  /** A replay: the recorded frame, washed out between black bars so it can't pass for the match, with a caption and the skip hint. */
  private renderReplay(ctx: CanvasRenderingContext2D): void {
    const r = this.replaying!.player;
    const f = r.frame();
    const alpha = r.alpha();
    this.club.draw(ctx);
    drawCourt(ctx, this.cam, { tColor: null, bareT: this.mode.guides === 0, time: this.time });
    this.wear.drawWalls(ctx);
    this.wear.drawFloor(ctx);
    const views = this.viewsOf(f.ball, f.players, false);
    readyPlayers(ctx, this.cam, views, alpha, this.time);
    drawShadows(ctx, this.cam, f.players, f.ball, alpha);
    this.drawBodies(ctx, f.ball, views, alpha);
    drawBackGlass(ctx, this.cam);
    ctx.save();
    ctx.globalCompositeOperation = 'saturation';
    ctx.fillStyle = 'rgba(128,128,128,0.6)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.restore();
    ctx.fillStyle = '#05070d';
    ctx.fillRect(0, 0, VIEW_W, 58);
    ctx.fillRect(0, VIEW_H - 30, VIEW_W, 30);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(28, VIEW_H - 17, VIEW_W - 56, 4);
    ctx.fillStyle = '#ffd23a';
    ctx.fillRect(28, VIEW_H - 17, (VIEW_W - 56) * r.progress, 4);
    text(ctx, r.sub ? `${r.title}  ·  ${r.sub}` : r.title, 28, 30, { size: 20, align: 'left', color: '#ffffff', weight: '800' });
    drawReplayR(ctx, this.time);
    if (r.speed < 1) text(ctx, 'SLOW MOTION', VIEW_W / 2, 30, { size: 16, color: '#dfe4f2', weight: '700' });
    const touch = this.app.input.touch;
    text(ctx, touch ? 'TAP TO SKIP' : 'ENTER / R skip', VIEW_W - 28, 30, { size: touch ? 20 : 14, align: 'right', color: '#b8c0d6', weight: '600' });
  }

  /** Connection status: ping, and a warning when the opponent has gone. */
  private drawOnline(ctx: CanvasRenderingContext2D): void {
    const s = this.link!.session;
    const ping = s.rtt === null ? '…' : `${Math.round(s.rtt)} ms`;
    // Under the right-hand score, clear of the front wall.
    const lines = [`ONLINE  ·  ping ${ping}  ·  ${this.app.input.touch ? 'tap: quick chat' : 'C / Back: quick chat'}`, ...(this.voice ? [this.voiceLabel()] : [])];
    const y0 = this.sim.king ? 78 : 68;
    roundRect(ctx, VIEW_W - 314, y0, 300, 10 + lines.length * 17, 8, 'rgba(10,14,26,0.78)');
    lines.forEach((l, i) => text(ctx, l, VIEW_W - 28, y0 + 14 + i * 17, { size: 11, align: 'right', color: '#9aa4bf', weight: '700' }));
    if (this.app.input.touch) {
      this.app.input.zone(VIEW_W - 314, y0, 300, 27, 'KeyC');
      if (this.voice) this.app.input.zone(VIEW_W - 314, 96, 300, 27, 'KeyV');
    }
    if (this.chatOpen > 0) {
      const w = 300;
      const x = 24;
      const { phrases } = this;
      const y = VIEW_H - 24 - phrases.length * 34 - 20;
      roundRect(ctx, x, y, w, phrases.length * 34 + 20, 12, 'rgba(10,14,26,0.88)', '#5be49b');
      const pad = ['X', 'Y', 'A', 'B'];
      phrases.forEach((_, i) => this.app.input.zone(x, y + 9 + i * 34, w, 34, CHAT_PICK[i][0]));
      phrases.forEach((phrase, i) =>
        text(ctx, `${i + 1} / ${pad[i]}   ${phrase}`, x + 20, y + 26 + i * 34, { size: 17, align: 'left', color: '#ffffff', weight: '600' }),
      );
    }
    if (this.time < FOUND_SHOWN && this.leftFor < 0 && !this.sim.king) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, (FOUND_SHOWN - this.time) / 0.4);
      roundRect(ctx, VIEW_W / 2 - 230, 196, 460, 62, 14, 'rgba(18,24,42,0.95)', '#5be49b');
      text(ctx, 'GAME ON!', VIEW_W / 2, 228, { size: 27, weight: '900', color: '#5be49b', alpha: ctx.globalAlpha });
      ctx.restore();
    }
    if (this.leftFor >= 0) {
      roundRect(ctx, VIEW_W / 2 - 220, VIEW_H / 2 - 40, 440, 80, 14, 'rgba(18,24,42,0.95)', '#ff8a7a');
      text(ctx, s.status === 'left' ? 'Your opponent left' : 'Connection lost', VIEW_W / 2, VIEW_H / 2, { size: 26, weight: '800', color: '#ff8a7a' });
    }
  }

  /** Voice status for the online line: your mic, theirs, or why it isn't working. */
  private voiceLabel(): string {
    const v = this.voice!;
    if (v.state === 'off') return 'voice not supported in this browser';
    if (v.state === 'failed') return "voice couldn't connect";
    const mine = v.micBlocked ? 'mic blocked' : `V: mic ${v.micOn ? 'ON' : 'off'}`;
    return `${mine}  ·  their mic ${v.theirMic ? 'on' : 'off'}`;
  }

  private drawPauseButton(ctx: CanvasRenderingContext2D): void {
    const [x, y, r] = [VIEW_W - 44, 170, 30];
    ellipse(ctx, x, y, r, r, 'rgba(10,14,26,0.78)', 'rgba(255,255,255,0.5)', 2);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x - 10, y - 12, 7, 24);
    ctx.fillRect(x + 3, y - 12, 7, 24);
    this.app.input.zone(x - r, y - r, r * 2, r * 2, 'KeyP');
  }

  private drawPause(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = 'rgba(6,8,16,0.7)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    const inp = this.app.input;
    if (inp.touch) {
      roundRect(ctx, VIEW_W / 2 - 260, 130, 520, 460, 16, 'rgba(18,24,42,0.96)', '#5be49b');
      text(ctx, 'PAUSED', VIEW_W / 2, 182, { size: 46, weight: '900' });
      text(ctx, 'Serve: one tap throws the ball up, the next hits it', VIEW_W / 2, 232, { size: 19, color: '#dfe4f2', weight: '600' });
      button(ctx, inp, VIEW_W / 2 - 200, 268, 400, 76, 'CARRY ON', 'KeyP', { primary: true, size: 28 });
      button(ctx, inp, VIEW_W / 2 - 200, 362, 400, 64, this.app.sound.muted ? 'SOUND IS OFF' : 'SOUND IS ON', 'Digit0');
      button(ctx, inp, VIEW_W / 2 - 200, 444, 400, 64, 'QUIT', 'KeyQ');
      if (this.link) text(ctx, 'The match carries on while this is open', VIEW_W / 2, 548, { size: 19, color: '#ffd23a', weight: '600' });
      return;
    }
    roundRect(ctx, VIEW_W / 2 - 220, VIEW_H / 2 - 90, 440, 180, 16, 'rgba(18,24,42,0.95)', '#5be49b');
    text(ctx, 'PAUSED', VIEW_W / 2, VIEW_H / 2 - 35, { size: 42, weight: '900' });
    text(ctx, `ESC / Start resume  ·  Q / Back quit  ·  0 sound ${this.app.sound.muted ? 'off' : 'on'}`, VIEW_W / 2, VIEW_H / 2 + 30, { size: 18, color: '#b8c0d6', weight: '600' });
    // Harder balls don't prompt you to serve, so it's written down here.
    text(ctx, 'Serve: one tap throws the ball up, the next hits it', VIEW_W / 2, VIEW_H / 2 + 5, { size: 14, color: '#dfe4f2', weight: '600' });
    if (this.link) text(ctx, 'Online: the match carries on while this is open.', VIEW_W / 2, VIEW_H / 2 + 62, { size: 14, color: '#ffd23a', weight: '600' });
  }
}
