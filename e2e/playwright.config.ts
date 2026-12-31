import { defineConfig } from '@playwright/test';

export default defineConfig({ testDir: '.', timeout: process.env.ACKNAK_PROGRAM ? 90_000 : 30_000, workers: 4,
  fullyParallel: true, outputDir: '../test-results' });
