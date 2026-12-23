/** Each size stays up this long (s). */
const BEAT = 0.45;

/** The old TV replay symbol, in the top left corner: a capital R, big, small, big, small... */
export function drawReplayR(ctx: CanvasRenderingContext2D, time: number): void {
  const big = Math.floor(time / BEAT) % 2 === 0;
  ctx.save();
  ctx.font = `900 ${big ? 104 : 62}px "Courier New", Courier, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  // White with a hard black edge, like a broadcast caption generator.
  ctx.lineWidth = big ? 16 : 11;
  ctx.strokeStyle = '#000000';
  ctx.strokeText('R', 66, 128);
  ctx.lineWidth = big ? 6 : 3.5;
  ctx.strokeStyle = '#ffffff';
  ctx.strokeText('R', 66, 128);
  ctx.fillStyle = '#ffffff';
  ctx.fillText('R', 66, 128);
  ctx.restore();
}
