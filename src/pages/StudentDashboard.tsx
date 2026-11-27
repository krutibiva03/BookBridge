import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, BookOpen, CalendarClock, CheckCircle2, Clock } from 'lucide-react';
import { BookCover } from '../components/BookCover.tsx';
import { DashboardLayout } from '../components/DashboardLayout.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { api } from '../lib/api.ts';
import type { Book, BorrowRecord, BorrowRequest } from '../types/library.ts';

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function StudentDashboard({
  currentPath,
  onNavigate,
  historyMode = false,
}: {
  currentPath: string;
  onNavigate: (path: string) => void;
  historyMode?: boolean;
}) {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [records, setRecords] = useState<BorrowRecord[]>([]);
  const [requests, setRequests] = useState<BorrowRequest[]>([]);
  const [books, setBooks] = useState<Book[]>([]);
  const [loading, setLoading] = useState(true);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [recRes, reqRes, booksRes] = await Promise.all([
        api.getRecords(),
        api.getRequests(),
        api.getBooks({ availability: 'available' }),
      ]);
      setRecords(recRes.records);
      setRequests(reqRes.requests);
      setBooks(booksRes.books);
    } catch (err: unknown) {
      showToast((err as Error).message || 'Failed to load your library data.', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCancelRequest = async (id: string) => {
    setCancellingId(id);
    try {
      await api.cancelRequest(id);
      showToast('Borrow request cancelled.', 'info');
      await loadData();
    } catch (err: unknown) {
      showToast((err as Error).message || 'Could not cancel request.', 'error');
    } finally {
      setCancellingId(null);
    }
  };

  const activeLoans = records.filter((r) => r.status !== 'returned');
  const returnedLoans = records.filter((r) => r.status === 'returned');
  const overdueLoans = activeLoans.filter((r) => r.isOverdue);
  const pendingRequests = requests.filter((r) => r.status === 'pending');

  return (
    <DashboardLayout
      currentPath={currentPath}
      onNavigate={onNavigate}
      title={historyMode ? 'My Borrowings & History' : `Welcome, ${user?.fullName ?? 'Student'}`}
      subtitle={
        historyMode
          ? 'View active loans, due dates, pending book requests, and complete borrowing history.'
          : `${user?.department ?? ''} · ${user?.collegeName ?? ''}${user?.studentId ? ` · ID ${user.studentId}` : ''}`
      }
      actions={
        <button
          type="button"
          onClick={() => onNavigate('/dashboard/books')}
          className="px-3.5 py-2 text-xs font-semibold text-white bg-violet-700 hover:bg-violet-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Browse Catalog
        </button>
      }
    >
      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Currently Borrowed</span>
            <BookOpen className="w-4 h-4 text-slate-400" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">{activeLoans.length}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Pending Requests</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">{pendingRequests.length}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Overdue Items</span>
            <AlertTriangle className="w-4 h-4 text-red-600" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-red-700 font-mono tabular-nums">{overdueLoans.length}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Books Returned</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">{returnedLoans.length}</p>
        </div>
      </div>

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
          Loading your library records...
        </div>
      ) : (
        <div className="space-y-6">
          {/* Active Loans & Due Dates */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Currently Borrowed &amp; Due Dates</h2>
                <p className="text-xs text-slate-500">Return books to the circulation desk before the due date.</p>
              </div>
              <CalendarClock className="w-4 h-4 text-slate-400" />
            </div>

            {activeLoans.length === 0 ? (
              <div className="p-8 text-center">
                <p className="text-sm font-medium text-slate-900">You have no books currently checked out</p>
                <p className="text-xs text-slate-500 mt-1">
                  Browse the catalog to request any available book.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {activeLoans.map((rec) => (
                  <div
                    key={rec.id}
                    className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70"
                  >
                    <div>
                      <button
                        type="button"
                        onClick={() => onNavigate(`/books/${rec.bookId}`)}
                        className="text-sm font-semibold text-slate-900 hover:text-violet-800 text-left cursor-pointer"
                      >
                        {rec.bookTitle}
                      </button>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {rec.bookAuthor} · ISBN {rec.bookIsbn}
                      </p>
                    </div>
                    <div className="flex items-center gap-6 text-xs shrink-0">
                      <div>
                        <span className="text-slate-400 block">Issued</span>
                        <span className="font-mono tabular-nums text-slate-700">{formatDate(rec.issuedAt)}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 block">Due Date</span>
                        <span
                          className={`font-mono tabular-nums font-semibold ${
                            rec.isOverdue ? 'text-red-700' : 'text-slate-900'
                          }`}
                        >
                          {formatDate(rec.dueDate)}
                        </span>
                      </div>
                      <span
                        className={`font-semibold ${rec.isOverdue ? 'text-red-700' : 'text-emerald-700'}`}
                      >
                        {rec.isOverdue ? `Overdue (${rec.daysOverdue}d)` : 'On Time'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Pending Requests */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">Borrow Requests</h2>
              <p className="text-xs text-slate-500">Track pending requests awaiting librarian approval.</p>
            </div>

            {requests.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">No borrow requests submitted yet.</div>
            ) : (
              <div className="divide-y divide-slate-100">
                {requests.map((reqItem) => (
                  <div
                    key={reqItem.id}
                    className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <button
                        type="button"
                        onClick={() => onNavigate(`/books/${reqItem.bookId}`)}
                        className="text-sm font-semibold text-slate-900 hover:text-violet-800 text-left cursor-pointer"
                      >
                        {reqItem.bookTitle}
                      </button>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {reqItem.bookAuthor} · Requested {formatDate(reqItem.requestedAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-4 shrink-0">
                      <span
                        className={`text-xs font-semibold capitalize ${
                          reqItem.status === 'pending'
                            ? 'text-amber-700'
                            : reqItem.status === 'approved'
                              ? 'text-emerald-700'
                              : 'text-slate-500'
                        }`}
                      >
                        {reqItem.status}
                      </span>
                      {reqItem.status === 'pending' && (
                        <button
                          type="button"
                          disabled={cancellingId === reqItem.id}
                          onClick={() => handleCancelRequest(reqItem.id)}
                          className="px-3 py-1.5 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                        >
                          {cancellingId === reqItem.id ? 'Cancelling...' : 'Cancel Request'}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Borrowing History or Available Books */}
          {historyMode ? (
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200">
                <h2 className="text-base font-semibold text-slate-900">Returned Borrowing History</h2>
              </div>
              {returnedLoans.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">No returned books in your history yet.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                      <tr>
                        <th className="py-3 px-6 font-medium">Book</th>
                        <th className="py-3 px-4 font-medium">Issued</th>
                        <th className="py-3 px-4 font-medium">Due Date</th>
                        <th className="py-3 px-6 font-medium text-right">Returned</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {returnedLoans.map((rec) => (
                        <tr key={rec.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-6">
                            <p className="font-medium text-slate-900">{rec.bookTitle}</p>
                            <p className="text-xs text-slate-500">{rec.bookAuthor}</p>
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-600">
                            {formatDate(rec.issuedAt)}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-600">
                            {formatDate(rec.dueDate)}
                          </td>
                          <td className="py-3 px-6 font-mono tabular-nums text-xs text-emerald-700 text-right">
                            {rec.returnedAt ? formatDate(rec.returnedAt) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ) : (
            <section>
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Available Now in the Stacks</h2>
                  <p className="text-xs text-slate-500">Select a title to view full details and submit a request.</p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('/dashboard/books')}
                  className="text-xs font-semibold text-violet-700 hover:text-violet-900 cursor-pointer"
                >
                  View Full Catalog
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {books.slice(0, 4).map((book) => (
                  <button
                    key={book.id}
                    type="button"
                    onClick={() => onNavigate(`/books/${book.id}`)}
                    className="group text-left bg-white border border-slate-200 rounded-xl overflow-hidden hover:border-violet-400 transition-all cursor-pointer flex flex-col"
                  >
                    <BookCover
                      title={book.title}
                      author={book.author}
                      category={book.categoryName}
                      coverUrl={book.coverUrl}
                      className="w-full border-b border-slate-100"
                    />
                    <div className="p-4 flex-1 flex flex-col justify-between">
                      <div>
                        <p className="text-xs text-violet-700 font-medium truncate">{book.categoryName}</p>
                        <h3 className="mt-1 text-sm font-semibold text-slate-900 line-clamp-2">{book.title}</h3>
                        <p className="mt-1 text-xs text-slate-500 truncate">{book.author}</p>
                      </div>
                      <p className="mt-3 pt-2 border-t border-slate-100 text-xs font-medium text-emerald-700">
                        {book.availableCopies} available · {book.shelfLocation}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </DashboardLayout>
  );
}
