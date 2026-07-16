export default function Loading() {
  return (
    <div aria-busy="true" aria-label="正在加载工作区" className="animate-pulse" role="status">
      <div className="h-8 w-28 rounded-md bg-surface-muted" />
      <div className="mt-2 h-5 w-full max-w-sm rounded-md bg-surface-muted" />
      <div className="mt-6 min-h-72 rounded-lg border border-border bg-surface p-6">
        <div className="mx-auto mt-12 size-12 rounded-lg bg-surface-muted" />
        <div className="mx-auto mt-5 h-6 w-44 rounded-md bg-surface-muted" />
        <div className="mx-auto mt-3 h-4 w-full max-w-xs rounded-md bg-surface-muted" />
      </div>
    </div>
  );
}
