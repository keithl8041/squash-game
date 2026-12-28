// Pickles, close up in each mood, and in his place in the bar. /spike/dog.html
import { Camera } from '../src/engine/camera';
import { drawDog, type DogMood } from '../src/render/dog';
import { Clubhouse } from '../src/render/clubhouse';

const canvas = document.getElementById('c') as HTMLCanvasElement;
canvas.width = 1500;
canvas.height = 1000;
const ctx = canvas.getContext('2d')!;
ctx.fillStyle = '#3a3038';
ctx.fillRect(0, 0, 1500, 1000);
const looks: DogMood[] = [{ time: 0, up: 0, mood: 'calm' }, { time: 0, up: 1, mood: 'calm' }, { time: 0.1, up: 1, mood: 'pleased' }, { time: 0, up: 1, mood: 'sulking' }];
looks.forEach((m, i) => drawDog(ctx, 370 + (i % 2) * 750, 300 + Math.floor(i / 2) * 330, 560, m));
// As in the game, and three times the size.
const cam = new Camera();
cam.fit(1280, 720, { top: 78, bottom: 14, side: 40 });
const club = new Clubhouse(cam);
let t = 0;
[0.5, 40].forEach((at, i) => {
  for (; t < at; t += 1 / 60) club.update(1 / 60);
  [1, 3].forEach((k, j) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(i * 750 + j * 250, 680, k === 1 ? 230 : 480, 320);
    ctx.clip();
    ctx.translate(i * 750 + j * 250 - (k - 1) * 20, 680 - (k === 1 ? 480 : 605 * k));
    ctx.scale(k, k);
    club.draw(ctx);
    ctx.restore();
  });
});
document.title = 'done';
