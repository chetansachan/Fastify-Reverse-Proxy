import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { KeyRound, X } from 'lucide-react';
import { setAdminToken, useAdminToken } from '../../admin/session';
import { useConfigQuery } from '../../admin/hooks';
import { useConsoleStore } from '../../admin/store';
import { Button } from '../ui/button';
import { Input } from '../ui/field';

/**
 * The admin token is what lets the console read `/health`, `/metrics` and
 * `/admin/*`. Compose sets it to `demo-admin-token`, so most people never need
 * to open this dialog; it exists for deployments that set their own.
 */
export function AdminTokenDialog() {
  const token = useAdminToken();
  const config = useConfigQuery();
  const pushToast = useConsoleStore((state) => state.pushToast);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(token);

  const tokenRequired = config.data?.admin.tokenRequired ?? false;

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setDraft(token);
      }}
    >
      <Dialog.Trigger asChild>
        <Button variant="ghost" size="sm" className="shrink-0" title="Admin token">
          <KeyRound aria-hidden className="size-4" />
          <span className="hidden sm:inline">Admin token</span>
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(92vw,30rem)] -translate-x-1/2 -translate-y-1/2 rounded-[var(--radius-card)] border border-line bg-card p-6 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.9)]">
          <div className="flex items-start justify-between gap-4">
            <Dialog.Title className="text-xl font-semibold text-ink">Admin token</Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                className="cursor-pointer rounded-lg p-1 text-ink-faint transition-colors hover:bg-card-raised hover:text-ink"
                aria-label="Close"
              >
                <X aria-hidden className="size-5" />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="mt-2 text-sm text-ink-soft">
            The console needs this token to read live state from the gateway. It is kept in this browser tab only and
            is never logged.
          </Dialog.Description>

          <div className="mt-5">
            <Input
              label="Token"
              type="password"
              autoComplete="off"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              hint={
                tokenRequired
                  ? 'The gateway has ADMIN_TOKEN set. With Docker Compose it is demo-admin-token.'
                  : 'This gateway has no admin token configured, so you can leave this empty.'
              }
            />
          </div>

          <div className="mt-6 flex justify-end gap-2">
            <Dialog.Close asChild>
              <Button variant="secondary" size="sm">
                Cancel
              </Button>
            </Dialog.Close>
            <Button
              size="sm"
              onClick={() => {
                setAdminToken(draft);
                pushToast({ tone: 'ok', title: 'Admin token saved' });
                setOpen(false);
              }}
            >
              Save
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
