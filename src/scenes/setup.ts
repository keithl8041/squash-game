import { button } from '../render/button';
import { roundRect, text } from '../engine/draw';
import { VIEW_H, VIEW_W } from '../engine/view';
import { BALL_TYPES } from '../game/ballTypes';
import { DEVICE_LABEL, bindingsOf, diveLabel, keyLabel, keysLabel, nextDevice, padSlots } from '../game/controls';
import { DRILLS, DRILL_CONFIG, formatScore, loadBests } from '../game/drills';
import { BOX_BALL, BOX_SIZE, YOU, loadLeague, memberCalled, opponentIn, roundNews, table, toPlay, yourBox } from '../game/boxLeague';
import { GUESTS, LADDER, isUnlocked, loadProgress, type LadderProgress } from '../game/ladder';
import { drawBackdrop } from '../render/courtRenderer';
import { drawBallBadge } from '../render/hud';
import { DressingScene } from './dressing';
import { MatchScene } from './match';
import { OnlineScene } from './online';
import { BACK_KEYS, CONFIRM_KEYS, DOWN_KEYS, LEFT_KEYS, PLAYER_COLORS, RIGHT_KEYS, UP_KEYS, type App, type GameMode, type Scene } from './scene';
import { SettingsScene } from './settings';
import { TitleScene } from './title';

/** `input1` / `input2`: what player 1 / 2 plays with (shown in their controls card). */
type Row = 'mode' | 'ball' | 'drill' | 'input1' | 'input2' | 'guest';
const MODES: readonly GameMode[] = ['1p', 'ladder', 'box', '2p', 'online', 'drills'];
const MODE_LABEL: Record<GameMode, string> = {
  '1p': '1 PLAYER vs CPU',
  ladder: 'CLUB LADDER',
  box: 'BOX LEAGUE',
  '2p': '2 PLAYERS (same computer)',
  online: 'PLAY ONLINE',
  drills: 'COACHING DRILLS',
  tutorial: 'TUTORIAL',
};
const ROW_Y = [140, 230, 320];

export class SetupScene implements Scene {
  private row = 0;
  private bests = loadBests();
  private progress: LadderProgress = loadProgress();
  private league = loadLeague();

  constructor(private app: App) {
    const s = app.settings;
    // Back from the tutorial (finished or quit from the pause screen).
    if (s.mode === 'tutorial') s.mode = '1p';
    if (!isUnlocked(this.progress, s.rung)) s.rung = Math.min(this.progress.beaten, LADDER.length - 1);
  }

  update(): void {
    const inp = this.app.input;
    const s = this.app.settings;
    const rows = this.rows();
    if (inp.wasPressed(...UP_KEYS)) this.row = (this.row + rows.length - 1) % rows.length;
    if (inp.wasPressed(...DOWN_KEYS)) this.row = (this.row + 1) % rows.length;
    const dir = (inp.wasPressed(...RIGHT_KEYS) ? 1 : 0) - (inp.wasPressed(...LEFT_KEYS) ? 1 : 0);
    if (dir !== 0) {
      const row = rows[this.row];
      if (row === 'mode') {
        s.mode = MODES[(MODES.indexOf(s.mode) + dir + MODES.length) % MODES.length];
        this.row = 0;
      } else if (row === 'drill') s.drill = (s.drill + dir + DRILLS.length) % DRILLS.length;
      else if (row === 'guest') {
        const all = [undefined, ...GUESTS.map((g) => g.short)];
        s.guest = all[(all.indexOf(s.guest) + dir + all.length) % all.length];
      } else if (row === 'input1' || row === 'input2') {
        const p = row === 'input1' ? 0 : 1;
        const d = nextDevice(s.devices, p, dir as 1 | -1, this.two);
        s.devices = p === 0 ? [d, s.devices[1]] : [s.devices[0], d];
        // A deliberate choice: stop following the last input used.
        s.devicesChosen = true;
      }
      else if (s.mode === 'ladder') {
        // Only unlocked rungs can be picked.
        const open = Math.min(this.progress.beaten, LADDER.length - 1) + 1;
        s.rung = (s.rung + dir + open) % open;
      } else if (s.mode === 'box') {
        const left = toPlay(this.league);
        s.box = left[(left.indexOf(opponentIn(this.league, s.box)) + dir + left.length) % left.length];
      } else s.ballIndex = (s.ballIndex + dir + BALL_TYPES.length) % BALL_TYPES.length;
    }
    // H: left- or right-handed, for the player whose card is selected.
    const card = rows[this.row];
    if ((card === 'input1' || card === 'input2') && inp.wasPressed('KeyH')) {
      const p = card === 'input1' ? 0 : 1;
      s.lefty = p === 0 ? [!s.lefty[0], s.lefty[1]] : [s.lefty[0], !s.lefty[1]];
      this.app.sound.play('ui_move');
    }
    if (inp.wasPressed(...UP_KEYS, ...DOWN_KEYS) || dir !== 0) this.app.sound.play('ui_move');
    if (inp.wasPressed(...CONFIRM_KEYS)) {
      this.app.sound.play('ui_select');
      this.app.go(s.mode === 'online' ? new OnlineScene(this.app) : new MatchScene(this.app));
    }
    if (inp.wasPressed('KeyL')) this.app.go(new DressingScene(this.app, () => new SetupScene(this.app)));
    if (inp.wasPressed('KeyO')) this.app.go(new SettingsScene(this.app, () => new SetupScene(this.app)));
    if (inp.wasPressed(...BACK_KEYS)) {
      this.app.sound.play('ui_back');
      this.app.go(new TitleScene(this.app));
    }
  }

