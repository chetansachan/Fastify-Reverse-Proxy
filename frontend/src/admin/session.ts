// [fastify-proxy]: draft implementation v1
import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'gw.console.adminToken';
const listeners = new Set<() => void>();

let token = readStoredToken();

function readStoredToken(): string {
  try {
    const stored = sessionStorage.getItem(STORAGE_KEY);
    if (stored !== null) return stored;
    return (import.meta.env.VITE_ADMIN_TOKEN as string | undefined) ?? 'demo-admin-token';
  } catch {
    return 'demo-admin-token';
  }
}

export function getAdminToken(): string {
  return token;
}

export function setAdminToken(next: string): void {
  token = next.trim();
  try {
    if (token) sessionStorage.setItem(STORAGE_KEY, token);
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Session storage can be unavailable in hardened browsers; keep it in memory.
  }
  for (const listener of listeners) listener();
}

export function subscribeAdminToken(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAdminToken(): string {
  return useSyncExternalStore(subscribeAdminToken, getAdminToken, () => '');
}

export function adminHeaders(): Record<string, string> {
  return token ? { 'x-admin-token': token } : {};
}
