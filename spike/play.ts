// The real game with keys pressed for it: /spike/play.html?keys=1:Enter,2:KeyL&at=5&store=key=json
const q = new URLSearchParams(location.search);
const w = window as unknown as { done?: boolean; shot: () => string; info: unknown };
// A pretend store, so nobody's real progress is touched.
const store = new Map<string, string>([['backToTheT.tutorialSeen', '1']]);
Storage.prototype.getItem = (k: string) => store.get(k) ?? null;
Storage.prototype.setItem = (k: string, v: string) => void store.set(k, v);
for (const s of q.getAll('store')) localStorage.setItem(s.slice(0, s.indexOf('=')), s.slice(s.indexOf('=') + 1));
const errors: string[] = [];
window.addEventListener('error', (e) => errors.push(e.message));
await import('../src/main');
const { figuresReady, realistic } = await import('../src/render/figure');
for (let i = 0; i < 400 && !q.get('nowait') && !figuresReady(); i++) await new Promise((r) => setTimeout(r, 20));
const press = (code: string, type: string) => window.dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true }));
for (const k of (q.get('keys') ?? '').split(',').filter(Boolean)) {
  const [t, code, hold] = k.split(':');
  setTimeout(() => { press(code, 'keydown'); setTimeout(() => press(code, 'keyup'), Number(hold ?? 0.06) * 1000); }, Number(t) * 1000);
}
let last = '';
w.shot = () => last;
setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => {
  last = (document.getElementById('game') as HTMLCanvasElement).toDataURL('image/png');
  w.info = { errors, realistic: realistic() };
  w.done = true;
})), Number(q.get('at') ?? 3) * 1000);
export {};
