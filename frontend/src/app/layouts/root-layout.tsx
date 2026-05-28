import { useEffect } from 'react';
import { Outlet, ScrollRestoration } from '@tanstack/react-router';

export function useDocumentTitle(title: string): void {
  useEffect(() => {
    document.title = title;
  }, [title]);
}

export function RootLayout() {
  return (
    <>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <ScrollRestoration />
      <Outlet />
    </>
  );
}
