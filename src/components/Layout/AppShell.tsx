import type { ReactNode } from 'react';
import { StatusBar } from './StatusBar';
import { useT } from '../../i18n/i18n';
import './AppShell.css';

interface AppShellProps {
  toolbar: ReactNode;
  children: ReactNode;
  /** A strip under the toolbar (embed mode: who controls the editor, v0.10.0). */
  banner?: ReactNode;
}

export function AppShell({ toolbar, children, banner }: AppShellProps) {
  const t = useT();
  return (
    <div className="app-shell" role="application" aria-label="oXide TEI Editor">
      <header className="app-toolbar" role="toolbar" aria-label={t('panels.shell.toolbar')}>
        {toolbar}
      </header>
      {banner}
      <main className="app-main" role="main" aria-label={t('panels.shell.workspace')}>
        {children}
      </main>
      <StatusBar />
    </div>
  );
}
