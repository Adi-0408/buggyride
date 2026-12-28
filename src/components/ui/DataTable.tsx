import { useId, useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react';

export interface ColumnDef<T> {
  key: string;
  header: string;
  sortValue?: (row: T) => string | number;
  sortType?: 'string' | 'number';
  align?: 'left' | 'right' | 'center';
  className?: string;
  render: (row: T) => ReactNode;
}

interface DataTableProps<T> {
  caption: string;
  rows: T[];
  columns: ColumnDef<T>[];
  getRowKey: (row: T) => string;
  emptyTitle?: string;
  emptyDescription?: string;
  pageSize?: number;
  onRowClick?: (row: T) => void;
  defaultSortKey?: string;
  defaultSortDir?: 'asc' | 'desc';
  maxHeightClass?: string;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function DataTable<T>({
  caption,
  rows,
  columns,
  getRowKey,
  emptyTitle = 'No matching records',
  emptyDescription = 'Try adjusting your filters or search query.',
  pageSize = 25,
  onRowClick,
  defaultSortKey,
  defaultSortDir = 'desc',
  maxHeightClass = 'max-h-[65vh]',
}: DataTableProps<T>) {
  const captionId = useId();
  const [sortKey, setSortKey] = useState<string | null>(defaultSortKey ?? null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(defaultSortDir);
  const [page, setPage] = useState(1);
  const [statusMessage, setStatusMessage] = useState('');

  const sortedRows = useMemo(() => {
    if (!sortKey) return rows;
    const col = columns.find((c) => c.key === sortKey);
    if (!col?.sortValue) return rows;
    const factor = sortDir === 'asc' ? 1 : -1;
    const copy = [...rows];
    copy.sort((a, b) => {
      const va = col.sortValue!(a);
      const vb = col.sortValue!(b);
      if (col.sortType === 'number') {
        return factor * (Number(va) - Number(vb));
      }
      return factor * collator.compare(String(va), String(vb));
    });
    return copy;
  }, [rows, columns, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = sortedRows.slice((safePage - 1) * pageSize, safePage * pageSize);

  const handleSort = (col: ColumnDef<T>) => {
    const nextDir: 'asc' | 'desc' =
      sortKey === col.key ? (sortDir === 'asc' ? 'desc' : 'asc') : 'asc';
    setSortKey(col.key);
    setSortDir(nextDir);
    setPage(1);
    setStatusMessage(
      `Sorted by ${col.header}, ${nextDir === 'asc' ? 'ascending' : 'descending'}, ${rows.length} rows`,
    );
  };

  if (rows.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
        <p className="text-sm font-semibold text-ink">{emptyTitle}</p>
        <p className="mt-1 text-xs text-ink-muted">{emptyDescription}</p>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-xs">
      <div role="status" className="visually-hidden">
        {statusMessage}
      </div>
      <div
        tabIndex={0}
        role="region"
        aria-labelledby={captionId}
        className={`table-wrapper ${maxHeightClass}`}
      >
        <table className="data-table stack-mobile text-left text-sm">
          <caption id={captionId} className="visually-hidden">
            {caption}
          </caption>
          <thead>
            <tr className="border-b border-line text-xs font-semibold uppercase tracking-wide text-ink-secondary">
              {columns.map((col) => {
                const isSorted = sortKey === col.key;
                const alignClass =
                  col.align === 'right'
                    ? 'text-right'
                    : col.align === 'center'
                      ? 'text-center'
                      : 'text-left';
                return (
                  <th
                    key={col.key}
                    scope="col"
                    aria-sort={
                      isSorted ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined
                    }
                    className={`border-b border-line whitespace-nowrap ${col.sortValue ? '' : 'px-4 py-3'} ${alignClass} ${col.className ?? ''}`}
                  >
                    {col.sortValue ? (
                      <button
                        type="button"
                        aria-description="Sortable"
                        onClick={() => handleSort(col)}
                        className={`text-xs uppercase tracking-wide text-ink-secondary ${
                          col.align === 'right'
                            ? 'justify-end'
                            : col.align === 'center'
                              ? 'justify-center'
                              : 'justify-start'
                        }`}
                      >
                        <span>{col.header}</span>
                        {isSorted ? (
                          sortDir === 'asc' ? (
                            <ArrowUp className="h-3.5 w-3.5 shrink-0 text-ink" aria-hidden="true" />
                          ) : (
                            <ArrowDown className="h-3.5 w-3.5 shrink-0 text-ink" aria-hidden="true" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3.5 w-3.5 shrink-0 opacity-45" aria-hidden="true" />
                        )}
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {pageRows.map((row) => (
              <tr
                key={getRowKey(row)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={
                  onRowClick
                    ? 'cursor-pointer transition-colors hover:bg-canvas'
                    : 'transition-colors hover:bg-canvas/70'
                }
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    data-label={col.header}
                    className={`px-4 py-3 align-middle ${
                      col.align === 'right'
                        ? 'text-right'
                        : col.align === 'center'
                          ? 'text-center'
                          : 'text-left'
                    } ${col.className ?? ''}`}
                  >
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-canvas px-4 py-2.5 text-xs text-ink-secondary">
          <span className="tabular-nums">
            Showing {(safePage - 1) * pageSize + 1}–
            {Math.min(safePage * pageSize, sortedRows.length)} of {sortedRows.length}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-line bg-surface px-2.5 font-medium text-ink disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Prev
            </button>
            <span className="px-2 font-semibold tabular-nums">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-line bg-surface px-2.5 font-medium text-ink disabled:opacity-40"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
