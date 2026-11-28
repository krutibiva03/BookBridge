import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, BookCheck, BookMarked, BookOpen, Clock, MapPin } from 'lucide-react';
import { BookCover } from '../components/BookCover.tsx';
import { DashboardLayout } from '../components/DashboardLayout.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { api } from '../lib/api.ts';
import type { Book, BookReservation, ReadingProgress, ReadingStatus } from '../types/library.ts';

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function BookDetailPage({
  bookId,
  onNavigate,
}: {
  bookId: string;
  onNavigate: (path: string) => void;
}) {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [book, setBook] = useState<Book | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notes, setNotes] = useState('');
  const [requesting, setRequesting] = useState(false);
  const [requestSent, setRequestSent] = useState(false);

  // Smart reservation state
  const [reservation, setReservation] = useState<BookReservation | null>(null);
  const [reserving, setReserving] = useState(false);

  // Reading progress state
  const [progress, setProgress] = useState<ReadingProgress | null>(null);
  const [currentPageInput, setCurrentPageInput] = useState(0);
  const [statusInput, setStatusInput] = useState<ReadingStatus>('reading');
  const [progressNotes, setProgressNotes] = useState('');
  const [savingProgress, setSavingProgress] = useState(false);

  const loadBookAndMemberState = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const bookRes = await api.getBook(bookId);
      setBook(bookRes.book);

      if (user) {
        const [resList, progList] = await Promise.all([
          api.getReservations(bookId),
          api.getReadingProgress(),
        ]);
        const activeRes =
          resList.reservations.find(
            (r) => r.userId === user.id && (r.status === 'ready_for_pickup' || r.status === 'waiting')
          ) ?? null;
        setReservation(activeRes);

        const existingProg = progList.progressList.find((p) => p.bookId === bookId) ?? null;
        setProgress(existingProg);
        if (existingProg) {
          setCurrentPageInput(existingProg.currentPage);
          setStatusInput(existingProg.status);
          setProgressNotes(existingProg.notes);
        } else {
          setCurrentPageInput(0);
          setStatusInput('reading');
          setProgressNotes('');
        }
      }
    } catch (err: unknown) {
      setError((err as Error).message || 'Book not found.');
    } finally {
      setLoading(false);
    }
  }, [bookId, user]);

  useEffect(() => {
    loadBookAndMemberState();
  }, [loadBookAndMemberState]);

  const handleRequestBorrow = async () => {
    if (!user) {
      onNavigate('/login');
      return;
    }
    if (!book) return;
    setRequesting(true);
    try {
      await api.createRequest({ bookId: book.id, notes });
      setRequestSent(true);
      showToast(`Borrow request submitted for "${book.title}".`, 'success');
    } catch (err: unknown) {
      showToast((err as Error).message || 'Failed to submit borrow request.', 'error');
    } finally {
      setRequesting(false);
    }
  };

  const handleReserveOrWaitlist = async () => {
    if (!user) {
      onNavigate('/login');
      return;
    }
    if (!book) return;
    setReserving(true);
    try {
      const res = await api.createReservation(book.id);
      setReservation(res.reservation);
      if (res.reservation.status === 'ready_for_pickup') {
        showToast(`48-hour shelf hold placed for "${book.title}".`, 'success');
      } else {
        showToast(
          `Added to waiting list at position #${res.reservation.queuePosition} for "${book.title}".`,
          'success'
        );
      }
      await loadBookAndMemberState();
    } catch (err: unknown) {
      showToast((err as Error).message || 'Unable to place reservation.', 'error');
    } finally {
      setReserving(false);
    }
  };

  const handleCancelReservation = async () => {
    if (!reservation) return;
    setReserving(true);
    try {
      await api.cancelReservation(reservation.id);
      setReservation(null);
      showToast('Reservation cancelled.', 'info');
      await loadBookAndMemberState();
    } catch (err: unknown) {
      showToast((err as Error).message || 'Could not cancel reservation.', 'error');
    } finally {
      setReserving(false);
    }
  };

  const handleSaveProgress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!book) return;
    setSavingProgress(true);
    try {
      const res = await api.upsertReadingProgress({
        bookId: book.id,
        currentPage: currentPageInput,
        totalPages: book.totalPages || 320,
        status: statusInput,
        notes: progressNotes,
      });
      setProgress(res.progress);
      setCurrentPageInput(res.progress.currentPage);
      setStatusInput(res.progress.status);
      showToast(`Reading progress saved (${res.progress.percentComplete}%).`, 'success');
      if (res.newlyUnlocked.length > 0) {
        res.newlyUnlocked.forEach((ach) => {
          showToast(`Achievement unlocked: ${ach.title}`, 'success');
        });
      }
    } catch (err: unknown) {
      showToast((err as Error).message || 'Failed to save reading progress.', 'error');
    } finally {
      setSavingProgress(false);
    }
  };

  const totalPages = book?.totalPages || 320;
  const computedPercent =
    progress?.percentComplete ?? Math.min(100, Math.round((currentPageInput / Math.max(1, totalPages)) * 100));

  const content = (
    <div className="space-y-6">
      <div>
        <button
          type="button"
          onClick={() => onNavigate(user ? '/dashboard/books' : '/')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          {user ? 'Back to Catalog' : 'Back to Home'}
        </button>
      </div>

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 animate-pulse">
          <div className="h-6 bg-slate-200 rounded w-1/3 mb-4" />
          <div className="h-4 bg-slate-100 rounded w-1/2" />
        </div>
      ) : error || !book ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center">
          <BookOpen className="w-8 h-8 text-slate-300 mx-auto mb-3" />
          <p className="text-base font-semibold text-slate-900">{error || 'Book not found'}</p>
          <button
            type="button"
            onClick={() => onNavigate(user ? '/dashboard/books' : '/')}
            className="mt-4 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer"
          >
            Return to Catalog
          </button>
        </div>
      ) : (
        <>
          <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-8">
              <div className="md:col-span-4 lg:col-span-3">
                <div className="rounded-xl overflow-hidden border border-slate-200">
                  <BookCover
                    title={book.title}
                    author={book.author}
                    category={book.categoryName}
                    coverUrl={book.coverUrl}
                  />
                </div>
              </div>

              <div className="md:col-span-8 lg:col-span-9 flex flex-col justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-semibold text-violet-700">{book.categoryName}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">Published {book.publishedYear}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{totalPages} pages</span>
                    <span aria-hidden="true">·</span>
                    <span>{book.isSample ? 'Sample Edition' : 'Library Record'}</span>
                  </div>

                  <h1 className="mt-2 font-editorial text-2xl sm:text-3xl font-semibold text-slate-900 leading-tight">
                    {book.title}
                  </h1>
                  <p className="mt-1.5 text-base text-slate-600">by {book.author}</p>

                  <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-4 border-y border-slate-200 py-4">
                    <div>
                      <p className="text-xs text-slate-500">ISBN-13</p>
                      <p className="mt-1 text-sm font-mono tabular-nums font-medium text-slate-900">{book.isbn}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Shelf Location</p>
                      <p className="mt-1 inline-flex items-center gap-1.5 text-sm font-mono font-medium text-slate-900">
                        <MapPin className="w-3.5 h-3.5 text-slate-400" />
                        {book.shelfLocation}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Availability</p>
                      <p
                        className={`mt-1 text-sm font-semibold tabular-nums ${
                          book.availableCopies > 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {book.availableCopies} of {book.totalCopies} copies available
                      </p>
                    </div>
                  </div>

                  <div className="mt-6">
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                      Synopsis &amp; Catalog Description
                    </h2>
                    <p className="text-sm sm:text-base text-slate-700 leading-relaxed max-w-3xl">
                      {book.description || 'No synopsis recorded for this edition.'}
                    </p>
                  </div>
                </div>

                {/* Action Bar */}
                <div className="mt-8 pt-6 border-t border-slate-200 space-y-3">
                  {user?.role === 'admin' || user?.role === 'librarian' ? (
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => onNavigate('/dashboard/circulation')}
                        className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-violet-800 rounded-lg transition-colors cursor-pointer"
                      >
                        <BookCheck className="w-4 h-4" />
                        Issue Copy at Desk
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate('/dashboard/books')}
                        className="px-4 py-2.5 text-sm font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                      >
                        Manage in Inventory
                      </button>
                    </div>
                  ) : reservation ? (
                    <div className="p-4 rounded-xl border border-violet-200 bg-violet-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="text-sm text-slate-800">
                        {reservation.status === 'ready_for_pickup' ? (
                          <>
                            <p className="font-semibold text-violet-900">Copy Held &amp; Ready for Pickup</p>
                            <p className="text-xs text-slate-600 mt-0.5 font-mono">
                              Collect at circulation desk before{' '}
                              {reservation.expiresAt ? formatDateTime(reservation.expiresAt) : 'hold expiry'}.
                            </p>
                          </>
                        ) : (
                          <>
                            <p className="font-semibold text-slate-900">
                              On Smart Waiting List — Position #{reservation.queuePosition}
                            </p>
                            <p className="text-xs text-slate-600 mt-0.5">
                              You will be promoted automatically to a 48-hour hold when a copy is returned (
                              {reservation.totalWaitingForBook} total waiting).
                            </p>
                          </>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={reserving}
                        onClick={handleCancelReservation}
                        className="px-3.5 py-2 text-xs font-semibold text-red-700 border border-red-200 bg-white hover:bg-red-50 rounded-lg transition-colors shrink-0 cursor-pointer"
                      >
                        {reserving ? 'Cancelling...' : 'Cancel Reservation'}
                      </button>
                    </div>
                  ) : requestSent ? (
                    <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50 text-sm text-emerald-800 flex items-center justify-between gap-4">
                      <span>Your borrow request has been queued for librarian review.</span>
                      <button
                        type="button"
                        onClick={() => onNavigate('/dashboard/my-borrows')}
                        className="text-xs font-semibold text-emerald-900 underline shrink-0 cursor-pointer"
                      >
                        View Requests
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                      {user && book.availableCopies > 0 && (
                        <input
                          type="text"
                          value={notes}
                          onChange={(e) => setNotes(e.target.value)}
                          placeholder="Optional pickup note for librarian..."
                          className="flex-1 px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-violet-600/20 focus:border-violet-600"
                        />
                      )}
                      {(!user || book.availableCopies > 0) && (
                        <button
                          type="button"
                          disabled={requesting}
                          onClick={handleRequestBorrow}
                          className="px-5 py-2.5 text-sm font-semibold text-white bg-violet-700 hover:bg-violet-800 disabled:bg-slate-300 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                        >
                          {!user
                            ? 'Sign In to Request Book'
                            : requesting
                              ? 'Submitting Request...'
                              : 'Request Borrow'}
                        </button>
                      )}
                      {user && (
                        <button
                          type="button"
                          disabled={reserving}
                          onClick={handleReserveOrWaitlist}
                          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-900 border border-slate-300 bg-white hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <Clock className="w-4 h-4 text-violet-700" />
                          {reserving
                            ? 'Saving...'
                            : book.availableCopies > 0
                              ? 'Place 48h Hold'
                              : 'Join Waiting List'}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Reading Progress Tracker for Logged-in Members */}
          {user && (
            <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-200 mb-5">
                <div className="flex items-center gap-2.5">
                  <BookMarked className="w-5 h-5 text-violet-700" />
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">Personal Reading Progress Tracker</h2>
                    <p className="text-xs text-slate-500">
                      Log pages completed and notes to advance toward reading milestones.
                    </p>
                  </div>
                </div>
                <span className="font-mono tabular-nums text-sm font-semibold text-violet-700">
                  {computedPercent}% complete
                </span>
              </div>

              <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden mb-5">
                <div
                  className="h-full bg-violet-700 transition-all duration-300"
                  style={{ width: `${computedPercent}%` }}
                />
              </div>

              <form onSubmit={handleSaveProgress} className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
                <div className="md:col-span-3">
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Current Page (of {totalPages})
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={totalPages}
                    value={currentPageInput}
                    onChange={(e) => {
                      const val = Math.min(totalPages, Math.max(0, Number(e.target.value)));
                      setCurrentPageInput(val);
                      if (val >= totalPages) setStatusInput('completed');
                      else if (val > 0 && statusInput === 'not_started') setStatusInput('reading');
                    }}
                    className="w-full px-3.5 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="md:col-span-3">
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Reading Status</label>
                  <select
                    value={statusInput}
                    onChange={(e) => {
                      const next = e.target.value as ReadingStatus;
                      setStatusInput(next);
                      if (next === 'completed') setCurrentPageInput(totalPages);
                    }}
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="not_started">Not Started</option>
                    <option value="reading">Currently Reading</option>
                    <option value="completed">Completed</option>
                  </select>
                </div>
                <div className="md:col-span-4">
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Bookmark / Study Note</label>
                  <input
                    type="text"
                    value={progressNotes}
                    onChange={(e) => setProgressNotes(e.target.value)}
                    placeholder="Chapter notes, key takeaways..."
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="md:col-span-2">
                  <button
                    type="submit"
                    disabled={savingProgress}
                    className="w-full py-2 px-4 text-sm font-semibold text-white bg-slate-900 hover:bg-violet-800 rounded-lg transition-colors cursor-pointer"
                  >
                    {savingProgress ? 'Saving...' : 'Save Log'}
                  </button>
                </div>
              </form>
            </section>
          )}
        </>
      )}
    </div>
  );

  if (user) {
    return (
      <DashboardLayout
        currentPath="/dashboard/books"
        onNavigate={onNavigate}
        title={book?.title ?? 'Book Details'}
      >
        {content}
      </DashboardLayout>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="font-editorial text-xl font-semibold text-slate-900 cursor-pointer"
          >
            BookBridge
          </button>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('/login')}
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-violet-800 rounded-lg transition-colors cursor-pointer"
            >
              Sign In
            </button>
          </div>
        </div>
      </header>
      <main className="max-w-7xl mx-auto px-6 py-8">{content}</main>
    </div>
  );
}
