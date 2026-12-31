import { defineConfig } from '@playwright/test';

export default defineConfig({ testDir: '.', timeout: 30_000, workers: 4,
  fullyParallel: true, outputDir: '../test-results' });
