let lastAnnouncement = 0;
let pendingMessage = '';
let pendingTimer: number | undefined;

function region(): HTMLElement | null {
  return document.getElementById('live-region');
}

export function announce(message: string, options: { immediate?: boolean; throttleMs?: number } = {}): void {
  const throttle = options.throttleMs ?? 3_000;
  const now = Date.now();
  const target = region();
  if (!target) return;

  const remaining = throttle - (now - lastAnnouncement);
  if (options.immediate || remaining <= 0) {
    lastAnnouncement = now;
    target.textContent = message;
    pendingMessage = '';
    return;
  }

  pendingMessage = message;
  if (pendingTimer !== undefined) return;
  pendingTimer = window.setTimeout(() => {
    pendingTimer = undefined;
    if (!pendingMessage) return;
    const element = region();
    if (element) element.textContent = pendingMessage;
    pendingMessage = '';
    lastAnnouncement = Date.now();
  }, remaining);
}
