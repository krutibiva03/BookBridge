import type {
  Achievement,
  Book,
  BookRecommendation,
  BookReservation,
  BorrowRecord,
  BorrowRequest,
  Category,
  DashboardStats,
  ReadingProgress,
  ReadingStatus,
  ReportsData,
  UserProfile,
  UserRole,
} from '../types/library.ts';

let inMemoryToken: string | null = null;

export function setMemoryToken(token: string | null) {
  inMemoryToken = token;
}

async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'BookBridge',
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers as Record<string, string> | undefined),
  };

  if (inMemoryToken) {
    headers['Authorization'] = `Bearer ${inMemoryToken}`;
  }

  const res = await fetch(path, {
    ...options,
    credentials: 'include',
    headers,
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const errBody = (await res.json()) as { error?: string };
      if (errBody?.error) message = errBody.error;
    } catch {
      // ignore non-JSON error
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export interface MemberWithCounts extends UserProfile {
  activeBorrows: number;
  totalBorrows: number;
}

export const api = {
  authStatus: () => apiFetch<{ adminInitialized: boolean; requiresPasscode: boolean }>('/api/auth/status'),

  bootstrapAdmin: (payload: {
    fullName: string;
    email: string;
    password: string;
    department?: string;
    collegeName?: string;
    passcode?: string;
  }) =>
    apiFetch<{ user: UserProfile; token: string }>('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  register: (payload: {
    fullName: string;
    email: string;
    password: string;
    studentId: string;
    department: string;
    collegeName: string;
  }) =>
    apiFetch<{ user: UserProfile; token: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    apiFetch<{ user: UserProfile; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  logout: () => apiFetch<{ success: boolean }>('/api/auth/logout', { method: 'POST' }),

  me: () => apiFetch<{ user: UserProfile }>('/api/auth/me'),

  updateProfile: (payload: {
    fullName: string;
    department: string;
    collegeName: string;
    studentId?: string | null;
    currentPassword?: string;
    newPassword?: string;
  }) =>
    apiFetch<{ user: UserProfile }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  uploadCover: (dataUrl: string) =>
    apiFetch<{ url: string }>('/api/uploads', {
      method: 'POST',
      body: JSON.stringify({ dataUrl }),
    }),

  getCategories: () => apiFetch<{ categories: Category[] }>('/api/categories'),

  createCategory: (payload: { name: string; description: string }) =>
    apiFetch<{ category: Category }>('/api/categories', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateCategory: (id: string, payload: { name: string; description: string }) =>
    apiFetch<{ success: boolean }>(`/api/categories/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteCategory: (id: string) =>
    apiFetch<{ success: boolean }>(`/api/categories/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getBooks: (params?: { q?: string; categoryId?: string; availability?: string }) => {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.categoryId && params.categoryId !== 'all') qs.set('categoryId', params.categoryId);
    if (params?.availability && params.availability !== 'all') qs.set('availability', params.availability);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiFetch<{ books: Book[] }>(`/api/books${suffix}`);
  },

  getBook: (id: string) => apiFetch<{ book: Book }>(`/api/books/${encodeURIComponent(id)}`),

  createBook: (payload: {
    title: string;
    author: string;
    isbn: string;
    categoryId: string | null;
    description: string;
    coverUrl: string;
    shelfLocation: string;
    publishedYear: number;
    totalPages?: number;
    totalCopies: number;
    availableCopies: number;
  }) =>
    apiFetch<{ book: Book }>('/api/books', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateBook: (
    id: string,
    payload: Partial<{
      title: string;
      author: string;
      isbn: string;
      categoryId: string | null;
      description: string;
      coverUrl: string;
      shelfLocation: string;
      publishedYear: number;
      totalPages: number;
      totalCopies: number;
      availableCopies: number;
    }>
  ) =>
    apiFetch<{ book: Book }>(`/api/books/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteBook: (id: string) =>
    apiFetch<{ success: boolean }>(`/api/books/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getRequests: () => apiFetch<{ requests: BorrowRequest[] }>('/api/requests'),

  createRequest: (payload: { bookId: string; notes?: string }) =>
    apiFetch<{ request: { id: string } }>('/api/requests', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  cancelRequest: (id: string) =>
    apiFetch<{ success: boolean }>(`/api/requests/${encodeURIComponent(id)}/cancel`, {
      method: 'PATCH',
    }),

  approveRequest: (id: string, payload?: { dueDays?: number; dueDate?: string }) =>
    apiFetch<{ success: boolean; recordId: string }>(`/api/requests/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),

  declineRequest: (id: string, notes?: string) =>
    apiFetch<{ success: boolean }>(`/api/requests/${encodeURIComponent(id)}/decline`, {
      method: 'POST',
      body: JSON.stringify({ notes }),
    }),

  getRecords: (userId?: string) => {
    const suffix = userId ? `?userId=${encodeURIComponent(userId)}` : '';
    return apiFetch<{ records: BorrowRecord[] }>(`/api/records${suffix}`);
  },

  issueDirect: (payload: { bookId: string; userId: string; dueDate?: string; dueDays?: number }) =>
    apiFetch<{ success: boolean; recordId: string }>('/api/records/issue', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  returnRecord: (id: string) =>
    apiFetch<{
      success: boolean;
      promotedMemberName?: string | null;
      newlyUnlocked?: { code: string; title: string }[];
    }>(`/api/records/${encodeURIComponent(id)}/return`, {
      method: 'POST',
    }),

  getMembers: (params?: { q?: string; role?: string }) => {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.role && params.role !== 'all') qs.set('role', params.role);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiFetch<{ members: MemberWithCounts[] }>(`/api/members${suffix}`);
  },

  createMember: (payload: {
    fullName: string;
    email: string;
    password: string;
    role: UserRole;
    studentId?: string;
    department?: string;
    collegeName?: string;
  }) =>
    apiFetch<{ member: UserProfile }>('/api/members', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateMemberRole: (id: string, role: UserRole) =>
    apiFetch<{ success: boolean }>(`/api/members/${encodeURIComponent(id)}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),

  getDashboardStats: () => apiFetch<DashboardStats>('/api/dashboard/stats'),

  getReports: () => apiFetch<ReportsData>('/api/reports'),

  getRecommendations: (focus?: string) =>
    apiFetch<{ recommendations: BookRecommendation[] }>('/api/recommendations', {
      method: 'POST',
      body: JSON.stringify({ focus: focus ?? '' }),
    }),

  getReadingProgress: () => apiFetch<{ progressList: ReadingProgress[] }>('/api/reading-progress'),

  upsertReadingProgress: (payload: {
    bookId: string;
    currentPage: number;
    totalPages?: number;
    status?: ReadingStatus;
    notes?: string;
  }) =>
    apiFetch<{ progress: ReadingProgress; newlyUnlocked: { code: string; title: string }[] }>(
      '/api/reading-progress',
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),

  getReservations: (bookId?: string) => {
    const suffix = bookId ? `?bookId=${encodeURIComponent(bookId)}` : '';
    return apiFetch<{ reservations: BookReservation[] }>(`/api/reservations${suffix}`);
  },

  createReservation: (bookId: string) =>
    apiFetch<{ reservation: BookReservation }>('/api/reservations', {
      method: 'POST',
      body: JSON.stringify({ bookId }),
    }),

  cancelReservation: (id: string) =>
    apiFetch<{ success: boolean }>(`/api/reservations/${encodeURIComponent(id)}/cancel`, {
      method: 'PATCH',
    }),

  fulfillReservation: (id: string, dueDays = 14) =>
    apiFetch<{ success: boolean; recordId: string }>(`/api/reservations/${encodeURIComponent(id)}/fulfill`, {
      method: 'POST',
      body: JSON.stringify({ dueDays }),
    }),

  getAchievements: () =>
    apiFetch<{
      achievements: Achievement[];
      metrics: {
        trackedBooks: number;
        completedBooks: number;
        totalPages: number;
        categoriesExplored: number;
        onTimeReturns: number;
      };
      newlyUnlocked: { code: string; title: string }[];
    }>('/api/achievements'),
};
