import { useEffect, useState } from 'react';
import { ArrowRight, BookOpen, Search } from 'lucide-react';
import { BookCover } from '../components/BookCover.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { api } from '../lib/api.ts';
import type { Book, Category } from '../types/library.ts';

interface LandingPageProps {
  onNavigate: (path: string) => void;
}

export function LandingPage({ onNavigate }: LandingPageProps) {
  const { user } = useAuth();
  const [books, setBooks] = useState<Book[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    Promise.all([api.getBooks(), api.getCategories()])
      .then(([booksRes, catsRes]) => {
        if (!mounted) return;
        setBooks(booksRes.books);
        setCategories(catsRes.categories);
      })
      .catch(() => {
        // handled via empty state
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const totalCopies = books.reduce((sum, b) => sum + b.totalCopies, 0);
  const availableCopies = books.reduce((sum, b) => sum + b.availableCopies, 0);

  const filteredFeatured = searchTerm.trim()
    ? books.filter((b) => {
        const q = searchTerm.toLowerCase();
        return (
          b.title.toLowerCase().includes(q) ||
          b.author.toLowerCase().includes(q) ||
          (b.categoryName ?? '').toLowerCase().includes(q)
        );
      })
    : books.slice(0, 8);

  const dashboardHome =
    user?.role === 'admin'
      ? '/dashboard/admin'
      : user?.role === 'librarian'
        ? '/dashboard/librarian'
        : '/dashboard/student';

  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col">
      {/* 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="font-editorial text-xl font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            BookBridge
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a href="#featured" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Catalog
            </a>
            <a href="#categories" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Categories
            </a>
            <a href="#how-it-works" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              How It Works
            </a>
            {!user && (
              <button
                type="button"
                onClick={() => onNavigate('/signup')}
                className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Register
              </button>
            )}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            {user ? (
              <button
                type="button"
                onClick={() => onNavigate(dashboardHome)}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-violet-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Open Dashboard
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate('/login')}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-violet-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero Split */}
        <section className="max-w-7xl mx-auto px-6 pt-12 pb-10 lg:pt-16 lg:pb-14">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-xs font-medium text-violet-700 tracking-wide mb-4">
                Institutional Circulation &amp; Academic Catalog
              </p>
              <h1 className="font-editorial text-4xl sm:text-5xl lg:text-[3.4rem] font-semibold tracking-tight text-slate-900 leading-[1.08] text-balance">
                Academic library operations, unified from shelf to student desk.
              </h1>
              <p className="mt-5 text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl">
                BookBridge connects students, librarians, and administrators in one circulation system—supporting instant
                catalog discovery, atomic copy reservations, due-date tracking, and inventory reporting.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                {user ? (
                  <button
                    type="button"
                    onClick={() => onNavigate(dashboardHome)}
                    className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-violet-700 hover:bg-violet-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Go to My Portal
                    <ArrowRight className="w-4 h-4" />
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onNavigate('/signup')}
                      className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-violet-700 hover:bg-violet-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Create Student Account
                      <ArrowRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('/login')}
                      className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-slate-900 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Staff &amp; Member Login
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="h-72 sm:h-96 lg:h-full min-h-[340px] rounded-2xl overflow-hidden border border-slate-200 bg-slate-100">
                <img
                  src="/src/assets/images/hero_library_atrium_1795776211341.jpg"
                  alt="University library reading room with timber bookshelves and study tables"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          </div>

          {/* 4-Column Tabular Metrics Strip below hero split */}
          <div className="mt-12 grid grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-xl bg-slate-50/70 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
            <div className="p-5 sm:p-6">
              <p className="text-xs text-slate-500">Cataloged Titles</p>
              <p className="mt-1 text-2xl sm:text-3xl font-semibold text-slate-900 font-mono tabular-nums">
                {books.length}
              </p>
            </div>
            <div className="p-5 sm:p-6">
              <p className="text-xs text-slate-500">Copies Ready to Borrow</p>
              <p className="mt-1 text-2xl sm:text-3xl font-semibold text-slate-900 font-mono tabular-nums">
                {availableCopies} <span className="text-sm font-normal text-slate-500">/ {totalCopies}</span>
              </p>
            </div>
            <div className="p-5 sm:p-6">
              <p className="text-xs text-slate-500">Academic Subjects</p>
              <p className="mt-1 text-2xl sm:text-3xl font-semibold text-slate-900 font-mono tabular-nums">
                {categories.length}
              </p>
            </div>
            <div className="p-5 sm:p-6">
              <p className="text-xs text-slate-500">Standard Loan Window</p>
              <p className="mt-1 text-2xl sm:text-3xl font-semibold text-slate-900 font-mono tabular-nums">14 Days</p>
            </div>
          </div>
        </section>

        {/* Featured Catalog */}
        <section id="featured" className="border-t border-slate-200 bg-slate-50/50 py-14 lg:py-20">
          <div className="max-w-7xl mx-auto px-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
              <div>
                <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-slate-900">
                  Featured Library Collection
                </h2>
                <p className="mt-1.5 text-sm text-slate-600">
                  Select any volume to inspect availability, shelf location, and request a copy.
                </p>
              </div>
              <div className="relative w-full md:w-80">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search title, author, or category..."
                  aria-label="Search featured books"
                  className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-violet-600/20 focus:border-violet-600"
                />
              </div>
            </div>

            {loading ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                {Array.from({ length: 4 }).map((_, idx) => (
                  <div key={idx} className="bg-white border border-slate-200 rounded-xl p-4 animate-pulse">
                    <div className="aspect-[3/4] bg-slate-200 rounded-lg mb-4" />
                    <div className="h-4 bg-slate-200 rounded w-3/4 mb-2" />
                    <div className="h-3 bg-slate-100 rounded w-1/2" />
                  </div>
                ))}
              </div>
            ) : filteredFeatured.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
                <BookOpen className="w-8 h-8 text-slate-300 mx-auto mb-3" />
                <p className="text-sm font-medium text-slate-900">No matching books found</p>
                <p className="text-xs text-slate-500 mt-1">Try searching with a different keyword or author name.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                {filteredFeatured.map((book) => (
                  <button
                    key={book.id}
                    type="button"
                    onClick={() => onNavigate(`/books/${book.id}`)}
                    className="group text-left bg-white border border-slate-200 rounded-xl overflow-hidden hover:border-slate-400 transition-all flex flex-col cursor-pointer"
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
                        <p className="text-xs text-violet-700 font-medium truncate">
                          {book.categoryName}
                        </p>
                        <h3 className="mt-1 text-base font-semibold text-slate-900 leading-snug line-clamp-2 group-hover:text-violet-800 transition-colors">
                          {book.title}
                        </h3>
                        <p className="mt-1 text-xs text-slate-500 truncate">{book.author}</p>
                      </div>
                      <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                        <span
                          className={`font-medium ${
                            book.availableCopies > 0 ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {book.availableCopies > 0
                            ? `${book.availableCopies} of ${book.totalCopies} available`
                            : 'All copies checked out'}
                        </span>
                        <span className="text-slate-400 font-mono">{book.shelfLocation}</span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Popular Categories */}
        <section id="categories" className="border-t border-slate-200 py-14 lg:py-20 bg-white">
          <div className="max-w-7xl mx-auto px-6">
            <div className="max-w-2xl mb-10">
              <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-slate-900">
                Browse by Academic Discipline
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                Curated departmental collections maintained by faculty liaisons and library archivists.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => onNavigate(user ? '/dashboard/books' : '/login')}
                  className="text-left p-6 rounded-xl border border-slate-200 hover:border-violet-400 hover:bg-slate-50/70 transition-all cursor-pointer flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="text-base font-semibold text-slate-900">{cat.name}</h3>
                      <span className="text-xs font-mono tabular-nums text-violet-700 shrink-0">
                        {cat.bookCount ?? 0} titles
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-slate-600 leading-relaxed">{cat.description}</p>
                  </div>
                  <span className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                    Explore collection
                    <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section id="how-it-works" className="border-t border-slate-200 bg-slate-900 text-white py-14 lg:py-20">
          <div className="max-w-7xl mx-auto px-6">
            <div className="max-w-2xl mb-12">
              <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-white">
                How Circulation Works on BookBridge
              </h2>
              <p className="mt-2 text-sm text-slate-300">
                Built to eliminate double-bookings, track return deadlines accurately, and simplify desk handoffs.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              <div className="border-t border-slate-700 pt-6">
                <p className="text-xs font-mono text-violet-300">01.</p>
                <h3 className="mt-2 text-lg font-semibold text-white">Discover &amp; Request</h3>
                <p className="mt-2 text-sm text-slate-300 leading-relaxed">
                  Students search by title, author, ISBN, or discipline, verify live shelf counts, and submit a borrow
                  request in one click.
                </p>
              </div>
              <div className="border-t border-slate-700 pt-6">
                <p className="text-xs font-mono text-violet-300">02.</p>
                <h3 className="mt-2 text-lg font-semibold text-white">Atomic Desk Verification</h3>
                <p className="mt-2 text-sm text-slate-300 leading-relaxed">
                  Librarians approve requests or issue directly at the desk. Database transactions guarantee two students
                  can never claim the same last copy.
                </p>
              </div>
              <div className="border-t border-slate-700 pt-6">
                <p className="text-xs font-mono text-violet-300">03.</p>
                <h3 className="mt-2 text-lg font-semibold text-white">Due-Date &amp; Return Ledger</h3>
                <p className="mt-2 text-sm text-slate-300 leading-relaxed">
                  Overdue statuses calculate automatically, students view upcoming return dates in their dashboard, and
                  returns restore inventory immediately.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white py-8">
        <div className="max-w-7xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex items-center gap-3">
            <span className="font-editorial text-sm font-semibold text-slate-900">BookBridge</span>
            <span aria-hidden="true">·</span>
            <span>Institutional Library Management System</span>
          </div>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => onNavigate('/login')}
              className="hover:text-slate-900 transition-colors cursor-pointer"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/signup')}
              className="hover:text-slate-900 transition-colors cursor-pointer"
            >
              Student Registration
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
