import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const DB_PATH = path.join(DATA_DIR, 'bookbridge.sqlite');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS profiles (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('admin', 'librarian', 'student')),
      student_id TEXT UNIQUE,
      department TEXT NOT NULL DEFAULT 'General Studies',
      college_name TEXT NOT NULL DEFAULT 'BookBridge University',
      can_login INTEGER NOT NULL DEFAULT 1,
      is_sample INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_profiles_role ON profiles(role);
    CREATE INDEX IF NOT EXISTS idx_profiles_email ON profiles(email);

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      slug TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      is_sample INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS books (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      author TEXT NOT NULL,
      isbn TEXT NOT NULL UNIQUE,
      category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
      description TEXT NOT NULL DEFAULT '',
      cover_url TEXT NOT NULL DEFAULT '',
      shelf_location TEXT NOT NULL DEFAULT 'Stack A-1',
      published_year INTEGER NOT NULL DEFAULT 2024,
      total_copies INTEGER NOT NULL DEFAULT 1 CHECK (total_copies >= 0),
      available_copies INTEGER NOT NULL DEFAULT 1 CHECK (available_copies >= 0 AND available_copies <= total_copies),
      is_sample INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_books_category_id ON books(category_id);
    CREATE INDEX IF NOT EXISTS idx_books_title ON books(title);

    CREATE TABLE IF NOT EXISTS borrow_requests (
      id TEXT PRIMARY KEY,
      book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined', 'cancelled')),
      notes TEXT NOT NULL DEFAULT '',
      requested_at TEXT NOT NULL,
      reviewed_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
      reviewed_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_borrow_requests_user ON borrow_requests(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_borrow_requests_book ON borrow_requests(book_id, status);

    CREATE TABLE IF NOT EXISTS borrow_records (
      id TEXT PRIMARY KEY,
      book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      request_id TEXT REFERENCES borrow_requests(id) ON DELETE SET NULL,
      issued_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
      issued_at TEXT NOT NULL,
      due_date TEXT NOT NULL,
      returned_at TEXT,
      status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'returned', 'overdue')),
      is_sample INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_borrow_records_user ON borrow_records(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_borrow_records_book ON borrow_records(book_id, status);
    CREATE INDEX IF NOT EXISTS idx_borrow_records_due ON borrow_records(due_date);

    CREATE TABLE IF NOT EXISTS activity_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
      actor_name TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      summary TEXT NOT NULL,
      is_sample INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_activity_logs_created ON activity_logs(created_at DESC);

    CREATE TABLE IF NOT EXISTS reading_progress (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      current_page INTEGER NOT NULL DEFAULT 0 CHECK (current_page >= 0),
      total_pages INTEGER NOT NULL DEFAULT 320 CHECK (total_pages >= 1),
      status TEXT NOT NULL DEFAULT 'reading' CHECK (status IN ('not_started', 'reading', 'completed')),
      notes TEXT NOT NULL DEFAULT '',
      started_at TEXT,
      completed_at TEXT,
      updated_at TEXT NOT NULL,
      UNIQUE (user_id, book_id)
    );

    CREATE INDEX IF NOT EXISTS idx_reading_progress_user ON reading_progress(user_id);

    CREATE TABLE IF NOT EXISTS book_reservations (
      id TEXT PRIMARY KEY,
      book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'ready_for_pickup', 'fulfilled', 'cancelled', 'expired')),
      queue_position INTEGER NOT NULL DEFAULT 1,
      reserved_at TEXT NOT NULL,
      ready_at TEXT,
      expires_at TEXT,
      fulfilled_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_book_reservations_queue ON book_reservations(book_id, status, reserved_at);
    CREATE INDEX IF NOT EXISTS idx_book_reservations_user ON book_reservations(user_id, status);

    CREATE TABLE IF NOT EXISTS achievements (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      icon_name TEXT NOT NULL DEFAULT 'award',
      metric_label TEXT NOT NULL DEFAULT 'Progress',
      target_value INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS user_achievements (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      achievement_id TEXT NOT NULL REFERENCES achievements(id) ON DELETE CASCADE,
      unlocked_at TEXT NOT NULL,
      UNIQUE (user_id, achievement_id)
    );

    CREATE INDEX IF NOT EXISTS idx_user_achievements_user ON user_achievements(user_id);
  `);

  // Non-destructive column migration for existing SQLite databases
  const bookCols = db.prepare(`PRAGMA table_info(books)`).all() as { name: string }[];
  if (!bookCols.some((c) => c.name === 'total_pages')) {
    db.exec(`ALTER TABLE books ADD COLUMN total_pages INTEGER NOT NULL DEFAULT 320;`);
  }

  seedSampleData();
  seedAchievements();
}

export function runInTransaction<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // Ignore rollback error if transaction already aborted
    }
    throw error;
  }
}

export function logActivity(params: {
  actorId: string | null;
  actorName: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  summary: string;
  isSample?: boolean;
  createdAt?: string;
}) {
  db.prepare(
    `INSERT INTO activity_logs (id, actor_id, actor_name, action, entity_type, entity_id, summary, is_sample, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    crypto.randomUUID(),
    params.actorId,
    params.actorName,
    params.action,
    params.entityType,
    params.entityId ?? null,
    params.summary,
    params.isSample ? 1 : 0,
    params.createdAt ?? new Date().toISOString()
  );
}

function monthsAgoIso(monthsAgo: number, dayOfMonth = 12): string {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsAgo, dayOfMonth, 10, 0, 0));
  return d.toISOString();
}

