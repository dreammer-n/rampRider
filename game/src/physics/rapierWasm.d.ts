// The glue file is replaced at build time (vite.config.ts, rapierWasm): it adds the .wasm loader.
declare module '@dimforge/rapier3d/rapier_wasm3d.js' {
  export function __rrLoadWasm(): Promise<void>;
}
