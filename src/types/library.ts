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
  totalPages: number;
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

export interface DepartmentStat {
  department: string;
  totalLoans: number;
  activeLoans: number;
  overdueLoans: number;
}

export interface WaitlistDemandStat {
  bookId: string;
  title: string;
  author: string;
  availableCopies: number;
  totalCopies: number;
  waitingCount: number;
  readyCount: number;
}

export interface AdvancedAnalytics {
  onTimeReturnRate: number;
  avgLoanDays: number;
  utilizationRate: number;
  totalPagesLogged: number;
  completedBooksCount: number;
  activeReservationsCount: number;
  departmentStats: DepartmentStat[];
  waitlistDemand: WaitlistDemandStat[];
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
  advanced: AdvancedAnalytics;
}

export interface BookRecommendation {
  book: Book;
  reason: string;
  matchTag: string;
}

export type ReadingStatus = 'not_started' | 'reading' | 'completed';

export interface ReadingProgress {
  id: string;
  userId: string;
  bookId: string;
  bookTitle: string;
  bookAuthor: string;
  bookCoverUrl: string;
  categoryName: string;
  currentPage: number;
  totalPages: number;
  percentComplete: number;
  status: ReadingStatus;
  notes: string;
  startedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
}

export type ReservationStatus = 'waiting' | 'ready_for_pickup' | 'fulfilled' | 'cancelled' | 'expired';

export interface BookReservation {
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
  status: ReservationStatus;
  queuePosition: number;
  totalWaitingForBook: number;
  reservedAt: string;
  readyAt: string | null;
  expiresAt: string | null;
  fulfilledAt: string | null;
}

export interface Achievement {
  id: string;
  code: string;
  title: string;
  description: string;
  iconName: string;
  metricLabel: string;
  targetValue: number;
  currentValue: number;
  unlocked: boolean;
  unlockedAt: string | null;
}

