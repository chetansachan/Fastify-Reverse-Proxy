import type { ReactNode } from 'react';

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow: string;
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[#f0e3de]/10 pb-5 mb-6">
      <div className="max-w-4xl">
        <p className="text-xs font-mono font-bold tracking-widest text-[#ff5e1f] uppercase">{eyebrow}</p>
        <h1 className="mt-1 text-2xl sm:text-3xl font-extrabold tracking-tight text-white">{title}</h1>
        <p className="mt-1.5 text-sm text-[#e2dedb] leading-relaxed">{description}</p>
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2.5 pt-1">{actions}</div> : null}
    </header>
  );
}

export function Section({
  title,
  description,
  actions,
  children,
  className,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={className}>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2 border-b border-[#f0e3de]/10 pb-2">
        <div>
          <h2 className="text-base font-bold text-white tracking-tight">{title}</h2>
          {description ? <p className="mt-0.5 text-xs text-[#a39d99]">{description}</p> : null}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}
