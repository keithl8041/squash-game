import { COURT, T_POS, T_RADIUS, distToT } from './court';
import type { Bindings } from './controls';
import { keyLabel, keysLabel } from './controls';
import { isServe, type ShotKind } from './shots';
import type { AimSpec } from './shots';
import type { MatchSim, SimEvent } from './sim';

/** One step: what to tell the player, and what finishes it. */
type StepId = 'move' | 'back' | 'hard' | 'soft' | 'recover' | 'end';

const STEPS: readonly StepId[] = ['move', 'back', 'hard', 'soft', 'recover', 'end'];

const HARD: ReadonlySet<ShotKind> = new Set(['drive', 'crossDrive', 'kill', 'crossKill', 'boast']);
const SOFT: ReadonlySet<ShotKind> = new Set(['drop', 'crossDrop', 'lob', 'crossLob']);

/** The spot to run to in the first step. */
export const TUTORIAL_SPOT = { x: 1.0, z: 2.0 };
const SPOT_TOUCH = 0.5;
/** "Hit and recover": back on the T within this long. */
const RECOVER_TIME = 2.5;
const FEED_GAP = 0.9;
/** A pause on the "well done" before the next step. */
const STEP_PAUSE = 0.9;

const W = COURT.width;
const FEED_DEEP: AimSpec = { kind: 'aim', xLand: 1.3, zLand: 7.4, ty: 2.1, err: 0.05 };
const FEED_SHORT: AimSpec = { kind: 'aim', xLand: W - 1.4, zLand: 3.6, ty: 1.3, err: 0.05 };

/**
 * The first-run tutorial on a practice sim: move, back to the T, hard shot,
 * soft shot, hit-and-recover, then a word on clearing. DOM-free; the scene
 * draws `lines()` and the target.
 */
export class TutorialRunner {
  step = 0;
  done = false;
  /** Short praise or a nudge, for the scene to float over the player. */
  callouts: { text: string; good: boolean }[] = [];
  private waitFeed = -1;
  private pause = 0;
  private struckAt = -1;
  /** The player has hit the current feed. */
  private hitFeed = false;
  private time = 0;

  constructor(
    private sim: MatchSim,
    private keys: () => Bindings,
  ) {
    sim.practice = true;
    sim.warmUp();
    sim.players[0].place(T_POS.x, T_POS.z + 0.3);
    sim.players[1].place(W - 0.3, COURT.length - 0.3);
    sim.noBall();
  }

  get id(): StepId {
    return STEPS[this.step];
  }

  get count(): number {
    return STEPS.length;
  }

  /** The instructions for the current step. */
  lines(): string[] {
    const b = this.keys();
    const go = b.touch ? 'Tap' : 'ENTER';
    const move = [b.up, b.left, b.down, b.right].map(keyLabel).join(' ');
    switch (this.id) {
      case 'move':
        return [b.touch ? 'Touch the left side of the screen and slide to move.' : `Move with ${move} (or the stick).`, 'Run to the yellow ring.'];
      case 'back':
        return ['Now get back to the T: the ring in the middle.', 'Every shot starts and ends there.'];
      case 'hard':
        return [
          `A ball is coming. Press ${keysLabel(b.hard)} ${this.sim.players[0].timed ? 'as it reaches you' : 'a moment before it reaches you'}.`,
          'That plays a hard shot: a drive.',
        ];
      case 'soft':
        return [`This one's short. Move up and press ${keysLabel(b.soft)}.`, 'That plays a soft shot: a drop.'];
      case 'recover':
        return ['Hit it, then get straight BACK TO THE T.', 'Being there when your opponent hits gives you a speed and reach boost.'];
      case 'end':
        return [
          'After you hit, keep out of your opponent\'s way: block them and the point can go to them (a stroke).',
          this.sim.players[0].timed
            ? `Swing early for a cross-court, late for a boast. Forward + hard is a kill, back + soft a lob; the setup screen has the rest. ${go} to play!`
            : `Hold a direction as you hit for cross-courts, kills, boasts and lobs; the setup screen has the rest. ${go} to play!`,
        ];
    }
  }

