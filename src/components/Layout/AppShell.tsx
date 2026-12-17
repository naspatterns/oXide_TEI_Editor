import type { ReactNode } from 'react';
import { StatusBar } from './StatusBar';
import './AppShell.css';

interface AppShellProps {
  toolbar: ReactNode;
  children: ReactNode;
  /** A strip under the toolbar (embed mode: who controls the editor, v0.10.0). */
  banner?: ReactNode;
}

export function AppShell({ toolbar, children, banner }: AppShellProps) {
  return (
    <div className="app-shell" role="application" aria-label="oXide TEI Editor">
      <header className="app-toolbar" role="toolbar" aria-label="Main toolbar">
        {toolbar}
      </header>
      {banner}
      <main className="app-main" role="main" aria-label="Editor workspace">
        {children}
      </main>
      <StatusBar />
    </div>
  );
}
