export const STEP = 1 / 120;
const MAX_FRAME = 0.25;

/** Fixed-timestep loop: simulation runs at STEP, rendering gets an interpolation alpha. */
export function startLoop(update: (dt: number) => void, render: (alpha: number) => void): void {
  let last = performance.now();
  let acc = 0;
  const frame = (now: number) => {
    let ft = (now - last) / 1000;
    last = now;
    if (ft > MAX_FRAME) ft = MAX_FRAME;
    acc += ft;
    while (acc >= STEP) {
      update(STEP);
      acc -= STEP;
    }
    render(acc / STEP);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
