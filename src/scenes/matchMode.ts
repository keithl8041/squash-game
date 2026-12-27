import type { Camera } from '../engine/camera';
import type { GuideLevel } from '../game/ballTypes';
import type { Controller } from '../game/controllers';
import type { Clip } from '../game/replay';
import type { Player } from '../game/player';
import type { MatchSim, SimEvent } from '../game/sim';
import type { Effects } from '../render/effects';
import type { MatchAudio } from './matchAudio';
import type { App } from './scene';

/** What the match scene shares with its mode. */
export interface ModeHost {
  readonly app: App;
  readonly cam: Camera;
  readonly sim: MatchSim;
  readonly controllers: readonly [Controller, Controller];
  readonly effects: Effects;
  readonly audio: MatchAudio;
  /** Your seat online (your place, in King of the Court); 0 otherwise. */
  readonly you: number;
  /** An online match: the clock can't stop (no replays mid-match, no hitstop). */
  readonly online: boolean;
  /** Freeze the action briefly (a hard hit). */
  hitstop(seconds: number): void;
  /** The warm-up's over: the match itself, with this player to serve. */
  startMatch(server: number): void;
  /** Pause the match and play a clip back; `onDone` runs when it ends or is skipped. */
  replay(clip: Clip, speed: number, title: string, sub?: string, onDone?: () => void): void;
}

/**
 * The rules around a match: a scored game (versus) or a drill. The scene
 * steps the sim, draws the court and handles pausing; the mode handles what
 * the events mean, its HUD and when it's over.
 */
export interface MatchMode {
  /** Every unpaused frame, even during hitstop (timers, banners). */
  update(dt: number): void;
  /** One sim event, after the controllers have seen it. */
  onEvent(ev: SimEvent): void;
  /** After each sim step. */
  afterStep(dt: number): void;
  /** Where the front wall's out line sits on screen (px from the top): below whatever the HUD has in the middle. */
  readonly courtTop: number;
  /** Players drawn on court. */
  readonly shown: readonly Player[];
  /** Don't draw the ball while it's held (ghosting has no ball). */
  readonly hideHeldBall: boolean;
  /** How much on-court coaching to draw. */
  readonly guides: GuideLevel;
  /** Player the T pulses for (should be recovering), if any. */
  tPlayer(): Player | undefined;
  /** Floor guides, under the players. */
  drawFloor(ctx: CanvasRenderingContext2D, cam: Camera, time: number): void;
  /** Screen-space HUD, prompts and banners. */
  drawHud(ctx: CanvasRenderingContext2D, time: number): void;
}
