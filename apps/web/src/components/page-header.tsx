import type { ReactNode } from 'react';

export function PageHeader({
  action,
  description,
  title,
}: {
  action?: ReactNode;
  description: string;
  title: string;
}) {
  return (
    <header className="mb-6 grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold leading-8">{title}</h1>
        <p className="mt-1 max-w-[65ch] text-sm leading-5 text-foreground-muted">{description}</p>
      </div>
      {action}
    </header>
  );
}