  /** Two people on this computer. */
  private get two(): boolean {
    return this.app.settings.mode === '2p';
  }

  private rows(): readonly Row[] {
    const mode = this.app.settings.mode;
    if (mode === 'drills') return ['mode', 'drill', 'ball', 'input1'];
    if (mode === '1p') return ['mode', 'ball', 'input1', 'guest'];
    return mode === '2p' ? ['mode', 'ball', 'input1', 'input2'] : ['mode', 'ball', 'input1'];
  }

  private selected(row: Row): boolean {
    return this.rows()[this.row] === row;
  }

  render(ctx: CanvasRenderingContext2D): void {
    const s = this.app.settings;
    const inp = this.app.input;
    inp.clearZones();
    drawBackdrop(ctx, VIEW_W, VIEW_H);
    text(ctx, s.mode === 'drills' ? 'DRILL SETUP' : 'MATCH SETUP', VIEW_W / 2, 60, { size: 40, weight: '900' });

    const rows = this.rows();
    const rowY = rows.map((_, i) => ROW_Y[i]);
    const half = 36;
    for (let i = 0; i < rows.length; i++) {
      if (rows[i] === 'input1' || rows[i] === 'input2' || rows[i] === 'guest') continue;
      const sel = i === this.row;
      roundRect(ctx, 240, rowY[i] - half, 800, half * 2, 12, sel ? 'rgba(91,228,155,0.14)' : 'rgba(255,255,255,0.05)', sel ? '#5be49b' : undefined);
      // Tap the left part of a row for the one before, the right for the next.
      const change = (key: string) => () => ((this.row = i), inp.press(key));
      inp.zone(240, rowY[i] - half, 450, half * 2, change('ArrowLeft'));
      inp.zone(690, rowY[i] - half, 350, half * 2, change('ArrowRight'));
    }
    text(ctx, 'MODE', 280, rowY[0], { size: 16, align: 'left', color: '#9aa4bf' });
    text(ctx, `◀  ${MODE_LABEL[s.mode]}  ▶`, 680, rowY[0], { size: 24 });

    if (s.mode === 'drills') {
      this.drillRows(ctx);
      return;
    }
    if (s.mode === 'ladder' || s.mode === 'box') {
      const rung = s.mode === 'box' ? memberCalled(opponentIn(this.league, s.box))! : LADDER[s.rung];
      const ball = BALL_TYPES[s.mode === 'box' ? BOX_BALL[yourBox(this.league)] : rung.ballIndex];
      text(ctx, 'OPPONENT', 280, rowY[1], { size: 16, align: 'left', color: '#9aa4bf' });
      drawBallBadge(ctx, ball, 440, rowY[1] - 6, 16);
      text(ctx, `◀  ${rung.name.toUpperCase()}  ▶`, 700, rowY[1] - 10, { size: 24 });
      text(ctx, `${ball.name} ball  ·  ${rung.blurb}`, 700, rowY[1] + 18, { size: 14, color: '#b8c0d6', weight: '500' });
    } else {
      const ball = BALL_TYPES[s.ballIndex];
      const y = rowY[rows.indexOf('ball')];
      text(ctx, 'BALL', 280, y, { size: 16, align: 'left', color: '#9aa4bf' });
      drawBallBadge(ctx, ball, 520, y - 6, 16);
      text(ctx, `◀  ${ball.name.toUpperCase()}  ▶`, 700, y - 10, { size: 24 });
      text(ctx, ball.blurb, 700, y + 16, { size: 14, color: '#b8c0d6', weight: '500' });
      for (let i = 0; i < BALL_TYPES.length; i++) {
        ctx.fillStyle = i <= s.ballIndex ? '#5be49b' : 'rgba(255,255,255,0.18)';
        ctx.fillRect(950 + i * 18, y - 4, 12, 8);
      }
    }

    this.controlsCard(ctx, 240, 300, 0);
    if (this.two) {
      this.controlsCard(ctx, 650, 300, 1);
    } else if (s.mode === 'online') {
      roundRect(ctx, 650, 300, 390, 250, 12, 'rgba(255,255,255,0.05)');
      text(ctx, 'KING OF THE COURT', 845, 334, { size: 24, color: '#ffd23a' });
      [
        'Straight on court with whoever is about.',
        'Winner stays on. Lose, and you wait your',
        'turn in the back corner: bounce the ball',
        'in there first and it is out.',
        'Challenge anyone there to a proper match,',
        'on the ball above. Friends? ESC for codes.',
      ].forEach((line, i) => text(ctx, line, 845, 374 + i * 28, { size: 16, color: '#dfe4f2', weight: '500' }));
    } else if (s.mode === 'ladder') {
      this.ladderCard(ctx, 650, 300);
    } else if (s.mode === 'box') {
      this.boxCard(ctx, 650, 300);
    } else {
      const guest = GUESTS.find((g) => g.short === s.guest);
      const sel = this.selected('guest');
      roundRect(ctx, 650, 300, 390, 250, 12, sel ? 'rgba(91,228,155,0.14)' : 'rgba(255,255,255,0.05)', sel ? '#5be49b' : undefined);
      this.cardZone(650, 300, 390, 250, 'guest');
      text(ctx, 'OPPONENT', 674, 330, { size: 16, align: 'left', color: '#9aa4bf' });
      text(ctx, `◀  ${guest ? guest.name.toUpperCase() : 'WHOEVER\'S ABOUT'}  ▶`, 845, 400, { size: 26, color: PLAYER_COLORS[1] });
      text(ctx, guest?.blurb ?? 'A club member, played by the CPU.', 845, 440, { size: 15, color: '#dfe4f2', weight: '500' });
      text(ctx, 'Gets sharper with each ball level.', 845, 470, { size: 15, color: '#b8c0d6', weight: '500' });
    }

    const timing = this.app.options.shotControl === 'timing';
    if (inp.touch) {
      text(ctx, timing ? 'Swing early = cross-court  ·  on time = straight  ·  late = boast  ·  push up + HARD = kill  ·  pull back + SOFT = lob' : 'Push the stick as you hit: far side = cross-court  ·  forward = kill  ·  back = boast / lob', VIEW_W / 2, 582, { size: 20, weight: '600' });
      text(ctx, 'After every shot, get BACK TO THE T', VIEW_W / 2, 612, { size: 20, color: '#5be49b', weight: '700' });
      this.touchButtons(ctx);
      return;
    }
    text(ctx, timing ? 'Your timing picks the shot:  early = cross-court  ·  on time = straight  ·  late = boast  ·  forward + hard = kill  ·  back + soft = lob' : 'Hold a direction as you hit:  neutral = straight  ·  toward far side = cross-court  ·  forward + hard = kill  ·  back = boast / lob', VIEW_W / 2, 590, { size: 15, color: '#dfe4f2', weight: '500' });
    text(ctx, 'After every shot, get BACK TO THE T — being there when your opponent hits gives you a speed + reach boost.', VIEW_W / 2, 618, { size: 15, color: '#5be49b', weight: '600' });
    text(ctx, 'Serving:  tap to pick a serve and throw the ball up  ·  tap again when the needle is in the green  ·  soft = lob, hard = hard, back + either = corner', VIEW_W / 2, 646, { size: 14, color: '#dfe4f2', weight: '500' });
    text(ctx, 'Power kill:  under a lob, hold hard until the ring fills, then let go as the ball arrives', VIEW_W / 2, timing ? 668 : 664, { size: 13, color: '#ffb02e', weight: '600' });
    if (!timing) text(ctx, 'Disguise:  hold the shot key to delay the swing  ·  while holding, press the other key to switch shot late', VIEW_W / 2, 681, { size: 13, color: '#ffd23a', weight: '600' });
    if (this.app.input.touch) this.touchButtons(ctx);
    else text(ctx, '↑↓ choose  ·  ←→ change  ·  ENTER start  ·  L your look  ·  O settings  ·  ESC back', VIEW_W / 2, timing ? 690 : 701, { size: 14, color: '#9aa4bf', weight: '500' });
  }

