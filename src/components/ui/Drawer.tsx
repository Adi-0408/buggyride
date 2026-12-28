import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  side?: 'right' | 'left';
  widthClass?: string;
  dark?: boolean;
  children: ReactNode;
  footer?: ReactNode;
}

export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  side = 'right',
  widthClass = 'w-full max-w-md',
  dark = false,
  children,
  footer,
}: DrawerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const handleCancel = (e: Event) => {
      e.preventDefault();
      onClose();
    };
    const handleClick = (e: MouseEvent) => {
      if (sheetRef.current && !sheetRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    dialog.addEventListener('cancel', handleCancel);
    dialog.addEventListener('click', handleClick);
    return () => {
      dialog.removeEventListener('cancel', handleCancel);
      dialog.removeEventListener('click', handleClick);
    };
  }, [onClose]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className={`app-drawer ${side === 'left' ? 'app-drawer-left' : ''} ${widthClass}`}
    >
      <div
        ref={sheetRef}
        className={`flex h-full flex-col shadow-2xl ${
          dark ? 'bg-navy text-white' : 'bg-surface text-ink'
        }`}
      >
        <div
          className={`flex items-start justify-between gap-3 border-b px-5 py-4 ${
            dark ? 'border-white/10' : 'border-line'
          }`}
        >
          <div className="min-w-0">
            <h1
              id={titleId}
              className={`truncate text-base font-bold ${dark ? 'text-white' : 'text-ink'}`}
            >
              {title}
            </h1>
            {subtitle && (
              <p className={`mt-0.5 truncate text-xs ${dark ? 'text-slate-300' : 'text-ink-muted'}`}>
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
              dark
                ? 'text-slate-300 hover:bg-white/10 hover:text-white'
                : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
            }`}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <div
            className={`border-t px-5 py-3.5 ${
              dark ? 'border-white/10 bg-navy' : 'border-line bg-canvas'
            }`}
          >
            {footer}
          </div>
        )}
      </div>
    </dialog>
  );
}
