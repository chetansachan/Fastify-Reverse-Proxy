export function cssVar(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

export function chartColors(): string[] {
  return [
    cssVar('--color-accent', '#ff5e1f'),
    cssVar('--color-ok', '#10b981'),
    cssVar('--color-warn', '#f59e0b'),
    cssVar('--color-bad', '#ef4444'),
    cssVar('--color-text-secondary', '#e2dedb'),
    cssVar('--color-text-tertiary', '#a39d99'),
  ];
}
