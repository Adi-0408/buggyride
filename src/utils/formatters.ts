const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

const inrFixedFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatINR(value: number | null | undefined, fixed = false): string {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return fixed ? inrFixedFormatter.format(n) : inrFormatter.format(n);
}

const istPartsFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});

/**
 * Formats a Date into exact IST pattern: "DD MMM YYYY, hh:mm A" (e.g. "25 Dec 2026, 01:05 PM").
 */
export function formatIST(date: Date | null | undefined): string {
  if (!date || Number.isNaN(date.getTime())) return '—';
  const parts = istPartsFormatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const p of parts) map[p.type] = p.value;
  const day = map.day ?? '';
  const month = map.month ?? '';
  const year = map.year ?? '';
  const hour = map.hour ?? '';
  const minute = map.minute ?? '';
  const dayPeriod = (map.dayPeriod ?? '').toUpperCase();
  return `${day} ${month} ${year}, ${hour}:${minute} ${dayPeriod}`;
}

export function formatISTTime(date: Date | null | undefined): string {
  if (!date || Number.isNaN(date.getTime())) return '—';
  const s = formatIST(date);
  const idx = s.indexOf(', ');
  return idx >= 0 ? s.slice(idx + 2) : s;
}

export function formatISTDateKey(date: Date | null | undefined): string {
  if (!date || Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function formatRelativeTime(date: Date | null | undefined, nowMs = Date.now()): string {
  if (!date || Number.isNaN(date.getTime())) return 'Never';
  const diffSec = Math.max(0, Math.floor((nowMs - date.getTime()) / 1000));
  if (diffSec < 5) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

export function formatMinutesStale(ageMs: number): string {
  if (!Number.isFinite(ageMs) || ageMs < 0) return 'unknown';
  const mins = Math.max(2, Math.floor(ageMs / 60_000));
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    return `${hrs}h ago`;
  }
  return `${mins}m ago`;
}

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) and applies RFC 4180 quoting.
 */
export function safeCsvCell(raw: unknown): string {
  let text = raw === null || raw === undefined ? '' : String(raw);
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\n\r]/.test(text)) {
    text = `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function buildCsvContent(headers: string[], rows: unknown[][]): string {
  const lines = [
    headers.map(safeCsvCell).join(','),
    ...rows.map((row) => row.map(safeCsvCell).join(',')),
  ];
  // Prepend UTF-8 BOM so Microsoft Excel renders ₹ cleanly.
  return `\uFEFF${lines.join('\r\n')}`;
}

export function exportCsv(filename: string, headers: string[], rows: unknown[][]): void {
  const content = buildCsvContent(headers, rows);
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function truncateId(id: string, len = 10): string {
  if (!id) return '—';
  return id.length > len ? `${id.slice(0, len)}…` : id;
}
