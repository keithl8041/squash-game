import { roundRect, text } from '../engine/draw';
import { VIEW_H, VIEW_W } from '../engine/view';
import { BALL_TYPES } from '../game/ballTypes';
import { BINDINGS, diveLabel, keyLabel, keysLabel, type Bindings } from '../game/controls';
import { LADDER, isUnlocked, loadProgress, type LadderProgress } from '../game/ladder';
import { drawBackdrop } from '../render/courtRenderer';
import { drawBallBadge } from '../render/hud';
import { MatchScene } from './match';
import { CONFIRM_KEYS, PLAYER_COLORS, type App, type GameMode, type Scene } from './scene';
import { TitleScene } from './title';

const ROWS = ['mode', 'ball'] as const;
const MODES: readonly GameMode[] = ['1p', 'ladder', '2p'];
const MODE_LABEL: Record<GameMode, string> = {
  '1p': '1 PLAYER vs CPU',
  ladder: 'CLUB LADDER',
  '2p': '2 PLAYERS (same keyboard)',
};

export class SetupScene implements Scene {
  private row = 0;
  private progress: LadderProgress = loadProgress();

  constructor(private app: App) {
    const s = app.settings;
    if (!isUnlocked(this.progress, s.rung)) s.rung = Math.min(this.progress.beaten, LADDER.length - 1);
  }

