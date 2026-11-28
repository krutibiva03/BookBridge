import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookMarked,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Clock,
  Compass,
  Layers,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { BookCover } from '../components/BookCover.tsx';
import { DashboardLayout } from '../components/DashboardLayout.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { api } from '../lib/api.ts';
import type {
  Achievement,
  Book,
  BookRecommendation,
  BookReservation,
  BorrowRecord,
  BorrowRequest,
  ReadingProgress,
} from '../types/library.ts';

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function AchievementIcon({ name, unlocked }: { name: string; unlocked: boolean }) {
  const cls = `w-5 h-5 ${unlocked ? 'text-violet-700' : 'text-slate-400'}`;
  switch (name) {
    case 'book-open':
      return <BookOpen className={cls} />;
    case 'check-circle':
      return <CheckCircle2 className={cls} />;
    case 'trophy':
      return <Trophy className={cls} />;
    case 'compass':
      return <Compass className={cls} />;
    case 'clock':
      return <Clock className={cls} />;
    case 'layers':
      return <Layers className={cls} />;
    case 'sparkles':
      return <Sparkles className={cls} />;
    default:
      return <Award className={cls} />;
  }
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
  const [progressList, setProgressList] = useState<ReadingProgress[]>([]);
  const [reservations, setReservations] = useState<BookReservation[]>([]);
  const [achievements, setAchievements] = useState<Achievement[]>([]);
  const [loading, setLoading] = useState(true);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  // AI Recommendations state
  const [focusInput, setFocusInput] = useState('');
  const [recommendations, setRecommendations] = useState<BookRecommendation[]>([]);
  const [loadingRecs, setLoadingRecs] = useState(false);
  const [recsError, setRecsError] = useState('');

  // Quick Reading Tracker state
  const [trackBookId, setTrackBookId] = useState('');
  const [pageEdits, setPageEdits] = useState<Record<string, number>>({});
  const [savingBookId, setSavingBookId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [recRes, reqRes, booksRes, progRes, resvRes, achRes] = await Promise.all([
        api.getRecords(),
        api.getRequests(),
        api.getBooks({ availability: 'available' }),
        api.getReadingProgress(),
        api.getReservations(),
        api.getAchievements(),
      ]);
      setRecords(recRes.records);
      setRequests(reqRes.requests);
      setBooks(booksRes.books);
      setProgressList(progRes.progressList);
      setReservations(resvRes.reservations);
      setAchievements(achRes.achievements);

      const initialPages: Record<string, number> = {};
      for (const p of progRes.progressList) {
        initialPages[p.bookId] = p.currentPage;
      }
      setPageEdits(initialPages);
      if (booksRes.books.length > 0) {
        setTrackBookId((prev) => prev || booksRes.books[0].id);
      }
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

  const handleCancelReservation = async (id: string) => {
    setCancellingId(id);
    try {
      await api.cancelReservation(id);
      showToast('Reservation cancelled.', 'info');
      await loadData();
    } catch (err: unknown) {
      showToast((err as Error).message || 'Could not cancel reservation.', 'error');
    } finally {
      setCancellingId(null);
    }
  };

  const handleFetchRecommendations = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setLoadingRecs(true);
    setRecsError('');
    try {
      const res = await api.getRecommendations(focusInput);
      setRecommendations(res.recommendations);
      if (res.recommendations.length === 0) {
        setRecsError('No matching catalog recommendations returned. Try refining your focus topic.');
      }
    } catch (err: unknown) {
      setRecsError((err as Error).message || 'Unable to generate AI recommendations right now.');
    } finally {
      setLoadingRecs(false);
    }
  };

  const handleUpdateProgress = async (
    bookId: string,
    currentPage: number,
    totalPages?: number,
    status?: 'not_started' | 'reading' | 'completed'
  ) => {
    setSavingBookId(bookId);
    try {
      const res = await api.upsertReadingProgress({ bookId, currentPage, totalPages, status });
      showToast(`Saved reading log for "${res.progress.bookTitle}" (${res.progress.percentComplete}%).`, 'success');
      if (res.newlyUnlocked.length > 0) {
        res.newlyUnlocked.forEach((a) => showToast(`Achievement unlocked: ${a.title}`, 'success'));
      }
      await loadData();
    } catch (err: unknown) {
      showToast((err as Error).message || 'Could not save reading progress.', 'error');
    } finally {
      setSavingBookId(null);
    }
  };

  const handleStartTrackingBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trackBookId) return;
    const selected = books.find((b) => b.id === trackBookId);
    await handleUpdateProgress(trackBookId, 1, selected?.totalPages ?? 320, 'reading');
  };

  const activeLoans = records.filter((r) => r.status !== 'returned');
  const returnedLoans = records.filter((r) => r.status === 'returned');
  const overdueLoans = activeLoans.filter((r) => r.isOverdue);
  const pendingRequests = requests.filter((r) => r.status === 'pending');
  const activeReservations = reservations.filter(
    (r) => r.status === 'ready_for_pickup' || r.status === 'waiting'
  );
  const unlockedCount = achievements.filter((a) => a.unlocked).length;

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
          {/* AI-Powered Book Recommendations */}
          {!historyMode && (
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Sparkles className="w-4 h-4 text-violet-700 shrink-0" />
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">AI-Powered Book Recommendations</h2>
                    <p className="text-xs text-slate-500">
                      Curated from the BookBridge catalog using your department, borrowings, and reading focus.
                    </p>
                  </div>
                </div>
                <form onSubmit={handleFetchRecommendations} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={focusInput}
                    onChange={(e) => setFocusInput(e.target.value)}
                    placeholder="Topic or research focus..."
                    className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-violet-600/20 focus:border-violet-600 w-48 sm:w-56"
                  />
                  <button
                    type="submit"
                    disabled={loadingRecs}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-violet-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {loadingRecs ? 'Analyzing...' : recommendations.length > 0 ? 'Refresh Picks' : 'Get Recommendations'}
                  </button>
                </form>
              </div>

              <div className="p-6">
                {recsError && (
                  <div className="p-4 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900 mb-4">
                    {recsError}
                  </div>
                )}

                {loadingRecs ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <div key={i} className="border border-slate-200 rounded-xl p-4 animate-pulse">
                        <div className="h-3 bg-slate-200 rounded w-1/3 mb-2" />
                        <div className="h-4 bg-slate-200 rounded w-5/6 mb-2" />
                        <div className="h-3 bg-slate-100 rounded w-full" />
                      </div>
                    ))}
                  </div>
                ) : recommendations.length === 0 ? (
                  <div className="text-center py-4">
                    <p className="text-sm font-medium text-slate-800">
                      Personalized academic recommendations ready on demand
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      Enter an optional topic above and click Get Recommendations to match titles in our catalog.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {recommendations.map((rec) => (
                      <button
                        key={rec.book.id}
                        type="button"
                        onClick={() => onNavigate(`/books/${rec.book.id}`)}
                        className="text-left border border-slate-200 rounded-xl overflow-hidden hover:border-violet-400 transition-colors flex flex-col cursor-pointer bg-white"
                      >
                        <BookCover
                          title={rec.book.title}
                          author={rec.book.author}
                          category={rec.book.categoryName}
                          coverUrl={rec.book.coverUrl}
                          className="w-full border-b border-slate-100"
                        />
                        <div className="p-4 flex-1 flex flex-col justify-between">
                          <div>
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-violet-700">
                              {rec.matchTag}
                            </p>
                            <h3 className="mt-1 text-sm font-semibold text-slate-900 line-clamp-2">
                              {rec.book.title}
                            </h3>
                            <p className="mt-1 text-xs text-slate-600 line-clamp-3">{rec.reason}</p>
                          </div>
                          <p
                            className={`mt-3 pt-2 border-t border-slate-100 text-xs font-medium tabular-nums ${
                              rec.book.availableCopies > 0 ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {rec.book.availableCopies > 0
                              ? `${rec.book.availableCopies} copies available`
                              : 'Join waiting list'}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}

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

          {/* Reading Progress Tracker */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <BookMarked className="w-4 h-4 text-violet-700 shrink-0" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Reading Progress Tracker</h2>
                  <p className="text-xs text-slate-500">
                    Track pages read across books to unlock scholarly milestones.
                  </p>
                </div>
              </div>
              {books.length > 0 && (
                <form onSubmit={handleStartTrackingBook} className="flex items-center gap-2">
                  <select
                    value={trackBookId}
                    onChange={(e) => setTrackBookId(e.target.value)}
                    aria-label="Select book to track"
                    className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white max-w-xs"
                  >
                    {books.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.title}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    disabled={!trackBookId || savingBookId === trackBookId}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-violet-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Track Book
                  </button>
                </form>
              )}
            </div>

            {progressList.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No books in your reading log yet. Select a book above or open any catalog page to start tracking pages.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {progressList.map((item) => {
                  const draftPage = pageEdits[item.bookId] ?? item.currentPage;
                  return (
                    <div
                      key={item.id}
                      className="px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-3">
                          <button
                            type="button"
                            onClick={() => onNavigate(`/books/${item.bookId}`)}
                            className="text-sm font-semibold text-slate-900 hover:text-violet-800 text-left truncate cursor-pointer"
                          >
                            {item.bookTitle}
                          </button>
                          <span
                            className={`text-xs font-semibold capitalize shrink-0 ${
                              item.status === 'completed' ? 'text-emerald-700' : 'text-violet-700'
                            }`}
                          >
                            {item.status.replace('_', ' ')} · {item.percentComplete}%
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {item.bookAuthor} · {item.categoryName}
                        </p>
                        <div className="mt-2.5 w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full transition-all ${
                              item.status === 'completed' ? 'bg-emerald-600' : 'bg-violet-700'
                            }`}
                            style={{ width: `${item.percentComplete}%` }}
                          />
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <label className="text-xs text-slate-500 font-mono">Page</label>
                        <input
                          type="number"
                          min={0}
                          max={item.totalPages}
                          value={draftPage}
                          onChange={(e) =>
                            setPageEdits((prev) => ({
                              ...prev,
                              [item.bookId]: Math.min(item.totalPages, Math.max(0, Number(e.target.value))),
                            }))
                          }
                          className="w-20 px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-300 rounded-lg"
                        />
                        <span className="text-xs font-mono text-slate-400">/ {item.totalPages}</span>
                        <button
                          type="button"
                          disabled={savingBookId === item.bookId}
                          onClick={() => handleUpdateProgress(item.bookId, draftPage, item.totalPages)}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-violet-800 rounded-lg transition-colors cursor-pointer"
                        >
                          {savingBookId === item.bookId ? 'Saving...' : 'Update'}
                        </button>
                        {item.status !== 'completed' && (
                          <button
                            type="button"
                            disabled={savingBookId === item.bookId}
                            onClick={() =>
                              handleUpdateProgress(item.bookId, item.totalPages, item.totalPages, 'completed')
                            }
                            className="px-3 py-1.5 text-xs font-medium text-emerald-700 border border-emerald-200 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer"
                          >
                            Finish
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Smart Book Reservations & Waiting List */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Smart Reservations &amp; Waiting List</h2>
                <p className="text-xs text-slate-500">
                  48-hour shelf holds and real-time queue positions for checked-out books.
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-violet-700 font-semibold">
                {activeReservations.length} active
              </span>
            </div>

            {activeReservations.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                You have no active holds or waiting list spots. Join any unavailable book&apos;s waitlist from its detail
                page.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {activeReservations.map((resv) => (
                  <div
                    key={resv.id}
                    className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <button
                        type="button"
                        onClick={() => onNavigate(`/books/${resv.bookId}`)}
                        className="text-sm font-semibold text-slate-900 hover:text-violet-800 text-left cursor-pointer"
                      >
                        {resv.bookTitle}
                      </button>
                      <p className="text-xs text-slate-500 mt-0.5 font-mono">
                        {resv.status === 'ready_for_pickup'
                          ? `Ready for Pickup · Collect before ${resv.expiresAt ? formatDate(resv.expiresAt) : '48h'}`
                          : `Waitlist Position #${resv.queuePosition} of ${resv.totalWaitingForBook} · Joined ${formatDate(resv.reservedAt)}`}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={`text-xs font-semibold ${
                          resv.status === 'ready_for_pickup' ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {resv.status === 'ready_for_pickup' ? 'Held for You' : `Queue #${resv.queuePosition}`}
                      </span>
                      <button
                        type="button"
                        disabled={cancellingId === resv.id}
                        onClick={() => handleCancelReservation(resv.id)}
                        className="px-3 py-1.5 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                      >
                        {cancellingId === resv.id ? 'Cancelling...' : 'Cancel'}
                      </button>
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

          {/* Reading Achievements & Badges */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Reading Achievements &amp; Milestones</h2>
                <p className="text-xs text-slate-500">
                  Unlocked automatically as you log reading pages, finish volumes, and return loans on time.
                </p>
              </div>
              <span className="font-mono tabular-nums text-xs font-semibold text-violet-700">
                {unlockedCount} / {achievements.length} unlocked
              </span>
            </div>

            <div className="p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {achievements.map((ach) => {
                const pct = Math.min(100, Math.round((ach.currentValue / Math.max(1, ach.targetValue)) * 100));
                return (
                  <div
                    key={ach.id}
                    className={`rounded-xl border p-4 flex flex-col justify-between ${
                      ach.unlocked ? 'border-violet-300 bg-violet-50/40' : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-2.5">
                        <div
                          className={`w-9 h-9 rounded-lg flex items-center justify-center ${
                            ach.unlocked ? 'bg-violet-100' : 'bg-slate-100'
                          }`}
                        >
                          <AchievementIcon name={ach.iconName} unlocked={ach.unlocked} />
                        </div>
                        <span
                          className={`text-[11px] font-semibold ${
                            ach.unlocked ? 'text-violet-700' : 'text-slate-400'
                          }`}
                        >
                          {ach.unlocked ? 'Unlocked' : 'In Progress'}
                        </span>
                      </div>
                      <h3 className="text-sm font-semibold text-slate-900">{ach.title}</h3>
                      <p className="text-xs text-slate-500 mt-1">{ach.description}</p>
                    </div>

                    <div className="mt-4">
                      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-600 mb-1">
                        <span>{ach.metricLabel}</span>
                        <span>
                          {Math.min(ach.currentValue, ach.targetValue)}/{ach.targetValue}
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full ${ach.unlocked ? 'bg-violet-700' : 'bg-slate-400'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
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
