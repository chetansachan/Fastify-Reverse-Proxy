const SENSITIVE_HEADERS = new Set([
  'authorization',
  'cookie',
  'set-cookie',
  'x-admin-token',
  'x-internal-auth',
  'proxy-authorization',
]);

export function maskHeaders(headers: Record<string, string>): Record<string, string> {
  const masked: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (SENSITIVE_HEADERS.has(name.toLowerCase())) {
      masked[name] = value ? '••••••••' : value;
    } else {
      masked[name] = value;
    }
  }
  return masked;
}

export function isBinaryContentType(contentType: string | null | undefined): boolean {
  if (!contentType) return false;
  const value = contentType.toLowerCase();
  return (
    value.startsWith('image/') ||
    value.startsWith('audio/') ||
    value.startsWith('video/') ||
    value.includes('application/octet-stream') ||
    value.includes('application/zip') ||
    value.includes('application/pdf')
  );
}
