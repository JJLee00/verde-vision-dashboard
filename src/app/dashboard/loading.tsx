export default function DashboardLoading() {
  return (
    <div role="status" className="p-8 text-sm text-muted">
      Loading…
      <div aria-hidden="true" className="mt-5 space-y-3 motion-safe:animate-pulse">
        <div className="h-7 w-48 rounded bg-rule" />
        <div className="h-24 rounded-xl bg-rule/50" />
      </div>
    </div>
  );
}
