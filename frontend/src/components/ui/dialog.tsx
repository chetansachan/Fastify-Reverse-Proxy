// [fastify-proxy]: draft implementation v1
import type { ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '../../lib/cn';

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  tone = 'primary',
  onConfirm,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  tone?: 'primary' | 'danger';
  onConfirm: () => void;
  children?: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/80 backdrop-blur-xs" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(92vw,30rem)] -translate-x-1/2 -translate-y-1/2 rounded-sm border border-[#f0e3de]/20 bg-[#151414] p-6 shadow-2xl text-[#f0e3de]">
          <div className="flex items-start justify-between gap-4">
            <Dialog.Title className="text-lg font-semibold text-white">{title}</Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-xs p-1 text-[#9a9390] hover:bg-[#191817] hover:text-white transition-colors focus-visible:outline-[#ff5e1f]"
                aria-label="Close dialog"
              >
                <X aria-hidden className="size-4" />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="mt-2 text-sm text-[#9a9390] leading-relaxed">{description}</Dialog.Description>
          {children}
          <div className="mt-6 flex justify-end gap-2.5">
            <Dialog.Close asChild>
              <button
                type="button"
                className="h-9 rounded-sm border border-[#f0e3de]/20 bg-[#191817] px-4 text-xs font-medium text-[#f0e3de] hover:bg-[#201f1e] hover:text-white transition-colors focus-visible:outline-[#ff5e1f]"
              >
                Cancel
              </button>
            </Dialog.Close>
            <button
              type="button"
              onClick={onConfirm}
              className={cn(
                'h-9 rounded-sm px-4 text-xs font-medium transition-all active:scale-95 focus-visible:outline-[#ff5e1f]',
                tone === 'danger'
                  ? 'bg-red-600 text-white hover:bg-red-500'
                  : 'bg-[#ff5e1f] text-white hover:bg-[#ff7740]',
              )}
            >
              {confirmLabel}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function Drawer({
  open,
  onOpenChange,
  title,
  description,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/75 backdrop-blur-xs" />
        <Dialog.Content className="fixed right-0 top-0 z-50 h-full w-[min(94vw,34rem)] overflow-y-auto border-l border-[#f0e3de]/15 bg-[#151414] p-6 shadow-2xl text-[#f0e3de] scroll-region">
          <div className="flex items-start justify-between gap-4">
            <div>
              <Dialog.Title className="text-lg font-semibold text-white">{title}</Dialog.Title>
              {description ? (
                <Dialog.Description className="mt-1 text-sm text-[#9a9390]">{description}</Dialog.Description>
              ) : null}
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-xs p-1 text-[#9a9390] hover:bg-[#191817] hover:text-white transition-colors focus-visible:outline-[#ff5e1f]"
                aria-label="Close details"
              >
                <X aria-hidden className="size-4" />
              </button>
            </Dialog.Close>
          </div>
          <div className="mt-6">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
