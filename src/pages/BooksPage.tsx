import React, { useCallback, useEffect, useState } from 'react';
import { Edit3, FolderPlus, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { BookCover } from '../components/BookCover.tsx';
import { DashboardLayout } from '../components/DashboardLayout.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { api } from '../lib/api.ts';
import type { Book, Category } from '../types/library.ts';

interface BookFormState {
  title: string;
  author: string;
  isbn: string;
  categoryId: string;
  description: string;
  coverUrl: string;
  shelfLocation: string;
  publishedYear: number;
  totalPages: number;
  totalCopies: number;
  availableCopies: number;
}

const EMPTY_BOOK_FORM: BookFormState = {
  title: '',
  author: '',
  isbn: '',
  categoryId: '',
  description: '',
  coverUrl: '',
  shelfLocation: 'Stack A-1',
  publishedYear: 2025,
  totalPages: 320,
  totalCopies: 3,
  availableCopies: 3,
};

export function BooksPage({
  currentPath,
  onNavigate,
}: {
  currentPath: string;
  onNavigate: (path: string) => void;
}) {
  const { user } = useAuth();
  const { showToast } = useToast();

  const isAdmin = user?.role === 'admin';
  const isStaff = user?.role === 'admin' || user?.role === 'librarian';

  const [tab, setTab] = useState<'catalog' | 'categories'>('catalog');
  const [books, setBooks] = useState<Book[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [availFilter, setAvailFilter] = useState('all');

  // Book Modal
  const [bookModalOpen, setBookModalOpen] = useState(false);
  const [editingBook, setEditingBook] = useState<Book | null>(null);
  const [form, setForm] = useState<BookFormState>(EMPTY_BOOK_FORM);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [savingBook, setSavingBook] = useState(false);

  // Delete confirmation modal
  const [deletingBook, setDeletingBook] = useState<Book | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Category modal
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [editingCat, setEditingCat] = useState<Category | null>(null);
  const [savingCat, setSavingCat] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [booksRes, catsRes] = await Promise.all([
        api.getBooks({ q: search, categoryId: categoryFilter, availability: availFilter }),
        api.getCategories(),
      ]);
      setBooks(booksRes.books);
      setCategories(catsRes.categories);
    } catch (err: unknown) {
      showToast((err as Error).message || 'Failed to load catalog.', 'error');
    } finally {
      setLoading(false);
    }
  }, [search, categoryFilter, availFilter, showToast]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadAll();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loadAll]);

  const openAddBook = () => {
    setEditingBook(null);
    setForm({
      ...EMPTY_BOOK_FORM,
      categoryId: categories[0]?.id ?? '',
    });
    setBookModalOpen(true);
  };

  const openEditBook = (book: Book) => {
    setEditingBook(book);
    setForm({
      title: book.title,
      author: book.author,
      isbn: book.isbn,
      categoryId: book.categoryId ?? '',
      description: book.description,
      coverUrl: book.coverUrl,
      shelfLocation: book.shelfLocation,
      publishedYear: book.publishedYear,
      totalPages: book.totalPages || 320,
      totalCopies: book.totalCopies,
      availableCopies: book.availableCopies,
    });
    setBookModalOpen(true);
  };

  const handleCoverFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      showToast('Cover image must be under 2 MB.', 'error');
      return;
    }

    setUploadingCover(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsDataURL(file);
      });
      const res = await api.uploadCover(dataUrl);
      setForm((prev) => ({ ...prev, coverUrl: res.url }));
      showToast('Book cover uploaded.', 'success');
    } catch (err: unknown) {
      showToast((err as Error).message || 'Failed to upload cover image.', 'error');
    } finally {
      setUploadingCover(false);
    }
  };

  const handleSaveBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.availableCopies > form.totalCopies) {
      showToast('Available copies cannot exceed total copies.', 'error');
      return;
    }

    setSavingBook(true);
    try {
      if (editingBook) {
        await api.updateBook(editingBook.id, {
          ...form,
          categoryId: form.categoryId || null,
        });
        showToast('Book record updated.', 'success');
      } else {
        await api.createBook({
          ...form,
          categoryId: form.categoryId || null,
        });
        showToast('New book added to catalog.', 'success');
      }
      setBookModalOpen(false);
      await loadAll();
    } catch (err: unknown) {
      showToast((err as Error).message || 'Failed to save book.', 'error');
    } finally {
      setSavingBook(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingBook) return;
    setDeleting(true);
    try {
      await api.deleteBook(deletingBook.id);
      showToast(`Deleted "${deletingBook.title}".`, 'success');
      setDeletingBook(null);
      await loadAll();
    } catch (err: unknown) {
      showToast((err as Error).message || 'Unable to delete book.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (catName.trim().length < 2) {
      showToast('Category name must be at least 2 characters.', 'error');
      return;
    }
    setSavingCat(true);
    try {
      if (editingCat) {
        await api.updateCategory(editingCat.id, { name: catName, description: catDesc });
        showToast('Category updated.', 'success');
      } else {
        await api.createCategory({ name: catName, description: catDesc });
        showToast('Category added.', 'success');
      }
      setCatName('');
      setCatDesc('');
      setEditingCat(null);
      await loadAll();
    } catch (err: unknown) {
      showToast((err as Error).message || 'Failed to save category.', 'error');
    } finally {
      setSavingCat(false);
    }
  };

  const handleDeleteCategory = async (cat: Category) => {
    try {
      await api.deleteCategory(cat.id);
      showToast(`Removed category "${cat.name}".`, 'info');
      await loadAll();
    } catch (err: unknown) {
      showToast((err as Error).message || 'Could not remove category.', 'error');
    }
  };

  return (
    <DashboardLayout
      currentPath={currentPath}
      onNavigate={onNavigate}
      title={isStaff ? 'Book Inventory & Catalog' : 'Library Catalog'}
      subtitle={
        isAdmin
          ? 'Add, edit, or remove titles, upload covers, and organize academic categories.'
          : isStaff
            ? 'Browse inventory, update shelf availability, and verify edition counts.'
            : 'Search available titles by title, author, ISBN, or category.'
      }
      actions={
        isAdmin ? (
          <button
            type="button"
            onClick={openAddBook}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-violet-700 hover:bg-violet-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Book
          </button>
        ) : undefined
      }
    >
      {isAdmin && (
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit mb-6">
          <button
            type="button"
            onClick={() => setTab('catalog')}
            className={`px-4 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              tab === 'catalog' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Books ({books.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('categories')}
            className={`px-4 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              tab === 'categories' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Categories ({categories.length})
          </button>
        </div>
      )}

      {tab === 'categories' && isAdmin ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 h-fit">
            <h2 className="text-base font-semibold text-slate-900 mb-4 flex items-center gap-2">
              <FolderPlus className="w-4 h-4 text-violet-700" />
              {editingCat ? 'Edit Category' : 'Add New Category'}
            </h2>
            <form onSubmit={handleSaveCategory} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Category Name</label>
                <input
                  type="text"
                  required
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  placeholder="Artificial Intelligence"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-violet-600/20 focus:border-violet-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Description</label>
                <textarea
                  rows={3}
                  value={catDesc}
                  onChange={(e) => setCatDesc(e.target.value)}
                  placeholder="Core topics covered in this discipline..."
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-violet-600/20 focus:border-violet-600"
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={savingCat}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-violet-800 rounded-lg transition-colors cursor-pointer"
                >
                  {savingCat ? 'Saving...' : editingCat ? 'Update Category' : 'Create Category'}
                </button>
                {editingCat && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingCat(null);
                      setCatName('');
                      setCatDesc('');
                    }}
                    className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">All Categories</h2>
            </div>
            <div className="divide-y divide-slate-100">
              {categories.map((cat) => (
                <div key={cat.id} className="px-6 py-4 flex items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      {cat.name}{' '}
                      <span className="font-mono text-xs font-normal text-slate-500">
                        · {cat.bookCount ?? 0} titles · {cat.isSample ? 'Sample' : 'Custom'}
                      </span>
                    </p>
                    <p className="text-xs text-slate-600 mt-1">{cat.description || 'No description.'}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCat(cat);
                        setCatName(cat.name);
                        setCatDesc(cat.description);
                      }}
                      className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 cursor-pointer"
                      aria-label={`Edit ${cat.name}`}
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteCategory(cat)}
                      className="p-1.5 text-slate-500 hover:text-red-700 rounded-md hover:bg-red-50 cursor-pointer"
                      aria-label={`Delete ${cat.name}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Filter Bar */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 mb-6 flex flex-col md:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by title, author, ISBN, or category..."
                className="w-full pl-10 pr-4 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-violet-600/20 focus:border-violet-600"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by category"
              className="px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-violet-600/20 focus:border-violet-600"
            >
              <option value="all">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={availFilter}
              onChange={(e) => setAvailFilter(e.target.value)}
              aria-label="Filter by availability"
              className="px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-violet-600/20 focus:border-violet-600"
            >
              <option value="all">All Availability</option>
              <option value="available">Available Only</option>
              <option value="unavailable">Checked Out</option>
            </select>
          </div>

          {/* Catalog Grid */}
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="bg-white border border-slate-200 rounded-xl p-4 animate-pulse">
                  <div className="aspect-[3/4] bg-slate-200 rounded-lg mb-4" />
                  <div className="h-4 bg-slate-200 rounded w-3/4 mb-2" />
                  <div className="h-3 bg-slate-100 rounded w-1/2" />
                </div>
              ))}
            </div>
          ) : books.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
              <p className="text-base font-semibold text-slate-900">No books match your current filters</p>
              <p className="text-xs text-slate-500 mt-1">Clear your search query or select another category.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {books.map((book) => (
                <div
                  key={book.id}
                  className="group bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col hover:border-slate-400 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onNavigate(`/books/${book.id}`)}
                    className="text-left cursor-pointer"
                  >
                    <BookCover
                      title={book.title}
                      author={book.author}
                      category={book.categoryName}
                      coverUrl={book.coverUrl}
                      className="w-full border-b border-slate-100"
                    />
                  </button>

                  <div className="p-4 flex-1 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span className="text-violet-700 font-medium truncate">{book.categoryName}</span>
                        <span className="shrink-0">{book.isSample ? 'Sample' : 'Added'}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigate(`/books/${book.id}`)}
                        className="mt-1 text-left text-sm font-semibold text-slate-900 hover:text-violet-800 line-clamp-2 cursor-pointer"
                      >
                        {book.title}
                      </button>
                      <p className="mt-1 text-xs text-slate-500 truncate">{book.author}</p>
                      <p className="mt-0.5 text-[11px] font-mono text-slate-400">
                        {book.isbn} · {book.shelfLocation}
                      </p>
                    </div>

                    <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                      <span
                        className={`text-xs font-semibold tabular-nums ${
                          book.availableCopies > 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {book.availableCopies}/{book.totalCopies} avail
                      </span>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onNavigate(`/books/${book.id}`)}
                          className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
                        >
                          Details
                        </button>
                        {isStaff && (
                          <button
                            type="button"
                            onClick={() => openEditBook(book)}
                            aria-label={`Edit ${book.title}`}
                            className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => setDeletingBook(book)}
                            aria-label={`Delete ${book.title}`}
                            className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* Add / Edit Book Modal */}
      {bookModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 mb-5">
              <h2 className="text-lg font-semibold text-slate-900">
                {editingBook
                  ? isAdmin
                    ? 'Edit Book Details'
                    : 'Update Shelf Availability'
                  : 'Add New Book to Catalog'}
              </h2>
              <button
                type="button"
                onClick={() => setBookModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveBook} className="space-y-4">
              {isAdmin && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">Title</label>
                      <input
                        type="text"
                        required
                        value={form.title}
                        onChange={(e) => setForm({ ...form, title: e.target.value })}
                        className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">Author(s)</label>
                      <input
                        type="text"
                        required
                        value={form.author}
                        onChange={(e) => setForm({ ...form, author: e.target.value })}
                        className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">ISBN-13</label>
                      <input
                        type="text"
                        required
                        value={form.isbn}
                        onChange={(e) => setForm({ ...form, isbn: e.target.value })}
                        placeholder="978-0-000-00000-0"
                        className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">Category</label>
                      <select
                        value={form.categoryId}
                        onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
                        className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="">Uncategorized</option>
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">Published Year</label>
                      <input
                        type="number"
                        min={1400}
                        max={2100}
                        value={form.publishedYear}
                        onChange={(e) => setForm({ ...form, publishedYear: Number(e.target.value) })}
                        className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>
                </>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Shelf Location</label>
                  <input
                    type="text"
                    value={form.shelfLocation}
                    onChange={(e) => setForm({ ...form, shelfLocation: e.target.value })}
                    className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                {isAdmin && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">Total Pages</label>
                    <input
                      type="number"
                      min={1}
                      max={10000}
                      value={form.totalPages}
                      onChange={(e) => setForm({ ...form, totalPages: Math.max(1, Number(e.target.value)) })}
                      className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                )}
                {isAdmin && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">Total Copies</label>
                    <input
                      type="number"
                      min={1}
                      value={form.totalCopies}
                      onChange={(e) => {
                        const nextTotal = Math.max(1, Number(e.target.value));
                        setForm({
                          ...form,
                          totalCopies: nextTotal,
                          availableCopies: Math.min(form.availableCopies, nextTotal),
                        });
                      }}
                      className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Available Copies</label>
                  <input
                    type="number"
                    min={0}
                    max={form.totalCopies}
                    value={form.availableCopies}
                    onChange={(e) => setForm({ ...form, availableCopies: Number(e.target.value) })}
                    className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              {isAdmin && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Cover Image (Upload PNG/JPG/WebP or leave blank for Press Hardcover)
                    </label>
                    <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
                      <label className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer shrink-0">
                        <Upload className="w-3.5 h-3.5" />
                        {uploadingCover ? 'Uploading...' : 'Upload Cover File'}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={handleCoverFileChange}
                          className="sr-only"
                        />
                      </label>
                      <input
                        type="text"
                        value={form.coverUrl}
                        onChange={(e) => setForm({ ...form, coverUrl: e.target.value })}
                        placeholder="https://... or uploaded path"
                        className="flex-1 px-3.5 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">Description</label>
                    <textarea
                      rows={3}
                      value={form.description}
                      onChange={(e) => setForm({ ...form, description: e.target.value })}
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </>
              )}

              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setBookModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingBook || uploadingCover}
                  className="px-5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-violet-800 rounded-lg transition-colors cursor-pointer"
                >
                  {savingBook ? 'Saving...' : editingBook ? 'Save Changes' : 'Create Book'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deletingBook && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6">
            <h2 className="text-base font-semibold text-slate-900">Delete Book from Catalog?</h2>
            <p className="mt-2 text-sm text-slate-600">
              This will permanently remove <strong>{deletingBook.title}</strong> ({deletingBook.isbn}) from the
              library inventory. Books with active checked-out copies cannot be deleted.
            </p>
            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeletingBook(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors cursor-pointer"
              >
                {deleting ? 'Deleting...' : 'Delete Book'}
              </button>
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}
