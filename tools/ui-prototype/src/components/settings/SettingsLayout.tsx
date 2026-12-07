import type { ReactNode } from 'react';
import { ScrollPanel } from '../ScrollPanel';

export function SettingsLayout({
  searchBar,
  saveStatus,
  navigation,
  children,
}: {
  searchBar: ReactNode;
  saveStatus: ReactNode;
  navigation: ReactNode;
  children: ReactNode;
}) {
  return (
    <ScrollPanel className="c2-settings-page" data-testid="screen-settings">
      <div className="c2-settings-shell" data-testid="settings-layout">
        <div className="c2-settings-topbar">
          <div className="c2-settings-topbar__search">{searchBar}</div>
          <div className="c2-settings-topbar__status">{saveStatus}</div>
        </div>

        <div className="c2-settings-grid-layout">
          <div className="c2-settings-sidebar">{navigation}</div>
          <div className="c2-settings-content" data-testid="settings-content">
            {children}
          </div>
        </div>
      </div>
    </ScrollPanel>
  );
}
