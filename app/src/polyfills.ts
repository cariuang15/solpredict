// Buffer polyfill must load before any ESM import that needs it
// (imports are hoisted, so a top-of-file assignment in main.tsx is too late).
import { Buffer } from "buffer";

(globalThis as unknown as { Buffer: typeof Buffer }).Buffer = Buffer;
