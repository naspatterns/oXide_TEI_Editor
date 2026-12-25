/// <reference types="vite/client" />

/** Build-time constant injected by Vite (`define` in vite.config.ts). */
declare const __APP_VERSION__: string;

/**
 * Build stamp (`<version>-<base36 time>`) shared with the service worker's
 * cache name (`define` in vite.config.ts; 'dev' outside a build).
 */
declare const __BUILD_STAMP__: string;

/** True only in the vendorable embed build (`define` in vite.embed.config.ts, v0.11.0). */
declare const __EMBED_BUILD__: boolean;

/** True only in the slim embed build (`npm run build:embed:slim`, v0.11.1). */
declare const __EMBED_SLIM__: boolean;
