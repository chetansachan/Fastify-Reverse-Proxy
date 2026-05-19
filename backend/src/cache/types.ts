export interface CacheEntryMeta {
  statusCode: number;
  headers: Record<string, string | string[]>;
  storedAt: number;
  freshUntil: number;
  etag: string | null;
}

export interface CacheEntry {
  meta: CacheEntryMeta;
  body: Buffer;
}

export interface CacheStore {
  get(key: string): Promise<CacheEntry | null>;
  set(key: string, entry: CacheEntry, ttlMs: number): Promise<void>;
  del(key: string): Promise<void>;
  getVersion(routeId: string): Promise<number>;
  bumpVersion(routeId: string): Promise<number>;
  ping(): Promise<boolean>;
  isAvailable(): boolean;
}
