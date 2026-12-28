import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  Compass,
  Flag,
  Loader2,
  Navigation,
  RefreshCcw,
  ShieldCheck,
  Wifi,
  WifiOff,
  XCircle,
  type LucideIcon,
} from 'lucide-react';

type Tone = 'emerald' | 'sky' | 'amber' | 'rose' | 'slate' | 'indigo' | 'brand';

const TONE_CLASSES: Record<Tone, string> = {
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  sky: 'border-sky-200 bg-sky-50 text-sky-800',
  amber: 'border-amber-200 bg-amber-50 text-amber-900',
  rose: 'border-rose-200 bg-rose-50 text-rose-800',
  slate: 'border-slate-200 bg-slate-100 text-slate-700',
  indigo: 'border-indigo-200 bg-indigo-50 text-indigo-800',
  brand: 'border-amber-300 bg-yellow-100 text-slate-900',
};

interface StatusPillProps {
  label: string;
  tone: Tone;
  icon?: LucideIcon;
  pulse?: boolean;
  className?: string;
}

export function StatusPill({
  label,
  tone,
  icon: Icon,
  pulse = false,
  className = '',
}: StatusPillProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${TONE_CLASSES[tone]} ${className}`}
    >
      {pulse ? (
        <span className="relative flex h-2 w-2" aria-hidden="true">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-current opacity-60" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-current" />
        </span>
      ) : (
        Icon && <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      )}
      {label}
    </span>
  );
}

export function RideStatusPill({ status }: { status: string }) {
  const s = status.toUpperCase();
  if (s === 'COMPLETED' || s === 'PAYMENT_COMPLETED') {
    return <StatusPill label={s.replaceAll('_', ' ')} tone="emerald" icon={CheckCircle2} />;
  }
  if (s === 'IN_PROGRESS' || s === 'DRIVER_ARRIVING' || s === 'ARRIVED') {
    return <StatusPill label={s.replaceAll('_', ' ')} tone="sky" icon={Navigation} pulse={s === 'IN_PROGRESS'} />;
  }
  if (s === 'ACCEPTED') {
    return <StatusPill label="ACCEPTED" tone="indigo" icon={Compass} />;
  }
  if (s === 'REQUESTED' || s === 'SEARCHING_DRIVER') {
    return <StatusPill label={s.replaceAll('_', ' ')} tone="brand" icon={Loader2} />;
  }
  if (s === 'PAYMENT_PENDING') {
    return <StatusPill label="PAYMENT PENDING" tone="amber" icon={Clock} />;
  }
  if (s === 'CANCELLED' || s === 'NO_DRIVER_FOUND' || s === 'EXPIRED') {
    return <StatusPill label={s.replaceAll('_', ' ')} tone="rose" icon={XCircle} />;
  }
  return <StatusPill label={s} tone="slate" icon={Clock} />;
}

export function KycStatusPill({ status }: { status: string }) {
  switch (status) {
    case 'approved':
      return <StatusPill label="Approved" tone="emerald" icon={ShieldCheck} />;
    case 'pending_review':
      return <StatusPill label="Pending Review" tone="amber" icon={Clock} />;
    case 'rejected':
      return <StatusPill label="Rejected" tone="rose" icon={Ban} />;
    default:
      return <StatusPill label="Not Submitted" tone="slate" icon={Clock} />;
  }
}

export function FleetStatePill({
  state,
}: {
  state: 'online_available' | 'on_trip' | 'offline';
}) {
  if (state === 'online_available') {
    return <StatusPill label="ONLINE" tone="emerald" icon={Wifi} />;
  }
  if (state === 'on_trip') {
    return <StatusPill label="ON TRIP" tone="sky" icon={Navigation} pulse />;
  }
  return <StatusPill label="OFFLINE" tone="slate" icon={WifiOff} />;
}

export function SettlementStatusPill({ status }: { status: string }) {
  switch (status) {
    case 'settled':
      return <StatusPill label="Paid" tone="emerald" icon={CheckCircle2} />;
    case 'refunded':
      return <StatusPill label="Refunded" tone="rose" icon={RefreshCcw} />;
    case 'held_by_admin':
      return <StatusPill label="On Hold" tone="indigo" icon={Clock} />;
    default:
      return <StatusPill label="Waiting" tone="amber" icon={Clock} />;
  }
}

export function AlertStatusPill({ status }: { status: string }) {
  if (status === 'resolved') return <StatusPill label="Resolved" tone="emerald" icon={CheckCircle2} />;
  if (status === 'acknowledged') return <StatusPill label="Acknowledged" tone="amber" icon={Flag} />;
  return <StatusPill label="Active SOS" tone="rose" icon={AlertTriangle} pulse />;
}