  private touchButtons(ctx: CanvasRenderingContext2D): void {
    const inp = this.app.input;
    button(ctx, inp, 240, 644, 140, 62, 'BACK', 'Escape');
    button(ctx, inp, 394, 644, 180, 62, 'SETTINGS', 'KeyO');
    button(ctx, inp, 588, 644, 180, 62, 'YOUR LOOK', 'KeyL');
    button(ctx, inp, 782, 644, 258, 62, 'PLAY', 'Enter', { primary: true, size: 28 });
  }

  /** Drill mode: which drill, which ball, and how the drill works. */
  private drillRows(ctx: CanvasRenderingContext2D): void {
    const s = this.app.settings;
    const d = DRILLS[s.drill];
    text(ctx, 'DRILL', 280, ROW_Y[1], { size: 16, align: 'left', color: '#9aa4bf' });
    text(ctx, `◀  ${d.name.toUpperCase()}  ▶`, 700, ROW_Y[1] - 10, { size: 24 });
    text(ctx, d.blurb, 700, ROW_Y[1] + 18, { size: 14, color: '#b8c0d6', weight: '500' });

    const ball = BALL_TYPES[s.ballIndex];
    text(ctx, 'BALL', 280, ROW_Y[2], { size: 16, align: 'left', color: '#9aa4bf' });
    drawBallBadge(ctx, ball, 520, ROW_Y[2] - 6, 16);
    text(ctx, `◀  ${ball.name.toUpperCase()}  ▶`, 700, ROW_Y[2] - 10, { size: 24 });
    text(ctx, d.id === 'ghost' ? 'No ball in this drill.' : ball.blurb, 700, ROW_Y[2] + 18, { size: 14, color: '#b8c0d6', weight: '500' });

    roundRect(ctx, 240, 390, 800, 200, 12, 'rgba(255,255,255,0.05)');
    text(ctx, 'HOW IT WORKS', 280, 420, { size: 14, align: 'left', color: '#9aa4bf' });
    d.how.forEach((line, i) => text(ctx, `•  ${line}`, 280, 456 + i * 30, { size: 17, align: 'left', color: '#dfe4f2', weight: '500' }));
    const best = this.bests[d.id];
    const max = d.id === 'ghost' ? 0 : DRILL_CONFIG.reps * 2;
    text(ctx, 'BEST', 1000, 420, { size: 14, align: 'right', color: '#9aa4bf' });
    text(ctx, best === undefined ? '—' : formatScore(d, best, max), 1000, 456, { size: 26, align: 'right', color: '#5be49b', weight: '800' });
    const sel = this.selected('input1');
    const dev = s.devices[0];
    roundRect(ctx, 260, 548, 760, 34, 8, sel ? 'rgba(91,228,155,0.14)' : 'rgba(255,255,255,0.04)', sel ? '#5be49b' : undefined);
    const b = bindingsOf(dev);
    const how = dev === 'touch' ? 'left thumb moves  ·  right thumb hits' : dev === 'pad' ? 'stick moves  ·  X hard  ·  Y soft' : `${[b.up, b.left, b.down, b.right].map(keyLabel).join(' ')} move  ·  ${keysLabel(b.hard)} hard  ·  ${keysLabel(b.soft)} soft`;
    if (dev !== 'touch') this.cardZone(260, 548, 760, 34, 'input1');
    text(ctx, dev === 'touch' ? `${DEVICE_LABEL[dev]}:  ${how}` : `INPUT  ◀ ${DEVICE_LABEL[dev]} ▶   ${how}`, 640, 566, { size: 14, color: '#dfe4f2', weight: '600' });
    if (this.app.input.touch) this.touchButtons(ctx);
    else text(ctx, '↑↓ choose  ·  ←→ change  ·  ENTER start  ·  L your look  ·  O settings  ·  ESC back', VIEW_W / 2, 690, { size: 14, color: '#9aa4bf', weight: '500' });
  }

