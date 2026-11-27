import { useEffect, useState } from 'react';
import { ArrowLeft, BookCheck, BookOpen, MapPin } from 'lucide-react';
import { BookCover } from '../components/BookCover.tsx';
import { DashboardLayout } from '../components/DashboardLayout.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { api } from '../lib/api.ts';
import type { Book } from '../types/library.ts';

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

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    setError('');
    api
      .getBook(bookId)
      .then((res) => {
        if (mounted) setBook(res.book);
      })
      .catch((err: unknown) => {
        if (mounted) setError((err as Error).message || 'Book not found.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [bookId]);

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

  const content = (
    <div>
      <button
        type="button"
        onClick={() => onNavigate(user ? '/dashboard/books' : '/')}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 mb-6 cursor-pointer"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        {user ? 'Back to Catalog' : 'Back to Home'}
      </button>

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
              <div className="mt-8 pt-6 border-t border-slate-200">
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
                    <button
                      type="button"
                      disabled={requesting || (Boolean(user) && book.availableCopies < 1)}
                      onClick={handleRequestBorrow}
                      className="px-5 py-2.5 text-sm font-semibold text-white bg-violet-700 hover:bg-violet-800 disabled:bg-slate-300 disabled:text-slate-600 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {!user
                        ? 'Sign In to Request Book'
                        : book.availableCopies < 1
                          ? 'Currently Unavailable'
                          : requesting
                            ? 'Submitting Request...'
                            : 'Request Borrow'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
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
