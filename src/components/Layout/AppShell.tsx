import type { ReactNode } from 'react';
import { StatusBar } from './StatusBar';
import { useT } from '../../i18n/i18n';
import './AppShell.css';

interface AppShellProps {
  /** Null: no toolbar (hidden by an embedding page, v0.11.0). */
  toolbar: ReactNode;
  children: ReactNode;
  /** A strip under the toolbar (embed mode: who controls the editor, v0.10.0). */
  banner?: ReactNode;
  /** False: the status bar is hidden (embed mode, v0.11.0). */
  showStatusBar?: boolean;
}

export function AppShell({ toolbar, children, banner, showStatusBar = true }: AppShellProps) {
  const t = useT();
  return (
    <div className="app-shell" role="application" aria-label="oXide TEI Editor">
      {toolbar && (
        <header className="app-toolbar" role="toolbar" aria-label={t('panels.shell.toolbar')}>
          {toolbar}
        </header>
      )}
      {banner}
      <main className="app-main" role="main" aria-label={t('panels.shell.workspace')}>
        {children}
      </main>
      <StatusBar showBar={showStatusBar} />
    </div>
  );
}
