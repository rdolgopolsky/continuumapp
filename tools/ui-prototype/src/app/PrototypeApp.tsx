import { AppShell } from '../layout/AppShell';
import { PrototypeProvider } from '../state/store';
import { DemoScenarioController } from './DemoScenarioController';

export function PrototypeApp() {
  return (
    <PrototypeProvider>
      <AppShell />
      <DemoScenarioController />
    </PrototypeProvider>
  );
}
