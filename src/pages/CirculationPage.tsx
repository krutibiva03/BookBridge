import React, { useCallback, useEffect, useState } from 'react';
import { Check, CheckCircle2, Clock, Send, XCircle } from 'lucide-react';
import { DashboardLayout } from '../components/DashboardLayout.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { api, type MemberWithCounts } from '../lib/api.ts';
import type { Book, BorrowRecord, BorrowRequest } from '../types/library.ts';

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function defaultDueDateInput(days = 14): string {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

export function CirculationPage({
  currentPath,
  onNavigate,
}: {
  currentPath: string;
  onNavigate: (path: string) => void;
}) {
  const { showToast } = useToast();

  const [requests, setRequests] = useState<BorrowRequest[]>([]);
  const [records, setRecords] = useState<BorrowRecord[]>([]);
  const [books, setBooks] = useState<Book[]>([]);
  const [members, setMembers] = useState<MemberWithCounts[]>([]);
  const [loading, setLoading] = useState(true);

  const [recordFilter, setRecordFilter] = useState<'active' | 'overdue' | 'returned'>('active');

  // Direct Issue Form
  const [issueBookId, setIssueBookId] = useState('');
  const [issueUserId, setIssueUserId] = useState('');
  const [issueDueDate, setIssueDueDate] = useState(defaultDueDateInput(14));
  const [issuingDirect, setIssuingDirect] = useState(false);

  const [busyId, setBusyId] = useState<string | null>(null);

  const loadCirculation = useCallback(async () => {
    setLoading(true);
    try {
      const [reqRes, recRes, bookRes, memRes] = await Promise.all([
        api.getRequests(),
        api.getRecords(),
        api.getBooks({ availability: 'available' }),
        api.getMembers({ role: 'student' }),
      ]);
      setRequests(reqRes.requests);
      setRecords(recRes.records);
      setBooks(bookRes.books);
      setMembers(memRes.members);
      if (bookRes.books.length > 0 && !issueBookId) setIssueBookId(bookRes.books[0].id);
      if (memRes.members.length > 0 && !issueUserId) setIssueUserId(memRes.members[0].id);
    } catch (err: unknown) {
      showToast((err as Error).message || 'Failed to load circulation desk.', 'error');
    } finally {
      setLoading(false);
    }
  }, [issueBookId, issueUserId, showToast]);

  useEffect(() => {
    loadCirculation();
  }, [loadCirculation]);

  const handleApproveRequest = async (reqItem: BorrowRequest) => {
    setBusyId(reqItem.id);
    try {
      await api.approveRequest(reqItem.id, { dueDays: 14 });
      showToast(`Issued "${reqItem.bookTitle}" to ${reqItem.userName}.`, 'success');
      await loadCirculation();
    } catch (err: unknown) {
      showToast((err as Error).message || 'Failed to approve request.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeclineRequest = async (reqItem: BorrowRequest) => {
    setBusyId(reqItem.id);
    try {
      await api.declineRequest(reqItem.id);
      showToast(`Declined request from ${reqItem.userName}.`, 'info');
      await loadCirculation();
    } catch (err: unknown) {
      showToast((err as Error).message || 'Failed to decline request.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDirectIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!issueBookId || !issueUserId) {
      showToast('Select both a member and an available book.', 'error');
      return;
    }
    setIssuingDirect(true);
    try {
      await api.issueDirect({
        bookId: issueBookId,
        userId: issueUserId,
        dueDate: new Date(`${issueDueDate}T23:59:59`).toISOString(),
      });
      showToast('Book issued and availability updated automatically.', 'success');
      await loadCirculation();
    } catch (err: unknown) {
      showToast((err as Error).message || 'Unable to issue book.', 'error');
    } finally {
      setIssuingDirect(false);
    }
  };

  const handleReturn = async (rec: BorrowRecord) => {
    setBusyId(rec.id);
    try {
      await api.returnRecord(rec.id);
      showToast(`Accepted return for "${rec.bookTitle}". Copy restored to inventory.`, 'success');
      await loadCirculation();
    } catch (err: unknown) {
      showToast((err as Error).message || 'Could not process return.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const pendingRequests = requests.filter((r) => r.status === 'pending');
  const filteredRecords = records.filter((r) => {
    if (recordFilter === 'active') return r.status !== 'returned';
    if (recordFilter === 'overdue') return r.status !== 'returned' && r.isOverdue;
    return r.status === 'returned';
  });

  return (
    <DashboardLayout
      currentPath={currentPath}
      onNavigate={onNavigate}
      title="Issue & Return Management"
      subtitle="Approve student borrow requests, issue copies directly at the desk, and accept returns with automatic inventory updates."
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-6">
        {/* Direct Issue Desk Form */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-base font-semibold text-slate-900">Issue Book Directly</h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-5">
            Atomically decrements available shelf copies and records the due date.
          </p>

          <form onSubmit={handleDirectIssue} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Select Student Member</label>
              <select
                value={issueUserId}
                onChange={(e) => setIssueUserId(e.target.value)}
                required
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.fullName} ({m.studentId ?? m.email})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Select Available Book</label>
              <select
                value={issueBookId}
                onChange={(e) => setIssueBookId(e.target.value)}
                required
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {books.length === 0 ? (
                  <option value="">No available books in catalog</option>
                ) : (
                  books.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title} ({b.availableCopies} avail)
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Due Date</label>
              <input
                type="date"
                required
                value={issueDueDate}
                min={new Date().toISOString().slice(0, 10)}
                onChange={(e) => setIssueDueDate(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>

            <button
              type="submit"
              disabled={issuingDirect || books.length === 0 || members.length === 0}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-slate-900 hover:bg-violet-800 disabled:bg-slate-300 rounded-lg transition-colors cursor-pointer"
            >
              <Send className="w-4 h-4" />
              {issuingDirect ? 'Issuing Copy...' : 'Issue Book Copy'}
            </button>
          </form>
        </section>

        {/* Pending Requests Queue */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Pending Borrow Requests</h2>
              <p className="text-xs text-slate-500">Approve to issue a 14-day loan atomically.</p>
            </div>
            <span className="text-xs font-mono tabular-nums text-violet-700 font-semibold">
              {pendingRequests.length} pending
            </span>
          </div>

          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Loading requests...</div>
          ) : pendingRequests.length === 0 ? (
            <div className="p-10 text-center flex-1 flex flex-col items-center justify-center">
              <Clock className="w-7 h-7 text-slate-300 mb-2" />
              <p className="text-sm font-medium text-slate-800">All student requests are cleared</p>
              <p className="text-xs text-slate-500 mt-1">New requests from students will appear here immediately.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {pendingRequests.map((reqItem) => (
                <div
                  key={reqItem.id}
                  className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">{reqItem.bookTitle}</p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Requested by <strong>{reqItem.userName}</strong> ({reqItem.userStudentId ?? reqItem.userEmail})
                    </p>
                    <p className="text-xs text-slate-400 mt-0.5 font-mono">
                      {reqItem.bookAvailableCopies} copies on shelf · {formatDate(reqItem.requestedAt)}
                      {reqItem.notes ? ` · "${reqItem.notes}"` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyId === reqItem.id || reqItem.bookAvailableCopies < 1}
                      onClick={() => handleApproveRequest(reqItem)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-violet-700 hover:bg-violet-800 disabled:bg-slate-300 rounded-lg transition-colors cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Approve &amp; Issue
                    </button>
                    <button
                      type="button"
                      disabled={busyId === reqItem.id}
                      onClick={() => handleDeclineRequest(reqItem)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Decline
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Active / Overdue / Returned Ledger */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Circulation Ledger &amp; Returns</h2>
            <p className="text-xs text-slate-500">Overdue loans are flagged automatically past their due date.</p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
            {(['active', 'overdue', 'returned'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setRecordFilter(f)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md capitalize transition-colors cursor-pointer ${
                  recordFilter === f ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {f === 'active' ? 'Active Loans' : f === 'overdue' ? 'Overdue' : 'Returned History'}
              </button>
            ))}
          </div>
        </div>

        {filteredRecords.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No {recordFilter} circulation records found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="py-3 px-6 font-medium">Book</th>
                  <th className="py-3 px-4 font-medium">Borrower</th>
                  <th className="py-3 px-4 font-medium">Issued</th>
                  <th className="py-3 px-4 font-medium">Due Date</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-6 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRecords.map((rec) => (
                  <tr key={rec.id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-6">
                      <p className="font-semibold text-slate-900">{rec.bookTitle}</p>
                      <p className="text-xs text-slate-500 font-mono">{rec.bookIsbn}</p>
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <p className="font-medium text-slate-900">{rec.userName}</p>
                      <p className="text-slate-500">{rec.userStudentId ?? rec.userEmail}</p>
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-slate-600">
                      {formatDate(rec.issuedAt)}
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-xs font-medium text-slate-900">
                      {formatDate(rec.dueDate)}
                    </td>
                    <td className="py-3.5 px-4 text-xs font-semibold">
                      {rec.status === 'returned' ? (
                        <span className="text-emerald-700">
                          Returned {rec.returnedAt ? formatDate(rec.returnedAt) : ''}
                        </span>
                      ) : rec.isOverdue ? (
                        <span className="text-red-700">Overdue ({rec.daysOverdue}d)</span>
                      ) : (
                        <span className="text-amber-700">Checked Out</span>
                      )}
                    </td>
                    <td className="py-3.5 px-6 text-right">
                      {rec.status !== 'returned' ? (
                        <button
                          type="button"
                          disabled={busyId === rec.id}
                          onClick={() => handleReturn(rec)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-emerald-700 rounded-lg transition-colors cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {busyId === rec.id ? 'Processing...' : 'Accept Return'}
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">Completed</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </DashboardLayout>
  );
}