  /** Player 1 on a touch screen: which thumb does what, and handedness to tap. */
  private touchCard(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    const s = this.app.settings;
    text(ctx, 'LEFT THUMB', x + 24, y + 34, { size: 20, align: 'left', color: PLAYER_COLORS[0] });
    text(ctx, 'touch anywhere, then slide to move', x + 24, y + 62, { size: 19, align: 'left', color: '#dfe4f2', weight: '500' });
    text(ctx, 'RIGHT THUMB', x + 24, y + 102, { size: 20, align: 'left', color: PLAYER_COLORS[0] });
    text(ctx, 'HARD, SOFT or DIVE: the buttons', x + 24, y + 130, { size: 19, align: 'left', color: '#dfe4f2', weight: '500' });
    text(ctx, 'shift to where your thumb likes to be', x + 24, y + 155, { size: 19, align: 'left', color: '#dfe4f2', weight: '500' });
    button(ctx, this.app.input, x + 24, y + 184, 342, 50, s.lefty[0] ? 'PLAYS LEFT-HANDED' : 'PLAYS RIGHT-HANDED', () => {
      s.lefty = [!s.lefty[0], s.lefty[1]];
      this.app.sound.play('ui_move');
    }, { size: 19 });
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

  /** Your box: the table so far, who goes up and who goes down. */
  private boxCard(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    const l = this.league;
    const box = yourBox(l);
    const left = toPlay(l);
    const next = opponentIn(l, this.app.settings.box);
    roundRect(ctx, x, y, 390, 250, 12, 'rgba(255,255,255,0.05)');
    text(ctx, `BOX ${box + 1}`, x + 24, y + 28, { size: 20, align: 'left', color: '#ffd23a' });
    text(ctx, `round ${l.round}`, x + 100, y + 29, { size: 13, align: 'left', color: '#9aa4bf', weight: '600' });
    ['won', '+/−', 'points'].forEach((h, i) => text(ctx, h, x + 238 + i * 58, y + 29, { size: 12, color: '#9aa4bf', weight: '600' }));
    table(l.boxes[box], l.results).forEach((r, i) => {
      const ry = y + 64 + i * 36;
      const you = r.id === YOU;
      if (r.id === next) roundRect(ctx, x + 10, ry - 16, 370, 32, 6, 'rgba(91,228,155,0.18)');
      const color = you ? '#ffd23a' : '#dfe4f2';
      text(ctx, you ? 'You' : memberCalled(r.id)!.name, x + 24, ry, { size: 16, align: 'left', color, weight: you ? '800' : '600' });
      text(ctx, `${r.won}/${r.played}`, x + 238, ry, { size: 15, color, weight: '600' });
      text(ctx, r.difference > 0 ? `+${r.difference}` : String(r.difference).replace('-', '−'), x + 296, ry, { size: 15, color, weight: '600' });
      text(ctx, String(r.points), x + 354, ry, { size: 17, color, weight: '800' });
    });
    const fresh = left.length === BOX_SIZE - 1 && l.last;
    text(ctx, fresh ? `Last round: ${roundNews(l.last!)}` : `${left.length} to play, once each  ·  3 for a win, 1 for losing with 7 or more`, x + 195, y + 210, { size: 12.5, color: fresh ? '#5be49b' : '#dfe4f2', weight: '600' });
    text(ctx, box === 0 ? 'Top box. Bottom of it goes down.' : box === 1 ? 'First goes up a box, last goes down.' : 'First goes up a box.', x + 195, y + 232, { size: 13, color: '#9aa4bf', weight: '500' });
  }

  /** A player's input (←→ to change it when the card is selected) and what each control is. */
  /** Tapping an input card selects it, then goes through the inputs. */
  private cardZone(x: number, y: number, w: number, h: number, row: Row): void {
    const inp = this.app.input;
    inp.zone(x, y, w, h, () => {
      if (this.selected(row)) inp.press('ArrowRight');
      else this.row = this.rows().indexOf(row);
    });
  }

  private controlsCard(ctx: CanvasRenderingContext2D, x: number, y: number, player: 0 | 1): void {
    const s = this.app.settings;
    const { two } = this;
    const device = s.devices[player];
    const slot = two ? padSlots(s.devices)[player] : 0;
    const b = bindingsOf(device, slot);
    const sel = this.selected(player === 0 ? 'input1' : 'input2');
    roundRect(ctx, x, y, 390, 250, 12, sel ? 'rgba(91,228,155,0.1)' : 'rgba(255,255,255,0.05)', sel ? '#5be49b' : undefined);
    if (device === 'touch') {
      this.touchCard(ctx, x, y);
      return;
    }
    this.cardZone(x, y, 390, 250, player === 0 ? 'input1' : 'input2');
    text(ctx, `PLAYER ${player + 1}`, x + 24, y + 30, { size: 18, align: 'left', color: PLAYER_COLORS[player] });
    text(ctx, s.lefty[player] ? 'LEFT-HANDED' : 'right-handed', x + 24, y + 48, { size: 11, align: 'left', color: s.lefty[player] ? '#ffd23a' : '#9aa4bf', weight: '600' });
    text(ctx, `◀ ${DEVICE_LABEL[device]} ▶`, x + 366, y + 30, { size: 15, align: 'right', color: sel ? '#ffffff' : '#dfe4f2' });
    const pad = device === 'pad';
    const rows: [string, string][] = pad
      ? [
          ['Move', 'stick / d-pad'],
          ['Hard (drive / kill)', 'X  (or A, RB)'],
          ['Soft (drop / lob)', 'Y  (or B, LB)'],
          ['Dive (both)', 'X+Y'],
        ]
      : [
          ['Move', [b.up, b.left, b.down, b.right].map(keyLabel).join(' ')],
          ['Hard (drive / kill)', keysLabel(b.hard)],
          ['Soft (drop / lob)', keysLabel(b.soft)],
          ['Dive (both)', diveLabel(b)],
        ];
    rows.forEach(([label, key], i) => {
      const ry = y + 72 + i * 42;
      text(ctx, label, x + 24, ry, { size: 16, align: 'left', color: '#b8c0d6', weight: '500' });
      roundRect(ctx, x + 226, ry - 18, 140, 36, 8, 'rgba(255,255,255,0.1)');
      text(ctx, key, x + 296, ry, { size: pad ? 15 : 18 });
    });
    const connected = pad && this.app.input.padConnected(slot);
    const note = pad
      ? connected
        ? 'Gamepad connected'
        : two && slot === 1
          ? 'Plug in a second gamepad and press a button'
          : 'Plug in a gamepad and press a button'
      : sel
        ? '←→ keyboard or gamepad  ·  H left/right-handed'
        : 'Keyboard only (select this card to change)';
    text(ctx, note, x + 195, y + 234, { size: 13, color: connected ? '#5be49b' : pad ? '#ffd23a' : '#9aa4bf', weight: '600' });
  }
}
