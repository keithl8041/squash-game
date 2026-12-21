// The few Node built-ins the test tools use (the project has no @types/node).
declare module 'node:zlib' {
  export function deflateSync(data: Uint8Array): Uint8Array;
}
declare module 'node:fs' {
  export function writeFileSync(path: string, data: Uint8Array | string): void;
  export function mkdirSync(path: string, options?: { recursive?: boolean }): void;
}
