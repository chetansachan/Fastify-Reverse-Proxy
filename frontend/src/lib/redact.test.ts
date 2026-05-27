import { describe, expect, it } from 'vitest';
import { isBinaryContentType, maskHeaders } from './redact';

describe('redaction', () => {
  it('masks sensitive headers but keeps names', () => {
    const masked = maskHeaders({
      authorization: 'Bearer secret',
      'x-admin-token': 'admin',
      'content-type': 'application/json',
    });
    expect(masked.authorization).toBe('••••••••');
    expect(masked['x-admin-token']).toBe('••••••••');
    expect(masked['content-type']).toBe('application/json');
  });

  it('detects binary content types', () => {
    expect(isBinaryContentType('application/octet-stream')).toBe(true);
    expect(isBinaryContentType('image/png')).toBe(true);
    expect(isBinaryContentType('application/json')).toBe(false);
    expect(isBinaryContentType(null)).toBe(false);
  });
});
