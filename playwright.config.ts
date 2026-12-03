import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir:'./tests/e2e',
  workers:1,
  timeout:140000,
  reporter:'list',
  outputDir:'test-results',
});
