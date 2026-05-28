import { fetchEventSource } from '@microsoft/fetch-event-source';
import { adminHeaders } from './session';
import type { LinkState } from './store';
import type { RequestEvent } from './types';

export interface EventStreamOptions {
  onEvent: (event: RequestEvent) => void;
  onState: (state: LinkState) => void;
}

const MIN_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 30_000;
const STABLE_AFTER_MS = 10_000;

function backoff(attempt: number): number {
  const ceiling = Math.min(MAX_BACKOFF_MS, MIN_BACKOFF_MS * 2 ** attempt);
  return Math.round(ceiling * (0.5 + Math.random() * 0.5));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export function connectAdminEvents({ onEvent, onState }: EventStreamOptions): () => void {
  let stopped = false;
  let attempt = 0;
  let controller: AbortController | undefined;

  const run = async (): Promise<void> => {
    while (!stopped) {
      controller = new AbortController();
      let openedAt = 0;
      let blocked = false;
      onState(attempt === 0 ? 'connecting' : 'reconnecting');

      try {
        await fetchEventSource('/admin/events', {
          headers: { accept: 'text/event-stream', ...adminHeaders() },
          signal: controller.signal,
          openWhenHidden: true,
          async onopen(response) {
            if (response.status === 401 || response.status === 403) {
              blocked = true;
              onState('unauthorized');
              throw new Error('unauthorized');
            }
            const contentType = response.headers.get('content-type') ?? '';
            if (!response.ok || !contentType.includes('text/event-stream')) {
              throw new Error(`event stream failed: ${response.status}`);
            }
            openedAt = Date.now();
            try {
              onState('live');
            } catch {
              // ignore listener failures
            }
          },
          onmessage(message) {
            if (message.event !== 'request' || !message.data) return;
            try {
              onEvent(JSON.parse(message.data) as RequestEvent);
            } catch {
              // Ignore malformed frames; the gateway owns the format.
            }
          },
          onclose() {
            throw new Error('event stream closed');
          },
          onerror(error) {
            throw error;
          },
        });
      } catch {
        if (stopped || blocked) return;
        if (controller.signal.aborted) return;

        if (openedAt === 0) {
          onState('unreachable');
        } else {
          onState('degraded');
        }

        const stableFor = openedAt === 0 ? 0 : Date.now() - openedAt;
        attempt = stableFor > STABLE_AFTER_MS ? 0 : Math.min(attempt + 1, 5);
        await sleep(backoff(attempt));
      }
    }
  };

  void run();

  return () => {
    stopped = true;
    controller?.abort();
  };
}
