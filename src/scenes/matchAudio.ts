import { clamp, lerp } from '../engine/math';
import type { SoundEngine } from '../audio/engine';
import type { SoundId } from '../audio/sounds';
import type { BallEvent } from '../game/ball';
import type { BallType } from '../game/ballTypes';
import { COURT } from '../game/court';
import type { Player } from '../game/player';
import type { RallyResult } from '../game/referee';
import type { ShotKind } from '../game/shots';
import type { SimEvent } from '../game/sim';

const RACKET: Record<ShotKind, SoundId> = {
  drive: 'racket_hard',
  crossDrive: 'racket_hard',
  kill: 'racket_hard',
  crossKill: 'racket_hard',
  boast: 'racket_hard',
  hardServe: 'racket_hard',
  cornerServe: 'racket_hard',
  drop: 'racket_soft',
  crossDrop: 'racket_soft',
  lob: 'racket_lob',
  crossLob: 'racket_lob',
  lobServe: 'racket_lob',
};

const CALL: Record<RallyResult['call'], SoundId> = {
  TIN: 'call_tin',
  DOWN: 'call_down',
  OUT: 'call_out',
  'NOT UP': 'call_not_up',
  FAULT: 'call_fault',
  'FOOT FAULT': 'call_fault',
  'TOO SLOW': 'call_fault',
  NICK: 'applause',
  LET: 'call_let',
  STROKE: 'call_stroke',
  'NO LET': 'call_no_let',
};

const SOFT_SHOTS: ReadonlySet<ShotKind> = new Set(['drop', 'crossDrop', 'lob', 'crossLob']);
/** A rally this long earns applause. */
const APPLAUSE_SHOTS = 10;
/** Shortest gap between one player's squeaks (s). */
const SQUEAK_COOLDOWN = 2;
/** Dive: the body hits the floor this far into it. */
const DIVE_LAND = 0.14;

interface Watch {
  vx: number;
  vz: number;
  phase: 'prep' | 'swing' | null;
  burstT: number;
  diveT: number;
  squeakCd: number;
  charged: boolean;
}

/** Turns match events and player movement into sounds, placed on court. */
export class MatchAudio {
  private watch: Watch[];
  private struck = new Set<number>();
  private rallyShots = 0;
  /** 0 = lively blue ball .. 1 = dead double yellow. */
  private dead: number;

  constructor(
    private sound: SoundEngine,
    ballType: BallType,
    /** The referee's voice. */
    private calls = true,
  ) {
    this.dead = clamp((0.62 - ballType.floorRestitution) / 0.29, 0, 1);
    this.watch = [0, 1].map(() => ({ vx: 0, vz: 0, phase: null, burstT: -1, diveT: -1, squeakCd: 0, charged: false }));
  }

  private at(id: SoundId, x: number, z: number, vol: number, rate = 1): void {
    this.sound.play(id, {
      vol,
      rate,
      pan: clamp((x / COURT.width) * 2 - 1, -1, 1) * 0.7,
      depth: 1 - clamp(z / COURT.length, 0, 1),
    });
  }

  /** A racquet spinning on its head. */
  spin(p: Player): void {
    this.at('racket_whiff', p.x, p.z, 0.35, 0.6);
  }

