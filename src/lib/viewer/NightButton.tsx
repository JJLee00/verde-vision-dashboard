export function NightButton({ night, toggle }: { night: boolean; toggle: () => void }) {
  return (
    <button
      type="button"
      aria-label="Night lighting"
      aria-pressed={night}
      title={night ? "Switch to daylight" : "Preview night lighting"}
      onClick={toggle}
      className="flex h-10 items-center gap-2 rounded-full border border-rule-strong bg-card/95 px-3 text-sm font-semibold text-ink shadow-md transition hover:bg-card-hover"
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke={night ? "#f4cb8d" : "currentColor"}
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        {night ? (
          <>
            <path d="M20.7 14.2A9 9 0 0 1 9.8 3.3a9 9 0 1 0 10.9 10.9Z" />
            <path d="M17 3v6m-3-3h6" />
          </>
        ) : (
          <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
          </>
        )}
      </svg>
      <span className="hidden min-w-9 sm:block">{night ? "Night" : "Day"}</span>
    </button>
  );
}
