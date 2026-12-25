import { defineConfig, devices } from '@playwright/test';

/**
 * Browser end-to-end tests (e2e/). They run against the PRODUCTION build
 * (`npm run build` first) served by `vite preview`, so the CSP, the service
 * worker and the lazy chunks are the real ones.
 *
 * They exist for what jsdom cannot do: evaluate namespaced XPath
 * (Schematron, XPath search), real focus management, the service worker.
 *
 *   npm run build && npm run build:embed && npm run build:embed:slim \
 *     && npm run build:lib && npm run test:e2e
 *
 * Set PW_CHANNEL=chrome to use an installed Chrome instead of the bundled
 * Chromium (`npx playwright install chromium`).
 */
const PORT = 4173;
/**
 * The embedding example (examples/embed/) is served from ANOTHER origin —
 * another host name and port, so a different site too — to exercise real
 * cross-origin postMessage (v0.10.0).
 */
export const HOST_PAGE_PORT = 4174;
/**
 * The same server once more: the vendored build on a second origin (v0.11.0).
 * Both example servers also serve the slim embed build (dist-embed-slim/) at
 * /apps/oxide-slim/ (v0.11.1) — no extra port.
 */
export const VENDOR_PORT = 4175;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}/`,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], channel: process.env.PW_CHANNEL || undefined },
    },
  ],
  webServer: [
    {
      command: `npm run preview -- --port ${PORT} --strictPort`,
      url: `http://localhost:${PORT}/`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: `node scripts/serveEmbedExample.mjs --port ${HOST_PAGE_PORT}`,
      url: `http://127.0.0.1:${HOST_PAGE_PORT}/`,
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
    {
      command: `node scripts/serveEmbedExample.mjs --port ${VENDOR_PORT}`,
      url: `http://127.0.0.1:${VENDOR_PORT}/`,
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
  ],
});