  /** Floor target for the current step, if any. */
  target(): { x: number; z: number } | null {
    if (this.pause > 0) return null;
    if (this.id === 'move') return TUTORIAL_SPOT;
    return null;
  }

  /** The T should pulse: the player needs to get there. */
  wantsT(): boolean {
    return this.pause <= 0 && (this.id === 'back' || (this.id === 'recover' && this.struckAt >= 0));
  }

  onEvent(ev: SimEvent): void {
    if (this.done || this.pause > 0) return;
    const id = this.id;
    if (ev.type === 'strike' && ev.player === 0 && !isServe(ev.kind)) {
      this.hitFeed = true;
      if (id === 'hard') {
        if (HARD.has(ev.kind)) this.next('NICE DRIVE!');
        else this.nudge(`That was soft: press ${keysLabel(this.keys().hard)}`);
      } else if (id === 'soft') {
        if (SOFT.has(ev.kind)) this.next('LOVELY!');
        else this.nudge(`That was hard: press ${keysLabel(this.keys().soft)}`);
      } else if (id === 'recover') this.struckAt = this.time;
    } else if (ev.type === 'rallyEnd' && (id === 'hard' || id === 'soft' || id === 'recover')) {
      // Recovery is judged in update(); otherwise this feed didn't finish the step: another ball.
      if (id === 'recover' && this.struckAt >= 0) return;
      if (!this.hitFeed) this.nudge(this.sim.players[0].timed ? 'Missed it: swing as it reaches you' : 'Missed it: press a little earlier');
      this.waitFeed = FEED_GAP;
    }
  }

  /** Call after each sim step. `confirm`: the player pressed a confirm key. */
  update(dt: number, confirm: boolean): void {
    if (this.done) return;
    this.time += dt;
    const p = this.sim.players[0];
    if (this.pause > 0) {
      this.pause -= dt;
      if (this.pause <= 0) this.begin();
      return;
    }
    switch (this.id) {
      case 'move':
        if (Math.hypot(p.x - TUTORIAL_SPOT.x, p.z - TUTORIAL_SPOT.z) <= SPOT_TOUCH) this.next('GOOD!');
        break;
      case 'back':
        if (distToT(p.x, p.z) <= T_RADIUS) this.next('THAT\'S THE T');
        break;
      case 'recover':
        if (this.struckAt >= 0) {
          if (distToT(p.x, p.z) <= T_RADIUS) this.next('BACK ON THE T!');
          else if (this.time - this.struckAt > RECOVER_TIME) {
            this.nudge('Quicker back to the T!');
            this.struckAt = -1;
            this.waitFeed = FEED_GAP;
          }
        }
        break;
      case 'end':
        if (confirm) this.done = true;
        break;
    }
    if (this.waitFeed >= 0) {
      this.waitFeed -= dt;
      if (this.waitFeed < 0) this.feed();
    }
  }

  private next(praise: string): void {
    this.callouts.push({ text: praise, good: true });
    this.step++;
    this.struckAt = -1;
    this.waitFeed = -1;
    this.pause = STEP_PAUSE;
  }

  private nudge(text: string): void {
    this.callouts.push({ text, good: false });
  }

  /** Set up the step just started. */
  private begin(): void {
    if (this.id === 'hard' || this.id === 'soft' || this.id === 'recover') this.waitFeed = 0.3;
  }

  private feed(): void {
    const short = this.id === 'soft';
    this.sim.feed(short ? FEED_SHORT : FEED_DEEP, short ? W - 2.2 : 2.0, short ? 7.8 : 3.4, 0.2);
    this.struckAt = -1;
    this.hitFeed = false;
  }
}

const KEY = 'backToTheT.tutorialSeen';

/** Has this browser seen the tutorial (or skipped it)? Blocked storage counts as seen, so it never nags. */
export function tutorialSeen(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return true;
  }
}

export function markTutorialSeen(): void {
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    // Fine: tutorialSeen() reports true when storage is blocked.
  }
}
