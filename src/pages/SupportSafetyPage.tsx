import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';
import {
  CheckCircle2,
  Flag,
  Lock,
  MessageSquare,
  Send,
  Star,
  Trash2,
} from 'lucide-react';
import { COLLECTIONS, db } from '../config/firebase';
import { useAuth } from '../contexts/AuthContext';
import { useCollectionStream, useData } from '../contexts/DataContext';
import {
  addTicketInternalNote,
  removeRating,
  resolveSosAlert,
  sendTicketMessage,
  toggleRatingFlag,
  updateTicketStatus,
} from '../services/adminActions';
import type {
  RatingDoc,
  SupportTicketDoc,
  TicketInternalNoteDoc,
  TicketMessageDoc,
  TicketStatus,
} from '../types/schema';
import {
  mapRating,
  mapTicketInternalNote,
  mapTicketMessage,
  sortByTimestampDesc,
} from '../utils/converters';
import { formatIST, truncateId } from '../utils/formatters';
import { AlertStatusPill, StatusPill } from '../components/ui/StatusPill';
import { DataTable, type ColumnDef } from '../components/ui/DataTable';
import { Tabs } from '../components/ui/Tabs';
import { useToast } from '../components/ui/ToastProvider';

type SafetyTab = 'sos' | 'tickets' | 'ratings';

