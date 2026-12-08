import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    fileParallelism: false,
    isolate: false,
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});
