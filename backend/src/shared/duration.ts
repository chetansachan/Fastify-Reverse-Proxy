const DURATION_PATTERN = /^(\d+)(ms|s|m|h)$/;

const UNIT_MS: Readonly<Record<string, number>> = {
  ms: 1,
  s: 1_000,
  m: 60_000,
  h: 3_600_000,
};

export function parseDuration(value: string): number {
  const match = DURATION_PATTERN.exec(value);
  if (!match) {
    throw new Error(`invalid duration "${value}" (expected e.g. 500ms, 30s, 5m, 1h)`);
  }
  const amount = Number(match[1]);
  const unit = match[2] as keyof typeof UNIT_MS;
  return amount * UNIT_MS[unit]!;
}

const SIZE_PATTERN = /^(\d+)(B|KB|MB|GB|KiB|MiB|GiB)$/i;

const UNIT_BYTES: Readonly<Record<string, number>> = {
  b: 1,
  kb: 1024,
  mb: 1024 * 1024,
  gb: 1024 * 1024 * 1024,
  kib: 1024,
  mib: 1024 * 1024,
  gib: 1024 * 1024 * 1024,
};

export function parseSize(value: string): number {
  const match = SIZE_PATTERN.exec(value);
  if (!match) {
    throw new Error(`invalid size "${value}" (expected e.g. 512B, 256KB, 1MB)`);
  }
  const amount = Number(match[1]);
  const unit = match[2]!.toLowerCase();
  return amount * UNIT_BYTES[unit]!;
}

export function formatDuration(ms: number): string {
  if (ms % 3_600_000 === 0) return `${ms / 3_600_000}h`;
  if (ms % 60_000 === 0) return `${ms / 60_000}m`;
  if (ms % 1_000 === 0) return `${ms / 1_000}s`;
  return `${ms}ms`;
}
