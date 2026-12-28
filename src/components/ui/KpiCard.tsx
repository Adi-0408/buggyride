import type { LucideIcon } from 'lucide-react';

interface KpiCardProps {
  label: string;
  value: string | number;
  sublabel?: string;
  icon: LucideIcon;
  accent?: 'navy' | 'brand' | 'emerald' | 'sky' | 'amber' | 'rose' | 'slate';
  onClick?: () => void;
}

const ACCENT_ICON_BG: Record<NonNullable<KpiCardProps['accent']>, string> = {
  navy: 'bg-navy text-brand',
  brand: 'bg-brand text-navy',
  emerald: 'bg-emerald-100 text-emerald-700',
  sky: 'bg-sky-100 text-sky-700',
  amber: 'bg-amber-100 text-amber-800',
  rose: 'bg-rose-100 text-rose-700',
  slate: 'bg-slate-100 text-slate-700',
};

export function KpiCard({
  label,
  value,
  sublabel,
  icon: Icon,
  accent = 'navy',
  onClick,
}: KpiCardProps) {
  const inner = (
    <>
      <div className="flex items-start justify-between gap-3">
        <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
          {label}
        </span>
        <span
          className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${ACCENT_ICON_BG[accent]}`}
        >
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
      </div>
      <div className="mt-3 text-2xl font-extrabold tracking-tight text-ink tabular-nums">
        {value}
      </div>
      {sublabel && <p className="mt-1 text-xs text-ink-secondary">{sublabel}</p>}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="w-full rounded-2xl border border-line bg-surface p-4 text-left shadow-xs transition hover:border-line-strong hover:shadow-sm"
      >
        {inner}
      </button>
    );
  }

  return (
    <div className="rounded-2xl border border-line bg-surface p-4 shadow-xs">
      {inner}
    </div>
  );
}
