import { button } from '../render/button';
import { roundRect, text } from '../engine/draw';
import { VIEW_H, VIEW_W } from '../engine/view';
import type { BallType } from '../game/ballTypes';
import { HONOURS, type HonourId } from '../game/honours';
import { loadLeague, memberCalled, opponentIn } from '../game/boxLeague';
import { LADDER } from '../game/ladder';
import type { Match } from '../game/match';
import type { Player } from '../game/player';
import { SHOT_LABEL } from '../game/shots';
import type { MatchStats } from '../game/stats';
import { COURT } from '../game/court';
import { drawBackdrop } from '../render/courtRenderer';
import { drawBallBadge, tControlPct } from '../render/hud';
import { MatchScene } from './match';
import { OnlineScene } from './online';
import { BACK_KEYS, CONFIRM_KEYS, type App, type Scene } from './scene';
import { SetupScene } from './setup';

const REMATCH = 'rematch';

export class GameOverScene implements Scene {
  private time = 0;
  /** Club ladder or box league result line, if this was one of those. */
  private ladderNote: { text: string; color: string } | null = null;
  private enterLabel = REMATCH;

  constructor(
    private app: App,
    private players: Player[],
    private match: Match,
    private ballType: BallType,
    private stats: MatchStats,
    /** The ladder win was saved as the match ended: did it unlock a new rung? */
    ladderUnlocked = false,
    /** What you've put on the honours board. */
    private honours: readonly HonourId[] = [],
    /** How a box league match leaves you. */
    boxNews: string | null = null,
  ) {
    const s = app.settings;
    if (s.mode === 'online') this.enterLabel = "back to the King's court";
    if (s.mode === 'box') {
      if (boxNews) this.ladderNote = { text: boxNews, color: match.winner === 0 ? '#5be49b' : '#b8c0d6' };
      s.box = opponentIn(loadLeague());
      this.enterLabel = `play ${memberCalled(s.box)!.name}`;
    }
    if (s.mode !== 'ladder') return;
    const rung = LADDER[s.rung];
    if (match.winner !== 0) {
      this.ladderNote = { text: `${rung.name} holds their place. Have another go.`, color: '#b8c0d6' };
      return;
    }
    const next = LADDER[s.rung + 1];
    if (!next) {
      this.ladderNote = { text: 'You beat the Club Champion. Top of the ladder!', color: '#ffd23a' };
    } else {
      this.ladderNote = {
        text: ladderUnlocked ? `You beat ${rung.name}. Unlocked: ${next.name}!` : `You beat ${rung.name} again.`,
        color: '#5be49b',
      };
      s.rung++;
      this.enterLabel = `play ${next.name}`;
    }
  }

