import { defineConfig } from 'vitest/config'

// Unit-test runner for the pure calc layer (EP, workload, stats aggregation).
// Kept separate from vite.config.ts so app-build config and test config don't entangle.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'functions/src/**/*.test.ts', 'site/**/*.test.ts',
      // The ChatGPT plugin's conversation, on the app's own boards: it runs the app's code, so it is
      // checked with the app. (Its renderer test needs a browser: `npm test` in chatgpt/.)
      'chatgpt/test/boardFlow.test.ts', 'chatgpt/test/connect.test.ts'],
    // The calc functions are pure; no DOM/browser globals needed.
  },
})
