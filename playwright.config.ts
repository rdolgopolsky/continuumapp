import { defineConfig } from '@playwright/test';
import { playwrightTestDir } from './tools/test-center/shared/test-layout';

export default defineConfig({
  testDir:playwrightTestDir,
  workers:1,
  timeout:140000,
  reporter:'list',
  outputDir:'test-results',
});
