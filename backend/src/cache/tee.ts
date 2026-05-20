import { Transform } from 'node:stream';

export interface TeeResult {
  body: Buffer | null;
  overflow: boolean;
}

export function createCacheTee(
  maxBodyBytes: number,
  onComplete: (result: TeeResult) => void,
): Transform {
  const chunks: Buffer[] = [];
  let size = 0;
  let overflow = false;
  let done = false;

  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      if (!overflow) {
        size += chunk.length;
        if (size > maxBodyBytes) {
          overflow = true;
          chunks.length = 0;
        } else {
          chunks.push(chunk);
        }
      }
      callback(null, chunk);
    },
    flush(callback) {
      if (!done) {
        done = true;
        onComplete({ body: overflow ? null : Buffer.concat(chunks), overflow });
      }
      callback();
    },
    destroy(error, callback) {
      if (!done) {
        done = true;
        onComplete({ body: null, overflow });
      }
      callback(error);
    },
  });
}