  update(dt: number): void {
    this.time += dt;
    if (this.time < 0.5) return;
    if (this.app.input.wasPressed(...CONFIRM_KEYS)) {
      this.app.sound.play('ui_select');
      // Online, a rematch means a new room: back to the lobby.
      this.app.go(this.app.settings.mode === 'online' ? new OnlineScene(this.app) : new MatchScene(this.app, null, null, this.enterLabel === REMATCH));
    }
    if (this.app.input.wasPressed(...BACK_KEYS)) {
      this.app.sound.play('ui_back');
      this.app.go(new SetupScene(this.app));
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    const inp = this.app.input;
    inp.clearZones();
    drawBackdrop(ctx, VIEW_W, VIEW_H);
    const w = this.players[this.match.winner];
    text(ctx, w.name === 'YOU' ? 'YOU WIN' : `${w.name} WINS`, VIEW_W / 2, 110, { size: 64, weight: '900', color: w.color, shadow: true });
    drawBallBadge(ctx, this.ballType, VIEW_W / 2 - 80, 178, 12);
    text(ctx, `${this.ballType.name} ball`, VIEW_W / 2 + 10, 178, { size: 18, color: '#b8c0d6', weight: '600' });

    if (this.match.gamesToWin > 1) {
      text(ctx, `${this.match.games[0]}  –  ${this.match.games[1]}`, VIEW_W / 2, 240, { size: 56, weight: '800' });
      const games = this.match.gameScores.map(([a, b]) => `${a}-${b}`).join('   ');
      text(ctx, `games  ${games}`, VIEW_W / 2, 274, { size: 15, color: '#dfe4f2', weight: '600' });
    } else {
      text(ctx, `${this.match.scores[0]}  –  ${this.match.scores[1]}`, VIEW_W / 2, 250, { size: 56, weight: '800' });
    }

    const st = this.stats;
    if (st.rallies > 0) {
      text(ctx, `${st.rallies} rallies  ·  ${st.avgRally().toFixed(1)} shots a rally  ·  longest ${st.longest}`, VIEW_W / 2, 296, { size: 16, color: '#b8c0d6', weight: '600' });
    }
    this.players.forEach((p, i) => this.statsCard(ctx, p, i === 0 ? 190 : 660, 320));

    text(ctx, 'T control = how often you were on the T when your opponent hit.  Dots = where your shots bounced.', VIEW_W / 2, 580, { size: 15, color: '#dfe4f2', weight: '500' });
    if (this.ladderNote) text(ctx, this.ladderNote.text, VIEW_W / 2, 605, { size: 20, color: this.ladderNote.color, weight: '700' });
    if (this.honours.length) {
      const names = HONOURS.filter((h) => this.honours.includes(h.id)).map((h) => h.title.toLowerCase());
      text(ctx, `Your name's on the honours board: ${names.join(', ')}`, VIEW_W / 2, this.ladderNote ? 628 : 608, { size: 17, color: '#ffd23a', weight: '700' });
    }
    if (inp.touch) {
      button(ctx, inp, VIEW_W / 2 - 330, 640, 220, 60, 'SETUP', 'Escape');
      button(ctx, inp, VIEW_W / 2 - 90, 640, 420, 60, this.enterLabel.toUpperCase(), 'Enter', { primary: true });
    } else {
      inp.zone(0, 0, VIEW_W, VIEW_H, 'Enter');
      text(ctx, `ENTER ${this.enterLabel}  ·  ESC setup`, VIEW_W / 2, 650, { size: 18, color: '#9aa4bf', weight: '600' });
    }
  }

  /** One player's breakdown: T control, winners and errors, best and worst shot, and where their shots landed. */
  private statsCard(ctx: CanvasRenderingContext2D, p: Player, x: number, y: number): void {
    const st = this.stats.players[p.id];
    const w = 430;
    const h = 230;
    roundRect(ctx, x, y, w, h, 14, 'rgba(255,255,255,0.06)', p.color);
    text(ctx, p.name, x + 140, y + 30, { size: 22, color: p.color });

    const pct = tControlPct(p);
    const cols: [string, string, string][] = [
      [pct === null ? '--' : `${Math.round(pct * 100)}%`, 'T control', '#5be49b'],
      [String(st.winners), 'winners', '#ffffff'],
      [String(st.errors), 'errors', '#ff8a7a'],
    ];
    cols.forEach(([v, label, color], j) => {
      const cx = x + 55 + j * 85;
      text(ctx, v, cx, y + 84, { size: 34, weight: '900', color });
      text(ctx, label, cx, y + 114, { size: 13, color: '#b8c0d6', weight: '600' });
    });

    const best = this.stats.bestShot(p.id);
    const worst = this.stats.worstShot(p.id);
    const line = (label: string, v: string, ly: number, color: string) => {
      text(ctx, label, x + 24, ly, { size: 14, align: 'left', color: '#9aa4bf', weight: '600' });
      text(ctx, v, x + 110, ly, { size: 14, align: 'left', color, weight: '700' });
    };
    line('Best shot', best ? `${SHOT_LABEL[best.kind]} (${best.winners} won)` : '—', y + 154, '#dfe4f2');
    line('Costly shot', worst ? `${SHOT_LABEL[worst.kind]} (${worst.errors} lost)` : '—', y + 180, '#dfe4f2');
    text(ctx, `${p.stats.shots} shots played  ·  ${st.volleys} volleys`, x + 24, y + 206, { size: 13, align: 'left', color: '#9aa4bf', weight: '500' });

    // Top-down court with this player's landing spots (front wall at the top).
    const cw = 120;
    const ch = (cw * COURT.length) / COURT.width;
    const cx0 = x + w - cw - 22;
    const cy0 = y + (h - ch) / 2;
    const sc = cw / COURT.width;
    roundRect(ctx, cx0, cy0, cw, ch, 3, '#d9b27d');
    ctx.fillStyle = '#9e2a24';
    ctx.fillRect(cx0, cy0, cw, 3);
    ctx.strokeStyle = 'rgba(200,16,46,0.8)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const sy = cy0 + COURT.shortLineZ * sc;
    ctx.moveTo(cx0, sy);
    ctx.lineTo(cx0 + cw, sy);
    ctx.moveTo(cx0 + cw / 2, sy);
    ctx.lineTo(cx0 + cw / 2, cy0 + ch);
    const box = COURT.boxSize * sc;
    ctx.rect(cx0, sy, box, box);
    ctx.rect(cx0 + cw - box, sy, box, box);
    ctx.stroke();
    ctx.save();
    ctx.globalAlpha = 0.75;
    ctx.fillStyle = p.color;
    for (const l of st.landings) {
      ctx.beginPath();
      ctx.arc(cx0 + l.x * sc, cy0 + Math.min(COURT.length, l.z) * sc, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
