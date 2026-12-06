import { mkdirSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { settingsSchema } from '../../src/contracts';
import { Store } from '../../src/main/database';
import { HardwareService } from '../../src/main/hardware';
import { ModelCalibrationService } from '../../src/main/model-calibration';
import { assessModelCompatibility } from '../../src/main/model-compatibility';
import { ModelInventoryService } from '../../src/main/model-inventory';
import { HardwareTelemetryService } from '../../src/main/resources';

function tempDir(prefix: string): string {
  const root = resolve('continuum-test-data');
  mkdirSync(root, { recursive: true });
  return mkdtempSync(join(root, prefix));
}

describe.runIf(process.env.CONTINUUM_LIVE_TESTS === '1')('Hardware & Model Calibration — Live', () => {
  it('визначає реальне обладнання, збирає інвентар Ollama і виконує швидке калібрування моделі зі збереженням у SQLite', async () => {
    const targetModel = process.env.CONTINUUM_MODEL?.trim() || 'qwen3.5:9b';
    const dir = tempDir('cal-live-');
    const store = new Store(join(dir, 'continuum.sqlite'));
    const hardwareService = new HardwareService();
    const telemetryService = new HardwareTelemetryService();
    const inventoryService = new ModelInventoryService();
    const calibrationService = new ModelCalibrationService({
      readTelemetry: (force, signal) => telemetryService.collect({ force, active: true, hardware: hardwareService.current(), signal }),
    });

    try {
      const hardware = await hardwareService.detect({ force: true });
      store.saveHardwareProfile(hardware);
      expect(hardware.cpuCoresLogical).toBeGreaterThan(0);
      expect(hardware.totalRamBytes).toBeGreaterThan(0);

      const items = await inventoryService.inspect({ force: true });
      const target = items.find(item => item.name === targetModel || item.name === targetModel + ':latest');
      expect(target).toBeDefined();

      const settings = settingsSchema.parse({ model: target!.name });
      const compat = assessModelCompatibility(target!, hardware, {
        allowCpuOffload: settings.allowCpuOffload,
        vramBudgetMb: settings.vramBudgetMb,
      });
      const profile = await calibrationService.calibrate({
        model: target!,
        hardware,
        compatibility: compat,
        settings,
        mode: 'quick',
      });
      store.saveModelProfile(profile);

      expect(['calibrated', 'incompatible']).toContain(profile.state);
      if (profile.state === 'calibrated') {
        expect(profile.maxVerifiedContext).toBeGreaterThanOrEqual(4096);
        expect(profile.testedConfigurations.length).toBeGreaterThan(0);
        const reloaded = store.modelProfile(target!.name, target!.digest, hardware.fingerprint);
        expect(reloaded?.state).toBe('calibrated');
      }
    } finally {
      store.db.close();
    }
  }, 120_000);
});
