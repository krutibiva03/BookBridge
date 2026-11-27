export type UserRole = 'admin' | 'librarian' | 'student';

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  studentId: string | null;
  department: string;
  collegeName: string;
  isSample: boolean;
  createdAt: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string;
  isSample: boolean;
  bookCount?: number;
  createdAt: string;
}

export interface Book {
  id: string;
  title: string;
  author: string;
  isbn: string;
  categoryId: string | null;
  categoryName?: string;
  description: string;
  coverUrl: string;
  shelfLocation: string;
  publishedYear: number;
  totalCopies: number;
  availableCopies: number;
  isSample: boolean;
  createdAt: string;
}

export type BorrowRequestStatus = 'pending' | 'approved' | 'declined' | 'cancelled';

export interface BorrowRequest {
  id: string;
  bookId: string;
  bookTitle: string;
  bookAuthor: string;
  bookIsbn: string;
  bookAvailableCopies: number;
  userId: string;
  userName: string;
  userEmail: string;
  userStudentId: string | null;
  userDepartment: string;
  status: BorrowRequestStatus;
  notes: string;
  requestedAt: string;
  reviewedAt: string | null;
}

export type BorrowRecordStatus = 'issued' | 'returned' | 'overdue';

export interface BorrowRecord {
  id: string;
  bookId: string;
  bookTitle: string;
  bookAuthor: string;
  bookIsbn: string;
  bookCoverUrl: string;
  userId: string;
  userName: string;
  userEmail: string;
  userStudentId: string | null;
  userDepartment: string;
  issuedByName: string | null;
  issuedAt: string;
  dueDate: string;
  returnedAt: string | null;
  status: BorrowRecordStatus;
  isOverdue: boolean;
  daysOverdue: number;
  isSample: boolean;
}

export interface ActivityLog {
  id: string;
  actorName: string;
  action: string;
  entityType: string;
  summary: string;
  isSample: boolean;
  createdAt: string;
}

export interface MonthlyStat {
  month: string;
  label: string;
  issued: number;
  returned: number;
}

export interface CategoryStat {
  name: string;
  bookCount: number;
  totalCopies: number;
  availableCopies: number;
}

export interface DashboardStats {
  totalBooks: number;
  totalCopies: number;
  availableCopies: number;
  registeredMembers: number;
  currentlyIssued: number;
  overdueCount: number;
  pendingRequests: number;
  monthlyTrends: MonthlyStat[];
  categoryBreakdown: CategoryStat[];
  recentActivities: ActivityLog[];
}

export interface PopularBookStat {
  id: string;
  title: string;
  author: string;
  isbn: string;
  categoryName: string;
  borrowCount: number;
  availableCopies: number;
  totalCopies: number;
}

export interface ReportsData {
  monthlyTrends: MonthlyStat[];
  popularBooks: PopularBookStat[];
  overdueRecords: BorrowRecord[];
  inventoryByCategory: CategoryStat[];
  totals: {
    sampleBooks: number;
    staffAddedBooks: number;
    totalCopies: number;
    activeLoans: number;
  };
}
