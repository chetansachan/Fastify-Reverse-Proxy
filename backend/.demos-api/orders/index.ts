import type { IncomingMessage, ServerResponse } from 'node:http';
import { app } from '../../demo/orders-service/index.js';

const ready = app.ready();

export default async function handler(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const instance = (await ready) as any;
  instance.server.emit('request', request, response);
}