  update(): void {
    const inp = this.app.input;
    const s = this.app.settings;
    if (inp.wasPressed('ArrowUp', 'KeyW')) this.row = (this.row + ROWS.length - 1) % ROWS.length;
    if (inp.wasPressed('ArrowDown', 'KeyS')) this.row = (this.row + 1) % ROWS.length;
    const dir = (inp.wasPressed('ArrowRight', 'KeyD') ? 1 : 0) - (inp.wasPressed('ArrowLeft', 'KeyA') ? 1 : 0);
    if (dir !== 0) {
      if (ROWS[this.row] === 'mode') s.mode = MODES[(MODES.indexOf(s.mode) + dir + MODES.length) % MODES.length];
      else if (s.mode === 'ladder') {
        // Only unlocked rungs can be picked.
        const open = Math.min(this.progress.beaten, LADDER.length - 1) + 1;
        s.rung = (s.rung + dir + open) % open;
      } else s.ballIndex = (s.ballIndex + dir + BALL_TYPES.length) % BALL_TYPES.length;
    }
    if (inp.wasPressed('ArrowUp', 'KeyW', 'ArrowDown', 'KeyS') || dir !== 0) this.app.sound.play('ui_move');
    if (inp.wasPressed(...CONFIRM_KEYS)) {
      this.app.sound.play('ui_select');
      this.app.go(new MatchScene(this.app));
    }
    if (inp.wasPressed('Escape')) {
      this.app.sound.play('ui_back');
      this.app.go(new TitleScene(this.app));
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    const s = this.app.settings;
    drawBackdrop(ctx, VIEW_W, VIEW_H);
    text(ctx, 'MATCH SETUP', VIEW_W / 2, 60, { size: 40, weight: '900' });

    const rowY = [140, 230];
    for (let i = 0; i < ROWS.length; i++) {
      const sel = i === this.row;
      roundRect(ctx, 240, rowY[i] - 36, 800, 72, 12, sel ? 'rgba(91,228,155,0.14)' : 'rgba(255,255,255,0.05)', sel ? '#5be49b' : undefined);
    }
    text(ctx, 'MODE', 280, rowY[0], { size: 16, align: 'left', color: '#9aa4bf' });
    text(ctx, `◀  ${MODE_LABEL[s.mode]}  ▶`, 680, rowY[0], { size: 24 });

    if (s.mode === 'ladder') {
      const rung = LADDER[s.rung];
      const ball = BALL_TYPES[rung.ballIndex];
      text(ctx, 'OPPONENT', 280, rowY[1], { size: 16, align: 'left', color: '#9aa4bf' });
      drawBallBadge(ctx, ball, 440, rowY[1] - 6, 16);
      text(ctx, `◀  ${rung.name.toUpperCase()}  ▶`, 700, rowY[1] - 10, { size: 24 });
      text(ctx, `${ball.name} ball  ·  ${rung.blurb}`, 700, rowY[1] + 18, { size: 14, color: '#b8c0d6', weight: '500' });
    } else {
      const ball = BALL_TYPES[s.ballIndex];
      text(ctx, 'BALL', 280, rowY[1], { size: 16, align: 'left', color: '#9aa4bf' });
      drawBallBadge(ctx, ball, 520, rowY[1] - 6, 16);
      text(ctx, `◀  ${ball.name.toUpperCase()}  ▶`, 700, rowY[1] - 10, { size: 24 });
      text(ctx, ball.blurb, 700, rowY[1] + 18, { size: 14, color: '#b8c0d6', weight: '500' });
      for (let i = 0; i < BALL_TYPES.length; i++) {
        ctx.fillStyle = i <= s.ballIndex ? '#5be49b' : 'rgba(255,255,255,0.18)';
        ctx.fillRect(950 + i * 18, rowY[1] - 4, 12, 8);
      }
    }

    this.controlsCard(ctx, 240, 300, 'PLAYER 1', BINDINGS[0], PLAYER_COLORS[0]);
    if (s.mode === '2p') {
      this.controlsCard(ctx, 650, 300, 'PLAYER 2', BINDINGS[1], PLAYER_COLORS[1]);
    } else if (s.mode === 'ladder') {
      this.ladderCard(ctx, 650, 300);
    } else {
      roundRect(ctx, 650, 300, 390, 250, 12, 'rgba(255,255,255,0.05)');
      text(ctx, 'CPU', 845, 380, { size: 28, color: PLAYER_COLORS[1] });
      text(ctx, 'Gets sharper with each ball level.', 845, 420, { size: 15, color: '#b8c0d6', weight: '500' });
    }

    text(ctx, 'Hold a direction as you hit:  neutral = straight  ·  toward far side = cross-court  ·  back = boast / lob', VIEW_W / 2, 590, { size: 15, color: '#dfe4f2', weight: '500' });
    text(ctx, 'After every shot, get BACK TO THE T — being there when your opponent hits gives you a speed + reach boost.', VIEW_W / 2, 618, { size: 15, color: '#5be49b', weight: '600' });
    text(ctx, 'Serving:  soft = lob serve (safe)  ·  hard = hard serve (fast, can fault)  ·  back + either = corner serve (tricky)', VIEW_W / 2, 646, { size: 14, color: '#dfe4f2', weight: '500' });
    text(ctx, '↑↓ choose  ·  ←→ change  ·  ENTER start  ·  ESC back', VIEW_W / 2, 690, { size: 14, color: '#9aa4bf', weight: '500' });
  }

  /** The ladder, champion at the top; beaten rungs ticked, locked ones dimmed. */
  private ladderCard(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    const s = this.app.settings;
    roundRect(ctx, x, y, 390, 250, 12, 'rgba(255,255,255,0.05)');
    for (let i = LADDER.length - 1; i >= 0; i--) {
      const ry = y + 26 + (LADDER.length - 1 - i) * 28;
      const rung = LADDER[i];
      const open = isUnlocked(this.progress, i);
      const beaten = i < this.progress.beaten;
      if (i === s.rung) roundRect(ctx, x + 10, ry - 13, 370, 26, 6, 'rgba(91,228,155,0.18)');
      const color = open ? (i === s.rung ? '#ffffff' : '#dfe4f2') : 'rgba(255,255,255,0.3)';
      text(ctx, `${i + 1}`, x + 30, ry, { size: 14, color: '#9aa4bf' });
      drawBallBadge(ctx, BALL_TYPES[rung.ballIndex], x + 58, ry, 9);
      text(ctx, open ? rung.name : '???', x + 78, ry, { size: 15, align: 'left', color, weight: '600' });
      const mark = beaten ? '✓ beaten' : open ? 'next up' : 'locked';
      text(ctx, mark, x + 364, ry, { size: 12, align: 'right', color: beaten ? '#5be49b' : open ? '#ffd23a' : 'rgba(255,255,255,0.3)', weight: '600' });
    }
  }

  private controlsCard(ctx: CanvasRenderingContext2D, x: number, y: number, title: string, b: Bindings, color: string): void {
    roundRect(ctx, x, y, 390, 250, 12, 'rgba(255,255,255,0.05)');
    text(ctx, title, x + 195, y + 30, { size: 20, color });
    const move = [b.up, b.left, b.down, b.right].map(keyLabel).join(' ');
    const rows: [string, string][] = [
      ['Move', move],
      ['Hard (drive / boast)', keysLabel(b.hard)],
      ['Soft (drop / lob)', keysLabel(b.soft)],
      ['Dive (both)', diveLabel(b)],
    ];
    rows.forEach(([label, key], i) => {
      const ry = y + 76 + i * 46;
      text(ctx, label, x + 24, ry, { size: 16, align: 'left', color: '#b8c0d6', weight: '500' });
      roundRect(ctx, x + 250, ry - 18, 116, 36, 8, 'rgba(255,255,255,0.1)');
      text(ctx, key, x + 308, ry, { size: 18 });
    });
  }
}