  onEvent(ev: SimEvent, players: readonly Player[]): void {
    switch (ev.type) {
      case 'strike': {
        this.struck.add(ev.player);
        this.rallyShots++;
        const punched = ev.volley || (ev.y > 1.5 && RACKET[ev.kind] === 'racket_hard');
        const id = punched ? 'racket_volley' : RACKET[ev.kind];
        this.at(id, ev.x, ev.z, 0.45 + ev.speed / 30, 0.92 + ev.speed / 120);
        if (ev.power) this.at('power_hit', ev.x, ev.z, 0.9);
        const p = players[ev.player];
        if (SOFT_SHOTS.has(ev.kind) && !p.dive && p.speed() > 1.5) this.at('shoe_lunge', p.x, p.z, 0.4);
        break;
      }
      case 'ball':
        this.ball(ev.e);
        break;
      case 'toss': {
        const p = players[ev.player];
        if (ev.dropped) this.at('floor_bounce', p.x, p.z, 0.25);
        break;
      }
      case 'handle': {
        const p = players[ev.player];
        if (ev.what === 'bounce') this.at('floor_bounce', p.x, p.z, 0.22);
        else if (ev.what === 'knock') {
          this.struck.add(ev.player);
          this.at('racket_hard', p.x, p.z, 0.5, 0.95);
        } else if (ev.what === 'tap') this.at('racket_soft', p.x, p.z, 0.12);
        // Into the hand: barely a pat.
        else if (ev.what !== 'throw') this.at('racket_soft', p.x, p.z, 0.07, 0.8);
        break;
      }
      case 'rallyEnd': {
        // (A nick gets applause, not a call.)
        if (this.calls || ev.result.call === 'NICK') this.sound.play(CALL[ev.result.call], { vol: 0.9, wet: 0.3 });
        if (ev.outcome.matchWon) this.sound.play('match_won', { vol: 0.8, wet: 0.2 });
        else if (!ev.result.replay) this.sound.play('point_won', { vol: 0.5, wet: 0.2 });
        if (this.rallyShots >= APPLAUSE_SHOTS || ev.outcome.matchWon) this.sound.play('applause', { vol: 0.55, wet: 0.4 });
        break;
      }
      case 'substitute':
        // Someone else's feet now.
        this.watch[ev.seat] = { vx: 0, vz: 0, phase: null, burstT: -1, diveT: -1, squeakCd: 0, charged: false };
        break;
      case 'serveReady':
        this.rallyShots = 0;
        break;
    }
  }

  private ball(e: BallEvent): void {
    // Deader balls are quieter and lower.
    const rate = lerp(1.06, 0.9, this.dead) * (0.95 + clamp(e.speed / 25, 0, 1) * 0.1);
    const vol = clamp(e.speed / 20, 0.08, 1.1) * lerp(1, 0.75, this.dead);
    switch (e.surface) {
      case 'front': this.at('wall_front', e.x, e.z, vol, rate); break;
      case 'left':
      case 'right': this.at('wall_side', e.x, e.z, vol * 0.8, rate); break;
      case 'back': this.at('wall_glass', e.x, e.z, vol * 0.8, rate); break;
      case 'tin': this.at('tin', e.x, e.z, 1.1); break;
      case 'floor':
        if (e.nick) this.at('nick', e.x, e.z, 1.0);
        else if (e.speed > 0.6) this.at('floor_bounce', e.x, e.z, vol * 0.8, rate);
        break;
    }
  }

  /** Call once per sim step, after the step's events. */
  afterStep(dt: number, players: readonly Player[]): void {
    for (const p of players) {
      const w = this.watch[p.id];
      w.squeakCd -= dt;

      // Split-step burst off the T.
      if (p.burstT >= 0 && w.burstT < 0) this.at('shoe_burst', p.x, p.z, 0.45);
      w.burstT = p.burstT;

      // A power kill, ready to let go.
      const charged = p.charged() === 1;
      if (charged && !w.charged) this.at('power_ready', p.x, p.z, 0.4);
      w.charged = charged;

      // Dive: landing thud.
      const diveT = p.dive?.t ?? -1;
      if (diveT >= DIVE_LAND && w.diveT < DIVE_LAND) this.at('dive_thud', p.x, p.z, 0.9);
      w.diveT = diveT;

      // A hard stop or change of direction squeaks.
      const ax = (p.vx - w.vx) / dt;
      const az = (p.vz - w.vz) / dt;
      const braking = -(ax * w.vx + az * w.vz) / Math.max(0.01, Math.hypot(w.vx, w.vz));
      if (!p.dive && Math.hypot(w.vx, w.vz) > 2.2 && braking > 14 && w.squeakCd <= 0) {
        this.at('shoe_squeak', p.x, p.z, 0.2 + Math.random() * 0.15);
        w.squeakCd = SQUEAK_COOLDOWN;
      }
      w.vx = p.vx;
      w.vz = p.vz;

      // Prep turned into a swing without touching the ball: a miss.
      const phase = p.anim?.phase ?? null;
      if (w.phase === 'prep' && phase === 'swing' && !this.struck.has(p.id)) this.at('racket_whiff', p.x, p.z, 0.5);
      w.phase = phase;
    }
    this.struck.clear();
  }
}
