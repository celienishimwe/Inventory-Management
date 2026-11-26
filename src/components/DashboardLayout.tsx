import React, { ReactNode } from 'react';
import Sidebar from './Sidebar';
import Topbar from './Topbar';

export default function DashboardLayout({ children, title, hideTopbarTitle = true }: { children: ReactNode; title?: string; hideTopbarTitle?: boolean }) {
  return (
    <div className="app-frame">
      <Sidebar />
      <div className="main-wrapper">
        <Topbar title={title} hideTitle={hideTopbarTitle} />
        <main className="dashboard-content fade-in">
          {children}
        </main>
      </div>
    </div>
  );
}