function daysFromNowIso(daysOffset: number): string {
  const d = new Date(Date.now() + daysOffset * 24 * 60 * 60 * 1000);
  return d.toISOString();
}

function seedSampleData() {
  const existing = db.prepare('SELECT COUNT(*) as count FROM categories').get() as { count: number };
  if (existing.count > 0) return;

  const now = new Date().toISOString();

  runInTransaction(() => {
    const categories = [
      {
        id: 'cat-cs',
        name: 'Computer Science & Systems',
        slug: 'computer-science-systems',
        description: 'Distributed systems, algorithms, compilers, databases, and software architecture.',
      },
      {
        id: 'cat-design',
        name: 'Design & Typography',
        slug: 'design-typography',
        description: 'Editorial layout, grid systems, human-computer interaction, and industrial craft.',
      },
      {
        id: 'cat-lit',
        name: 'World Literature',
        slug: 'world-literature',
        description: 'Contemporary fiction, literary essays, poetry collections, and translated classics.',
      },
      {
        id: 'cat-econ',
        name: 'Economics & Policy',
        slug: 'economics-policy',
        description: 'Institutional economics, civic infrastructure, global trade, and quantitative history.',
      },
      {
        id: 'cat-math',
        name: 'Mathematics & Physics',
        slug: 'mathematics-physics',
        description: 'Linear algebra, probability, quantum mechanics, and mathematical modeling.',
      },
      {
        id: 'cat-hist',
        name: 'History & Philosophy',
        slug: 'history-philosophy',
        description: 'History of science, epistemology, ethics, and archival scholarship.',
      },
    ];

    const insertCat = db.prepare(
      `INSERT INTO categories (id, name, slug, description, is_sample, created_at)
       VALUES (?, ?, ?, ?, 1, ?)`
    );
    for (const c of categories) {
      insertCat.run(c.id, c.name, c.slug, c.description, now);
    }

    const books = [
      {
        id: 'book-01',
        title: 'Structural Blueprints: Distributed Spatial Systems',
        author: 'Elias J. Vance',
        isbn: '978-0-262-04630-5',
        categoryId: 'cat-cs',
        description: 'A comprehensive architectural treatise on consensus protocols, storage engines, and fault-tolerant distributed topologies for high-throughput academic clusters.',
        coverUrl: '/src/assets/images/cover_computer_science_1795776212462.jpg',
        shelfLocation: 'CS-104',
        publishedYear: 2024,
        totalCopies: 6,
        availableCopies: 5,
      },
      {
        id: 'book-02',
        title: 'Form & Typography: A Bauhaus Approach',
        author: 'Klara Lindqvist',
        isbn: '978-0-300-24112-9',
        categoryId: 'cat-design',
        description: 'Explores proportion, modular Swiss grids, optical spacing, and modernist editorial composition across print and interactive reading interfaces.',
        coverUrl: '/src/assets/images/cover_modern_design_1795776211460.jpg',
        shelfLocation: 'DS-201',
        publishedYear: 2023,
        totalCopies: 4,
        availableCopies: 3,
      },
      {
        id: 'book-03',
        title: 'Stars in the Midnight Garden',
        author: 'Eliza Reed',
        isbn: '978-0-571-35891-4',
        categoryId: 'cat-lit',
        description: 'An acclaimed literary anthology weaving astronomical observation, botanical folklore, and quiet meditations on memory across coastal towns.',
        coverUrl: '/src/assets/images/cover_world_literature_1795776212082.jpg',
        shelfLocation: 'LT-112',
        publishedYear: 2024,
        totalCopies: 5,
        availableCopies: 4,
      },
      {
        id: 'book-04',
        title: 'Economics, History, & Institutions',
        author: 'Arthur E. Reed & Martha J. Chen',
        isbn: '978-0-226-81402-1',
        categoryId: 'cat-econ',
        description: 'Empirical perspectives on institutional resilience, civic credit markets, and long-horizon economic development across comparative historical eras.',
        coverUrl: '/src/assets/images/cover_civic_economics_1795776212507.jpg',
        shelfLocation: 'EC-305',
        publishedYear: 2022,
        totalCopies: 5,
        availableCopies: 4,
      },
      {
        id: 'book-05',
        title: 'Principles of Compiler Construction',
        author: 'Dr. Henrik Solberg',
        isbn: '978-0-134-68599-1',
        categoryId: 'cat-cs',
        description: 'Lexical analysis, type inference, SSA intermediate representations, and register allocation explained through executable language implementations.',
        coverUrl: '',
        shelfLocation: 'CS-118',
        publishedYear: 2021,
        totalCopies: 4,
        availableCopies: 4,
      },
      {
        id: 'book-06',
        title: 'Database Internals & Storage B-Trees',
        author: 'Nadia Patel',
        isbn: '978-1-492-04034-7',
        categoryId: 'cat-cs',
        description: 'Deep dive into write-ahead logging, MVCC isolation levels, LSM-trees, and lock-free concurrency control in modern relational databases.',
        coverUrl: '',
        shelfLocation: 'CS-122',
        publishedYear: 2023,
        totalCopies: 3,
        availableCopies: 2,
      },
      {
        id: 'book-07',
        title: 'The Elements of Cartographic Information',
        author: 'Tomasz Kowalski',
        isbn: '978-0-674-98711-0',
        categoryId: 'cat-design',
        description: 'How visual hierarchy, color scales, and typographic density communicate complex quantitative datasets without distortion.',
        coverUrl: '',
        shelfLocation: 'DS-214',
        publishedYear: 2020,
        totalCopies: 3,
        availableCopies: 3,
      },
      {
        id: 'book-08',
        title: 'Interaction Craft for Scholarly Tools',
        author: 'Mei-Ling Zhou',
        isbn: '978-1-568-98412-3',
        categoryId: 'cat-design',
        description: 'Designing low-latency reading environments, citation managers, and keyboard-first research interfaces.',
        coverUrl: '',
        shelfLocation: 'DS-229',
        publishedYear: 2024,
        totalCopies: 4,
        availableCopies: 4,
      },
      {
        id: 'book-09',
        title: 'Letters from the Northern Observatory',
        author: 'Soren Lindholm',
        isbn: '978-0-374-53821-7',
        categoryId: 'cat-lit',
        description: 'Selected correspondence and essays chronicling winter expeditions, solitary scholarship, and architectural silence.',
        coverUrl: '',
        shelfLocation: 'LT-140',
        publishedYear: 2019,
        totalCopies: 3,
        availableCopies: 3,
      },
      {
        id: 'book-10',
        title: 'The Paper Archipelago',
        author: 'Camille Beaumont',
        isbn: '978-0-811-23144-2',
        categoryId: 'cat-lit',
        description: 'A luminous novel tracing three generations of bookbinders, archivists, and translators across Mediterranean port libraries.',
        coverUrl: '',
        shelfLocation: 'LT-155',
        publishedYear: 2023,
        totalCopies: 4,
        availableCopies: 4,
      },
      {
        id: 'book-11',
        title: 'Public Finance & Urban Infrastructure',
        author: 'Dr. Samuel Okafor',
        isbn: '978-0-691-21409-6',
        categoryId: 'cat-econ',
        description: 'Quantitative analysis of municipal bond markets, transit investments, and equitable public university endowments.',
        coverUrl: '',
        shelfLocation: 'EC-319',
        publishedYear: 2023,
        totalCopies: 4,
        availableCopies: 4,
      },
      {
        id: 'book-12',
        title: 'Supply Networks in Transition',
        author: 'Beatrice Moretti',
        isbn: '978-0-198-86201-8',
        categoryId: 'cat-econ',
        description: 'Examines resilience, inventory buffers, and regional industrial policy across semiconductor and clean-energy supply chains.',
        coverUrl: '',
        shelfLocation: 'EC-330',
        publishedYear: 2024,
        totalCopies: 3,
        availableCopies: 3,
      },
      {
        id: 'book-13',
        title: 'Linear Algebra & Spectral Geometry',
        author: 'Prof. David Takahashi',
        isbn: '978-0-980-23277-6',
        categoryId: 'cat-math',
        description: 'Rigorous foundations of vector spaces, singular value decomposition, graph Laplacians, and geometric intuition.',
        coverUrl: '',
        shelfLocation: 'MT-401',
        publishedYear: 2022,
        totalCopies: 7,
        availableCopies: 7,
      },
      {
        id: 'book-14',
        title: 'Stochastic Processes in Applied Science',
        author: 'Miriam Al-Mansoor',
        isbn: '978-1-108-49210-3',
        categoryId: 'cat-math',
        description: 'Markov chains, martingales, and Brownian motion applied to queueing theory, statistical mechanics, and signal filtering.',
        coverUrl: '',
        shelfLocation: 'MT-415',
        publishedYear: 2021,
        totalCopies: 4,
        availableCopies: 4,
      },
      {
        id: 'book-15',
        title: 'Quantum Mechanics: A Geometric Primer',
        author: 'Julian Vance-Sterling',
        isbn: '978-0-521-88901-2',
        categoryId: 'cat-math',
        description: 'Hilbert spaces, symmetries, and entanglement presented with clear physical derivations and worked laboratory problems.',
        coverUrl: '',
        shelfLocation: 'MT-428',
        publishedYear: 2023,
        totalCopies: 5,
        availableCopies: 5,
      },
      {
        id: 'book-16',
        title: 'The Architecture of Scientific Revolutions',
        author: 'Dr. Helena Rostova',
        isbn: '978-0-226-45812-0',
        categoryId: 'cat-hist',
        description: 'Traces how instrument makers, university presses, and correspondence networks transformed empirical inquiry from 1600 to 1950.',
        coverUrl: '',
        shelfLocation: 'HS-502',
        publishedYear: 2020,
        totalCopies: 4,
        availableCopies: 4,
      },
      {
        id: 'book-17',
        title: 'Civic Ethics in an Algorithmic Age',
        author: 'Marcus Sterling',
        isbn: '978-0-192-84419-5',
        categoryId: 'cat-hist',
        description: 'Philosophical examination of institutional accountability, epistemic trust, and democratic governance of automated systems.',
        coverUrl: '',
        shelfLocation: 'HS-514',
        publishedYear: 2024,
        totalCopies: 3,
        availableCopies: 3,
      },
      {
        id: 'book-18',
        title: 'Operating Systems: Concurrency & Virtualization',
        author: 'Rohan Deshmukh',
        isbn: '978-0-998-12044-9',
        categoryId: 'cat-cs',
        description: 'Kernel scheduling, virtual memory paging, POSIX synchronization primitives, and hypervisor isolation from first principles.',
        coverUrl: '',
        shelfLocation: 'CS-135',
        publishedYear: 2024,
        totalCopies: 5,
        availableCopies: 5,
      },
    ];

    const insertBook = db.prepare(
      `INSERT INTO books (id, title, author, isbn, category_id, description, cover_url, shelf_location, published_year, total_copies, available_copies, is_sample, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    );
    for (const b of books) {
      insertBook.run(
        b.id,
        b.title,
        b.author,
        b.isbn,
        b.categoryId,
        b.description,
        b.coverUrl,
        b.shelfLocation,
        b.publishedYear,
        b.totalCopies,
        b.availableCopies,
        now,
        now
      );
    }

    // Sample non-loginable member records to demonstrate borrowing ledger & overdue reports
    const sampleStudents = [
      {
        id: 'sample-stu-1',
        email: 'aria.chen@sample.bookbridge.edu',
        fullName: 'Aria Chen (Sample Record)',
        studentId: 'STU-2024-0101',
        department: 'Computer Science',
        collegeName: 'School of Engineering',
      },
      {
        id: 'sample-stu-2',
        email: 'marcus.wright@sample.bookbridge.edu',
        fullName: 'Marcus Wright (Sample Record)',
        studentId: 'STU-2024-0142',
        department: 'Economics',
        collegeName: 'College of Arts & Sciences',
      },
      {
        id: 'sample-stu-3',
        email: 'priya.nair@sample.bookbridge.edu',
        fullName: 'Priya Nair (Sample Record)',
        studentId: 'STU-2024-0188',
        department: 'Visual Design',
        collegeName: 'School of Architecture & Design',
      },
    ];

    const insertStudent = db.prepare(
      `INSERT INTO profiles (id, email, password_hash, full_name, role, student_id, department, college_name, can_login, is_sample, created_at, updated_at)
       VALUES (?, ?, NULL, ?, 'student', ?, ?, ?, 0, 1, ?, ?)`
    );
    for (const s of sampleStudents) {
      insertStudent.run(s.id, s.email, s.fullName, s.studentId, s.department, s.collegeName, now, now);
    }

    // Sample historical and active circulation records (4 returned over prior months, 4 currently issued with 2 overdue)
    const sampleRecords = [
      {
        id: 'rec-sample-1',
        bookId: 'book-01',
        userId: 'sample-stu-1',
        issuedAt: monthsAgoIso(4, 5),
        dueDate: monthsAgoIso(4, 19),
        returnedAt: monthsAgoIso(4, 17),
        status: 'returned',
      },
      {
        id: 'rec-sample-2',
        bookId: 'book-02',
        userId: 'sample-stu-3',
        issuedAt: monthsAgoIso(3, 8),
        dueDate: monthsAgoIso(3, 22),
        returnedAt: monthsAgoIso(3, 20),
        status: 'returned',
      },
      {
        id: 'rec-sample-3',
        bookId: 'book-04',
        userId: 'sample-stu-2',
        issuedAt: monthsAgoIso(2, 10),
        dueDate: monthsAgoIso(2, 24),
        returnedAt: monthsAgoIso(2, 23),
        status: 'returned',
      },
      {
        id: 'rec-sample-4',
        bookId: 'book-01',
        userId: 'sample-stu-2',
        issuedAt: monthsAgoIso(1, 6),
        dueDate: monthsAgoIso(1, 20),
        returnedAt: monthsAgoIso(1, 18),
        status: 'returned',
      },
      {
        id: 'rec-sample-5',
        bookId: 'book-06',
        userId: 'sample-stu-1',
        issuedAt: monthsAgoIso(1, 14),
        dueDate: monthsAgoIso(1, 28),
        returnedAt: monthsAgoIso(1, 27),
        status: 'returned',
      },
      // Active issued (on-time)
      {
        id: 'rec-sample-6',
        bookId: 'book-01',
        userId: 'sample-stu-1',
        issuedAt: daysFromNowIso(-4),
        dueDate: daysFromNowIso(10),
        returnedAt: null,
        status: 'issued',
      },
      {
        id: 'rec-sample-7',
        bookId: 'book-03',
        userId: 'sample-stu-3',
        issuedAt: daysFromNowIso(-2),
        dueDate: daysFromNowIso(12),
        returnedAt: null,
        status: 'issued',
      },
      // Active overdue
      {
        id: 'rec-sample-8',
        bookId: 'book-02',
        userId: 'sample-stu-3',
        issuedAt: daysFromNowIso(-21),
        dueDate: daysFromNowIso(-7),
        returnedAt: null,
        status: 'issued',
      },
      {
        id: 'rec-sample-9',
        bookId: 'book-04',
        userId: 'sample-stu-2',
        issuedAt: daysFromNowIso(-18),
        dueDate: daysFromNowIso(-4),
        returnedAt: null,
        status: 'issued',
      },
      {
        id: 'rec-sample-10',
        bookId: 'book-06',
        userId: 'sample-stu-1',
        issuedAt: daysFromNowIso(-3),
        dueDate: daysFromNowIso(11),
        returnedAt: null,
        status: 'issued',
      },
    ];

    const insertRec = db.prepare(
      `INSERT INTO borrow_records (id, book_id, user_id, request_id, issued_by, issued_at, due_date, returned_at, status, is_sample)
       VALUES (?, ?, ?, NULL, NULL, ?, ?, ?, ?, 1)`
    );
    for (const r of sampleRecords) {
      insertRec.run(r.id, r.bookId, r.userId, r.issuedAt, r.dueDate, r.returnedAt, r.status);
    }

    logActivity({
      actorId: null,
      actorName: 'Catalog Seed',
      action: 'seed_catalog',
      entityType: 'system',
      summary: 'Initialized 18 sample books across 6 academic categories',
      isSample: true,
      createdAt: monthsAgoIso(1, 1),
    });
    logActivity({
      actorId: 'sample-stu-1',
      actorName: 'Aria Chen (Sample Record)',
      action: 'issue_book',
      entityType: 'borrow_record',
      entityId: 'rec-sample-6',
      summary: 'Sample circulation: issued "Structural Blueprints: Distributed Spatial Systems"',
      isSample: true,
      createdAt: daysFromNowIso(-4),
    });
    logActivity({
      actorId: 'sample-stu-3',
      actorName: 'Priya Nair (Sample Record)',
      action: 'issue_book',
      entityType: 'borrow_record',
      entityId: 'rec-sample-7',
      summary: 'Sample circulation: issued "Stars in the Midnight Garden"',
      isSample: true,
      createdAt: daysFromNowIso(-2),
    });
  });
}

function seedAchievements() {
  const milestones = [
    {
      id: 'ach-first-chapter',
      code: 'first_chapter',
      title: 'First Chapter',
      description: 'Start tracking reading progress on your first library book.',
      iconName: 'book-open',
      metricLabel: 'Tracked books',
      targetValue: 1,
    },
    {
      id: 'ach-cover-to-cover',
      code: 'cover_to_cover',
      title: 'Cover to Cover',
      description: 'Complete your first book in the reading progress tracker.',
      iconName: 'check-circle',
      metricLabel: 'Completed books',
      targetValue: 1,
    },
    {
      id: 'ach-triple-crown',
      code: 'triple_crown',
      title: 'Triple Crown Reader',
      description: 'Finish reading 3 books across the BookBridge collection.',
      iconName: 'award',
      metricLabel: 'Completed books',
      targetValue: 3,
    },
    {
      id: 'ach-scholarly-quintet',
      code: 'scholarly_quintet',
      title: 'Scholarly Quintet',
      description: 'Complete 5 full volumes recorded in your reading log.',
      iconName: 'trophy',
      metricLabel: 'Completed books',
      targetValue: 5,
    },
    {
      id: 'ach-cross-disciplinary',
      code: 'cross_disciplinary',
      title: 'Cross-Disciplinary Explorer',
      description: 'Borrow or track books across at least 3 different academic categories.',
      iconName: 'compass',
      metricLabel: 'Categories explored',
      targetValue: 3,
    },
    {
      id: 'ach-punctual-patron',
      code: 'punctual_patron',
      title: 'Punctual Patron',
      description: 'Return 3 borrowed books on or before their scheduled due dates.',
      iconName: 'clock',
      metricLabel: 'On-time returns',
      targetValue: 3,
    },
    {
      id: 'ach-page-turner',
      code: 'page_turner',
      title: 'Page Turner',
      description: 'Log at least 500 pages read across your library books.',
      iconName: 'layers',
      metricLabel: 'Pages logged',
      targetValue: 500,
    },
    {
      id: 'ach-deep-scholar',
      code: 'deep_scholar',
      title: 'Deep Scholar',
      description: 'Log at least 1,500 pages read in your personal reading tracker.',
      iconName: 'sparkles',
      metricLabel: 'Pages logged',
      targetValue: 1500,
    },
  ];

  const stmt = db.prepare(
    `INSERT OR IGNORE INTO achievements (id, code, title, description, icon_name, metric_label, target_value)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  for (const m of milestones) {
    stmt.run(m.id, m.code, m.title, m.description, m.iconName, m.metricLabel, m.targetValue);
  }
}

export function getUserReadingMetrics(userId: string) {
  const progressAgg = db
    .prepare(
      `SELECT COUNT(*) as tracked_count,
              COUNT(CASE WHEN status = 'completed' THEN 1 END) as completed_count,
              COALESCE(SUM(current_page), 0) as total_pages
       FROM reading_progress
       WHERE user_id = ?`
    )
    .get(userId) as { tracked_count: number; completed_count: number; total_pages: number };

  const catAgg = db
    .prepare(
      `SELECT COUNT(DISTINCT b.category_id) as cat_count
       FROM books b
       WHERE b.category_id IS NOT NULL AND (
         b.id IN (SELECT book_id FROM borrow_records WHERE user_id = ?)
         OR b.id IN (SELECT book_id FROM reading_progress WHERE user_id = ?)
       )`
    )
    .get(userId, userId) as { cat_count: number };

  const onTimeAgg = db
    .prepare(
      `SELECT COUNT(*) as on_time_count
       FROM borrow_records
       WHERE user_id = ? AND status = 'returned' AND returned_at IS NOT NULL AND returned_at <= due_date`
    )
    .get(userId) as { on_time_count: number };

  return {
    trackedBooks: Number(progressAgg.tracked_count ?? 0),
    completedBooks: Number(progressAgg.completed_count ?? 0),
    totalPages: Number(progressAgg.total_pages ?? 0),
    categoriesExplored: Number(catAgg.cat_count ?? 0),
    onTimeReturns: Number(onTimeAgg.on_time_count ?? 0),
  };
}

export function evaluateAndUnlockAchievements(userId: string): { code: string; title: string }[] {
  const metrics = getUserReadingMetrics(userId);
  const all = db.prepare(`SELECT * FROM achievements`).all() as {
    id: string;
    code: string;
    title: string;
    target_value: number;
  }[];

  const valueForCode = (code: string): number => {
    switch (code) {
      case 'first_chapter':
        return metrics.trackedBooks;
      case 'cover_to_cover':
      case 'triple_crown':
      case 'scholarly_quintet':
        return metrics.completedBooks;
      case 'cross_disciplinary':
        return metrics.categoriesExplored;
      case 'punctual_patron':
        return metrics.onTimeReturns;
      case 'page_turner':
      case 'deep_scholar':
        return metrics.totalPages;
      default:
        return 0;
    }
  };

  const newlyUnlocked: { code: string; title: string }[] = [];
  const now = new Date().toISOString();

  for (const ach of all) {
    if (valueForCode(ach.code) >= ach.target_value) {
      const res = db
        .prepare(
          `INSERT OR IGNORE INTO user_achievements (id, user_id, achievement_id, unlocked_at)
           VALUES (?, ?, ?, ?)`
        )
        .run(crypto.randomUUID(), userId, ach.id, now);
      if (res.changes > 0) {
        newlyUnlocked.push({ code: ach.code, title: ach.title });
      }
    }
  }

  return newlyUnlocked;
}
