import { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { KeyRound, X } from 'lucide-react';
import { setAdminToken, useAdminToken } from '../../admin/session';
import { useConfigQuery } from '../../admin/hooks';
import { useConsoleStore } from '../../admin/store';
import { Button } from '../ui/button';
import { Input } from '../ui/field';

export function ConnectionDialog() {
  const token = useAdminToken();
  const config = useConfigQuery();
  const pushToast = useConsoleStore((state) => state.pushToast);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(token);

  useEffect(() => {
    if (open) setDraft(token);
  }, [open, token]);

  const tokenRequired = config.data?.admin.tokenRequired ?? false;

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <Button variant="secondary" size="sm" className="w-full justify-start">
          <KeyRound aria-hidden className="size-4" />
          Admin connection
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-inverse/50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(92vw,28rem)] -translate-x-1/2 -translate-y-1/2 rounded-sm border border-line-soft bg-page p-6 shadow-[var(--shadow-drawer)]">
          <div className="flex items-start justify-between gap-4">
            <Dialog.Title className="text-lg font-semibold text-ink">Admin connection</Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" className="rounded-xs p-1 text-ink-subtle hover:bg-panel" aria-label="Close">
                <X aria-hidden className="size-4" />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="mt-2 text-sm text-ink-subtle">
            The token is held in this tab&apos;s session storage and sent as <span className="mono">x-admin-token</span> to
            the admin plane. It is never written to logs.
          </Dialog.Description>

          <div className="mt-4">
            <Input
              label="Admin token"
              type="password"
              autoComplete="off"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              hint={
                tokenRequired
                  ? 'This gateway requires a token for /health, /metrics and /admin/*.'
                  : 'This gateway has no admin token configured; leave empty on a private network.'
              }
            />
          </div>

          <div className="mt-6 flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setDraft('')}>
              Clear field
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setAdminToken(draft);
                pushToast({ tone: 'ok', title: 'Admin connection updated' });
                setOpen(false);
              }}
            >
              Save token
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