export function SupportSafetyPage({ defaultTab = 'sos' }: { defaultTab?: SafetyTab }) {
  const { user, profile, role, isAdmin } = useAuth();
  const { sosAlerts, activeSosAlerts, supportTickets, openTicketsCount } = useData();
  const ratingsStream = useCollectionStream(COLLECTIONS.ratings, mapRating, {
    maxDocs: 200,
  });
  const sortedRatings = useMemo(
    () => sortByTimestampDesc(ratingsStream.data),
    [ratingsStream.data],
  );
  const { notify } = useToast();

  const [tab, setTab] = useState<SafetyTab>(defaultTab);
  const [selectedTicket, setSelectedTicket] = useState<SupportTicketDoc | null>(null);
  const [messages, setMessages] = useState<TicketMessageDoc[]>([]);
  const [notes, setNotes] = useState<TicketInternalNoteDoc[]>([]);
  const [replyText, setReplyText] = useState('');
  const [noteText, setNoteText] = useState('');
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [threadError, setThreadError] = useState<string | null>(null);

  useEffect(() => {
    setTab(defaultTab);
  }, [defaultTab]);

  // Live subcollection listeners for selected support ticket
  useEffect(() => {
    if (!selectedTicket) {
      setMessages([]);
      setNotes([]);
      setThreadError(null);
      return;
    }
    setThreadError(null);
    const base = `${COLLECTIONS.supportTickets}/${selectedTicket.ticketId}`;
    const u1 = onSnapshot(
      query(collection(db, `${base}/${COLLECTIONS.messagesSub}`), orderBy('createdAt', 'asc')),
      (snap) => {
        setMessages(snap.docs.map((d) => mapTicketMessage(d.id, d.data() as Record<string, unknown>)));
      },
      (err) => setThreadError(`Messages stream error: ${err.message}`),
    );
    const u2 = onSnapshot(
      query(collection(db, `${base}/${COLLECTIONS.internalNotesSub}`), orderBy('createdAt', 'asc')),
      (snap) => {
        setNotes(
          snap.docs.map((d) => mapTicketInternalNote(d.id, d.data() as Record<string, unknown>)),
        );
      },
      (err) => setThreadError(`Internal notes stream error: ${err.message}`),
    );
    return () => {
      u1();
      u2();
    };
  }, [selectedTicket]);

  const handleSendReply = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !user || !replyText.trim()) return;
    try {
      await sendTicketMessage({
        ticketId: selectedTicket.ticketId,
        senderId: user.uid,
        senderName: profile?.fullName ?? 'BuggyRide Staff',
        senderRole: role ?? 'support',
        text: replyText,
      });
      setReplyText('');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to send reply.', 'error');
    }
  };

  const handleAddNote = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !user || !noteText.trim()) return;
    try {
      await addTicketInternalNote({
        ticketId: selectedTicket.ticketId,
        staffId: user.uid,
        note: noteText,
      });
      setNoteText('');
      notify('Internal note saved.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save internal note.', 'error');
    }
  };

  const visibleRatings = flaggedOnly
    ? sortedRatings.filter((r) => r.isFlagged)
    : sortedRatings;

  const ratingColumns: ColumnDef<RatingDoc>[] = [
    {
      key: 'rideId',
      header: 'Ride ID',
      sortValue: (r) => r.rideId,
      render: (r) => <span className="font-mono text-xs">{truncateId(r.rideId, 10)}</span>,
    },
    {
      key: 'fromTo',
      header: 'From → To',
      sortValue: (r) => r.fromName,
      render: (r) => (
        <span className="text-xs">
          <strong>{r.fromName}</strong> → {r.toName}
        </span>
      ),
    },
    {
      key: 'stars',
      header: 'Rating',
      align: 'center',
      sortType: 'number',
      sortValue: (r) => r.stars,
      render: (r) => (
        <span className="inline-flex items-center gap-1 font-bold text-ink tabular-nums">
          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" aria-hidden="true" />
          {r.stars}
        </span>
      ),
    },
    {
      key: 'comment',
      header: 'Comment',
      render: (r) => <p className="max-w-[300px] text-xs text-ink-secondary">{r.comment || '—'}</p>,
    },
    {
      key: 'flag',
      header: 'Status',
      sortValue: (r) => (r.isFlagged ? 1 : 0),
      sortType: 'number',
      render: (r) =>
        r.isFlagged ? (
          <StatusPill label="Flagged" tone="rose" icon={Flag} />
        ) : (
          <StatusPill label="Clean" tone="emerald" icon={CheckCircle2} />
        ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="flex justify-end gap-1.5">
          <button
            type="button"
            onClick={async () => {
              if (!user) return;
              try {
                await toggleRatingFlag(r.id, !r.isFlagged, user.uid);
                notify(r.isFlagged ? 'Flag cleared.' : 'Rating flagged.', 'success');
              } catch (err) {
                notify(err instanceof Error ? err.message : 'Failed.', 'error');
              }
            }}
            className="rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-bold text-ink hover:bg-surface-muted"
          >
            {r.isFlagged ? 'Unflag' : 'Flag'}
          </button>
          {isAdmin && (
            <button
              type="button"
              aria-label={`Delete rating ${r.id}`}
              onClick={async () => {
                if (!user) return;
                try {
                  await removeRating(r.id, user.uid);
                  notify('Rating deleted.', 'success');
                } catch (err) {
                  notify(err instanceof Error ? err.message : 'Delete failed.', 'error');
                }
              }}
              className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-line bg-surface px-4 pt-2 shadow-xs">
        <Tabs<SafetyTab>
          label="Safety, support, and ratings"
          value={tab}
          onChange={setTab}
          options={[
            { id: 'sos', label: 'SOS Alerts', count: activeSosAlerts.length },
            { id: 'tickets', label: 'Support Tickets', count: openTicketsCount },
            { id: 'ratings', label: 'Ratings Moderation', count: ratingsStream.data.length },
          ]}
        />
      </div>

      {threadError && tab === 'tickets' && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          {threadError}
        </div>
      )}
      {ratingsStream.error && tab === 'ratings' && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          <strong>ratings:</strong> {ratingsStream.error}
        </div>
      )}

      {tab === 'sos' && (
        <div className="space-y-3">
          {sosAlerts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-line-strong bg-surface p-10 text-center text-sm text-ink-muted">
              No SOS alerts recorded.
            </div>
          ) : (
            sosAlerts.map((alert) => (
              <div
                key={alert.alertId}
                className={`flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-4 shadow-xs ${
                  alert.status === 'active'
                    ? 'border-rose-300 bg-rose-50'
                    : 'border-line bg-surface'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <AlertStatusPill status={alert.status} />
                    <span className="font-bold text-ink">{alert.triggeredByName}</span>
                    <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[11px] font-semibold uppercase text-ink-secondary">
                      {alert.triggeredByRole}
                    </span>
                  </div>
                  <p className="text-xs text-ink-secondary">
                    {alert.locationText} • Ride #{truncateId(alert.rideId, 12)}
                  </p>
                  <p className="text-[11px] text-ink-muted">{formatIST(alert.createdAt)}</p>
                </div>

                {alert.status !== 'resolved' && (
                  <div className="flex gap-2">
                    {alert.status === 'active' && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (!user) return;
                          try {
                            await resolveSosAlert(alert.alertId, 'acknowledged', user.uid);
                            notify('SOS marked acknowledged.', 'success');
                          } catch (err) {
                            notify(err instanceof Error ? err.message : 'Failed.', 'error');
                          }
                        }}
                        className="rounded-xl border border-amber-300 bg-amber-100 px-3 py-2 text-xs font-bold text-amber-900"
                      >
                        Acknowledge
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        if (!user) return;
                        try {
                          await resolveSosAlert(alert.alertId, 'resolved', user.uid);
                          notify('SOS alert resolved.', 'success');
                        } catch (err) {
                          notify(err instanceof Error ? err.message : 'Failed.', 'error');
                        }
                      }}
                      className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                    >
                      Resolve SOS
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'tickets' && (
        <div className="grid min-h-[540px] grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Ticket List */}
          <div className="overflow-y-auto rounded-2xl border border-line bg-surface divide-y divide-line lg:col-span-4 max-h-[70vh]">
            {supportTickets.length === 0 ? (
              <p className="p-8 text-center text-xs text-ink-muted">No support tickets yet.</p>
            ) : (
              supportTickets.map((t) => {
                const selected = selectedTicket?.ticketId === t.ticketId;
                return (
                  <button
                    key={t.ticketId}
                    type="button"
                    onClick={() => setSelectedTicket(t)}
                    className={`w-full p-4 text-left transition ${
                      selected ? 'bg-brand-soft/70' : 'hover:bg-canvas'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="truncate text-sm font-bold text-ink">{t.subject}</p>
                      <StatusPill
                        label={t.status.replace('_', ' ')}
                        tone={
                          t.status === 'resolved'
                            ? 'emerald'
                            : t.status === 'in_progress'
                              ? 'sky'
                              : 'amber'
                        }
                      />
                    </div>
                    <p className="mt-1 text-xs text-ink-secondary">
                      {t.userName} ({t.createdByRole}) • {t.priority}
                    </p>
                    <p className="mt-0.5 text-[11px] text-ink-muted">{formatIST(t.createdAt)}</p>
                  </button>
                );
              })
            )}
          </div>

          {/* Ticket Conversation & Internal Notes */}
          <div className="flex flex-col rounded-2xl border border-line bg-surface lg:col-span-8 max-h-[70vh]">
            {!selectedTicket ? (
              <div className="flex flex-1 flex-col items-center justify-center p-8 text-center text-ink-muted">
                <MessageSquare className="mb-2 h-8 w-8 opacity-40" aria-hidden="true" />
                <p className="text-sm font-semibold">Select a ticket to inspect messages &amp; notes</p>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4">
                  <div>
                    <h2 className="text-base font-extrabold text-ink">{selectedTicket.subject}</h2>
                    <p className="text-xs text-ink-secondary">
                      {selectedTicket.userName} • {selectedTicket.description}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <label htmlFor="ticket-status" className="visually-hidden">
                      Ticket status
                    </label>
                    <select
                      id="ticket-status"
                      value={selectedTicket.status}
                      onChange={async (e) => {
                        if (!user) return;
                        const next = e.target.value as TicketStatus;
                        try {
                          await updateTicketStatus(selectedTicket.ticketId, next, user.uid);
                          setSelectedTicket({ ...selectedTicket, status: next });
                          notify(`Ticket status updated to ${next}.`, 'success');
                        } catch (err) {
                          notify(err instanceof Error ? err.message : 'Failed.', 'error');
                        }
                      }}
                      className="rounded-xl border border-line bg-canvas px-3 py-1.5 text-xs font-bold text-ink"
                    >
                      <option value="pending">Pending</option>
                      <option value="in_progress">In Progress</option>
                      <option value="resolved">Resolved</option>
                    </select>
                  </div>
                </div>

                <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-line overflow-hidden md:grid-cols-2 md:divide-x md:divide-y-0">
                  {/* Public Messages */}
                  <div className="flex min-h-0 flex-col p-4">
                    <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-muted">
                      Messages Thread
                    </h3>
                    <div className="flex-1 space-y-2 overflow-y-auto pr-1">
                      {messages.map((m) => {
                        const isStaff = m.senderRole === 'admin' || m.senderRole === 'support';
                        return (
                          <div
                            key={m.id}
                            className={`rounded-xl p-2.5 text-xs ${
                              isStaff
                                ? 'ml-6 bg-navy text-white'
                                : 'mr-6 border border-line bg-canvas text-ink'
                            }`}
                          >
                            <p className={`text-[10px] font-bold ${isStaff ? 'text-brand' : 'text-ink-muted'}`}>
                              {m.senderName} • {formatIST(m.createdAt)}
                            </p>
                            <p className="mt-0.5">{m.text}</p>
                          </div>
                        );
                      })}
                      {messages.length === 0 && (
                        <p className="py-6 text-center text-xs text-ink-muted">No messages yet.</p>
                      )}
                    </div>
                    <form onSubmit={handleSendReply} className="mt-3 flex gap-2">
                      <label htmlFor="ticket-reply" className="visually-hidden">
                        Reply message
                      </label>
                      <input
                        id="ticket-reply"
                        type="text"
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        placeholder="Reply to user…"
                        className="flex-1 rounded-xl border border-line bg-canvas px-3 py-2 text-xs"
                      />
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1 rounded-xl bg-navy px-3 py-2 text-xs font-bold text-brand"
                      >
                        <Send className="h-3.5 w-3.5" aria-hidden="true" />
                        Send
                      </button>
                    </form>
                  </div>

                  {/* Internal Staff Notes */}
                  <div className="flex min-h-0 flex-col bg-amber-50/40 p-4">
                    <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-amber-900">
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      Internal Staff Notes
                    </h3>
                    <div className="flex-1 space-y-2 overflow-y-auto pr-1">
                      {notes.map((n) => (
                        <div key={n.id} className="rounded-xl border border-amber-200 bg-white p-2.5 text-xs">
                          <p className="text-[10px] font-bold text-amber-800">
                            Staff {truncateId(n.staffId, 8)} • {formatIST(n.createdAt)}
                          </p>
                          <p className="mt-0.5 text-ink">{n.note}</p>
                        </div>
                      ))}
                      {notes.length === 0 && (
                        <p className="py-6 text-center text-xs text-ink-muted">No internal notes yet.</p>
                      )}
                    </div>
                    <form onSubmit={handleAddNote} className="mt-3 flex gap-2">
                      <label htmlFor="ticket-note" className="visually-hidden">
                        Internal note
                      </label>
                      <input
                        id="ticket-note"
                        type="text"
                        value={noteText}
                        onChange={(e) => setNoteText(e.target.value)}
                        placeholder="Add private staff note…"
                        className="flex-1 rounded-xl border border-amber-200 bg-white px-3 py-2 text-xs"
                      />
                      <button
                        type="submit"
                        className="rounded-xl bg-amber-500 px-3 py-2 text-xs font-bold text-navy hover:bg-amber-400"
                      >
                        Add
                      </button>
                    </form>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {tab === 'ratings' && (
        <div className="space-y-3">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-ink">
            <input
              type="checkbox"
              checked={flaggedOnly}
              onChange={(e) => setFlaggedOnly(e.target.checked)}
              className="h-4 w-4 accent-navy"
            />
            Show flagged ratings only
          </label>
          <DataTable
            caption="Ride ratings moderation table"
            rows={visibleRatings}
            columns={ratingColumns}
            getRowKey={(r) => r.id}
          />
        </div>
      )}
    </div>
  );
}
