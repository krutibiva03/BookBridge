import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Type } from '@google/genai';
import {
  clearSessionCookie,
  requireAuth,
  requireRole,
  setSessionCookie,
  signSessionToken,
  type AuthRequest,
} from './server/auth.ts';
import {
  db,
  evaluateAndUnlockAchievements,
  getUserReadingMetrics,
  hashPassword,
  initDatabase,
  logActivity,
  runInTransaction,
  UPLOADS_DIR,
  verifyPassword,
} from './server/db.ts';
import type { UserRole } from './src/types/library.ts';

dotenv.config();
initDatabase();

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '4mb' }));

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function sanitizeCoverUrl(url: string | undefined): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/src/assets/images/') || trimmed.startsWith('/api/uploads/')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function mapBookRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    title: String(row.title),
    author: String(row.author),
    isbn: String(row.isbn),
    categoryId: row.category_id ? String(row.category_id) : null,
    categoryName: row.category_name ? String(row.category_name) : 'Uncategorized',
    description: String(row.description ?? ''),
    coverUrl: String(row.cover_url ?? ''),
    shelfLocation: String(row.shelf_location ?? 'General'),
    publishedYear: Number(row.published_year ?? 2024),
    totalPages: Number(row.total_pages ?? 320),
    totalCopies: Number(row.total_copies),
    availableCopies: Number(row.available_copies),
    isSample: Boolean(row.is_sample),
    createdAt: String(row.created_at),
  };
}

function mapBorrowRecordRow(row: Record<string, unknown>) {
  const dueMs = new Date(String(row.due_date)).getTime();
  const nowMs = Date.now();
  const isReturned = row.status === 'returned';
  const isOverdue = !isReturned && dueMs < nowMs;
  const daysOverdue = isOverdue ? Math.max(1, Math.ceil((nowMs - dueMs) / (1000 * 60 * 60 * 24))) : 0;

  return {
    id: String(row.id),
    bookId: String(row.book_id),
    bookTitle: String(row.book_title),
    bookAuthor: String(row.book_author),
    bookIsbn: String(row.book_isbn),
    bookCoverUrl: String(row.book_cover_url ?? ''),
    userId: String(row.user_id),
    userName: String(row.user_name),
    userEmail: String(row.user_email),
    userStudentId: row.user_student_id ? String(row.user_student_id) : null,
    userDepartment: String(row.user_department ?? ''),
    issuedByName: row.issued_by_name ? String(row.issued_by_name) : null,
    issuedAt: String(row.issued_at),
    dueDate: String(row.due_date),
    returnedAt: row.returned_at ? String(row.returned_at) : null,
    status: (isOverdue ? 'overdue' : String(row.status)) as 'issued' | 'returned' | 'overdue',
    isOverdue,
    daysOverdue,
    isSample: Boolean(row.is_sample),
  };
}

// ============================================================================
// Health & Auth Routes
// ============================================================================

app.get('/api/auth/status', (_req, res) => {
  const adminCount = db
    .prepare(`SELECT COUNT(*) as count FROM profiles WHERE role = 'admin' AND can_login = 1`)
    .get() as { count: number };
  const passcode = process.env.ADMIN_PASSCODE?.trim() ?? '';
  res.json({
    adminInitialized: adminCount.count > 0,
    requiresPasscode: passcode.length > 0,
  });
});

app.post('/api/auth/bootstrap-admin', (req, res) => {
  const { fullName, email, password, department, collegeName, passcode } = req.body ?? {};
  const configuredPasscode = process.env.ADMIN_PASSCODE?.trim() ?? '';

  if (configuredPasscode) {
    const provided = String(passcode ?? '');
    const a = Buffer.from(provided, 'utf8');
    const b = Buffer.from(configuredPasscode, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(403).json({ error: 'Invalid administrator setup passcode.' });
    }
  }

  const cleanName = String(fullName ?? '').trim();
  const cleanEmail = String(email ?? '').trim().toLowerCase();
  const rawPassword = String(password ?? '');

  if (cleanName.length < 2) {
    return res.status(400).json({ error: 'Full name must be at least 2 characters.' });
  }
  if (!isValidEmail(cleanEmail)) {
    return res.status(400).json({ error: 'Please provide a valid email address.' });
  }
  if (rawPassword.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
  }

  try {
    const created = runInTransaction(() => {
      const existingAdmin = db
        .prepare(`SELECT id FROM profiles WHERE role = 'admin' AND can_login = 1 LIMIT 1`)
        .get();
      if (existingAdmin) {
        const err = new Error('An administrator account has already been initialized.') as Error & { status?: number };
        err.status = 403;
        throw err;
      }

      const existingEmail = db.prepare(`SELECT id FROM profiles WHERE email = ?`).get(cleanEmail);
      if (existingEmail) {
        const err = new Error('An account with this email already exists.') as Error & { status?: number };
        err.status = 409;
        throw err;
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const passwordHash = hashPassword(rawPassword);
      const cleanDept = String(department ?? 'Library Administration').trim() || 'Library Administration';
      const cleanCollege = String(collegeName ?? 'BookBridge University').trim() || 'BookBridge University';

      db.prepare(
        `INSERT INTO profiles (id, email, password_hash, full_name, role, student_id, department, college_name, can_login, is_sample, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'admin', NULL, ?, ?, 1, 0, ?, ?)`
      ).run(id, cleanEmail, passwordHash, cleanName, cleanDept, cleanCollege, now, now);

      logActivity({
        actorId: id,
        actorName: cleanName,
        action: 'bootstrap_admin',
        entityType: 'profile',
        entityId: id,
        summary: `Initialized primary administrator account (${cleanEmail})`,
      });

      return {
        id,
        email: cleanEmail,
        fullName: cleanName,
        role: 'admin' as UserRole,
        studentId: null,
        department: cleanDept,
        collegeName: cleanCollege,
        isSample: false,
        createdAt: now,
      };
    });

    const token = signSessionToken(created.id, created.role);
    setSessionCookie(req, res, token);
    return res.status(201).json({ user: created, token });
  } catch (error: unknown) {
    const err = error as Error & { status?: number };
    return res.status(err.status ?? 500).json({ error: err.message || 'Failed to initialize admin.' });
  }
});

app.post('/api/auth/register', (req, res) => {
  const { fullName, email, password, studentId, department, collegeName } = req.body ?? {};
  const cleanName = String(fullName ?? '').trim();
  const cleanEmail = String(email ?? '').trim().toLowerCase();
  const rawPassword = String(password ?? '');
  const cleanStudentId = String(studentId ?? '').trim().toUpperCase();
  const cleanDept = String(department ?? '').trim();
  const cleanCollege = String(collegeName ?? '').trim();

  if (cleanName.length < 2) {
    return res.status(400).json({ error: 'Full name is required (min 2 characters).' });
  }
  if (!isValidEmail(cleanEmail)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (rawPassword.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  }
  if (!cleanStudentId || cleanStudentId.length < 3) {
    return res.status(400).json({ error: 'Student ID is required.' });
  }
  if (!cleanDept) {
    return res.status(400).json({ error: 'Department is required.' });
  }
  if (!cleanCollege) {
    return res.status(400).json({ error: 'College name is required.' });
  }

  try {
    const created = runInTransaction(() => {
      const existingEmail = db.prepare(`SELECT id FROM profiles WHERE email = ?`).get(cleanEmail);
      if (existingEmail) {
        const err = new Error('An account with this email already exists.') as Error & { status?: number };
        err.status = 409;
        throw err;
      }
      const existingStudent = db.prepare(`SELECT id FROM profiles WHERE student_id = ?`).get(cleanStudentId);
      if (existingStudent) {
        const err = new Error('This Student ID is already registered.') as Error & { status?: number };
        err.status = 409;
        throw err;
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const passwordHash = hashPassword(rawPassword);

      // Force role to 'student' on public registration
      db.prepare(
        `INSERT INTO profiles (id, email, password_hash, full_name, role, student_id, department, college_name, can_login, is_sample, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'student', ?, ?, ?, 1, 0, ?, ?)`
      ).run(id, cleanEmail, passwordHash, cleanName, cleanStudentId, cleanDept, cleanCollege, now, now);

      logActivity({
        actorId: id,
        actorName: cleanName,
        action: 'student_registered',
        entityType: 'profile',
        entityId: id,
        summary: `Registered student member ${cleanName} (${cleanStudentId})`,
      });

      return {
        id,
        email: cleanEmail,
        fullName: cleanName,
        role: 'student' as UserRole,
        studentId: cleanStudentId,
        department: cleanDept,
        collegeName: cleanCollege,
        isSample: false,
        createdAt: now,
      };
    });

    const token = signSessionToken(created.id, created.role);
    setSessionCookie(req, res, token);
    return res.status(201).json({ user: created, token });
  } catch (error: unknown) {
    const err = error as Error & { status?: number };
    return res.status(err.status ?? 500).json({ error: err.message || 'Registration failed.' });
  }
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body ?? {};
  const cleanEmail = String(email ?? '').trim().toLowerCase();
  const rawPassword = String(password ?? '');

  if (!isValidEmail(cleanEmail) || !rawPassword) {
    return res.status(400).json({ error: 'Valid email and password are required.' });
  }

  const row = db
    .prepare(
      `SELECT id, email, password_hash, full_name, role, student_id, department, college_name, can_login, is_sample, created_at
       FROM profiles WHERE email = ?`
    )
    .get(cleanEmail) as Record<string, unknown> | undefined;

  if (!row || !row.can_login || !row.password_hash) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  if (!verifyPassword(rawPassword, String(row.password_hash))) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  const user = {
    id: String(row.id),
    email: String(row.email),
    fullName: String(row.full_name),
    role: row.role as UserRole,
    studentId: row.student_id ? String(row.student_id) : null,
    department: String(row.department),
    collegeName: String(row.college_name),
    isSample: Boolean(row.is_sample),
    createdAt: String(row.created_at),
  };

  const token = signSessionToken(user.id, user.role);
  setSessionCookie(req, res, token);
  return res.json({ user, token });
});

app.post('/api/auth/logout', (req, res) => {
  clearSessionCookie(req, res);
  res.json({ success: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthRequest, res) => {
  res.json({ user: req.user });
});

app.patch('/api/auth/profile', requireAuth, (req: AuthRequest, res) => {
  const user = req.user!;
  const { fullName, department, collegeName, studentId, currentPassword, newPassword } = req.body ?? {};

  const cleanName = String(fullName ?? user.fullName).trim();
  const cleanDept = String(department ?? user.department).trim();
  const cleanCollege = String(collegeName ?? user.collegeName).trim();
  const cleanStudentId =
    studentId !== undefined ? (String(studentId).trim().toUpperCase() || null) : user.studentId;

  if (cleanName.length < 2 || !cleanDept || !cleanCollege) {
    return res.status(400).json({ error: 'Name, department, and college name are required.' });
  }

  try {
    if (newPassword) {
      const rawNew = String(newPassword);
      if (rawNew.length < 8) {
        return res.status(400).json({ error: 'New password must be at least 8 characters.' });
      }
      const pwRow = db.prepare(`SELECT password_hash FROM profiles WHERE id = ?`).get(user.id) as {
        password_hash: string | null;
      };
      if (!pwRow?.password_hash || !verifyPassword(String(currentPassword ?? ''), pwRow.password_hash)) {
        return res.status(400).json({ error: 'Current password is incorrect.' });
      }
      db.prepare(`UPDATE profiles SET password_hash = ?, updated_at = ? WHERE id = ?`).run(
        hashPassword(rawNew),
        new Date().toISOString(),
        user.id
      );
    }

    if (cleanStudentId && cleanStudentId !== user.studentId) {
      const dup = db
        .prepare(`SELECT id FROM profiles WHERE student_id = ? AND id != ?`)
        .get(cleanStudentId, user.id);
      if (dup) {
        return res.status(409).json({ error: 'That Student ID is already assigned to another account.' });
      }
    }

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE profiles SET full_name = ?, department = ?, college_name = ?, student_id = ?, updated_at = ? WHERE id = ?`
    ).run(cleanName, cleanDept, cleanCollege, cleanStudentId, now, user.id);

    const updated = {
      ...user,
      fullName: cleanName,
      department: cleanDept,
      collegeName: cleanCollege,
      studentId: cleanStudentId,
    };

    res.json({ user: updated });
  } catch (error: unknown) {
    const err = error as Error;
    res.status(500).json({ error: err.message || 'Failed to update profile.' });
  }
});

// ============================================================================
// Upload Routes (Book Cover Image Upload)
// ============================================================================

app.post('/api/uploads', requireAuth, requireRole('admin', 'librarian'), (req: AuthRequest, res) => {
  const { dataUrl } = req.body ?? {};
  const raw = String(dataUrl ?? '');
  const match = /^data:(image\/(png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(raw);
  if (!match) {
    return res.status(400).json({ error: 'Please upload a valid PNG, JPEG, or WebP image.' });
  }

  const mime = match[1];
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  const buffer = Buffer.from(match[3], 'base64');

  if (buffer.byteLength === 0 || buffer.byteLength > 2 * 1024 * 1024) {
    return res.status(400).json({ error: 'Cover image must be under 2 MB.' });
  }

  // Verify magic bytes
  const isPng = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const isJpg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isWebp =
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  if ((ext === 'png' && !isPng) || (ext === 'jpg' && !isJpg) || (ext === 'webp' && !isWebp)) {
    return res.status(400).json({ error: 'Image file signature does not match the declared format.' });
  }

  const filename = `${crypto.randomUUID()}.${ext}`;
  const targetPath = path.resolve(UPLOADS_DIR, filename);
  if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
    return res.status(400).json({ error: 'Invalid upload path.' });
  }

  fs.writeFileSync(targetPath, buffer);
  res.status(201).json({ url: `/api/uploads/${filename}` });
});

app.get('/api/uploads/:filename', (req, res) => {
  const filename = String(req.params.filename ?? '');
  if (!/^[a-f0-9-]+\.(png|jpg|webp)$/.test(filename)) {
    return res.status(404).end();
  }
  const filePath = path.resolve(UPLOADS_DIR, filename);
  if (!filePath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(filePath)) {
    return res.status(404).end();
  }
  res.sendFile(filePath);
});

// ============================================================================
// Categories Routes
// ============================================================================

app.get('/api/categories', (_req, res) => {
  const rows = db
    .prepare(
      `SELECT c.id, c.name, c.slug, c.description, c.is_sample, c.created_at,
              COUNT(b.id) as book_count
       FROM categories c
       LEFT JOIN books b ON b.category_id = c.id
       GROUP BY c.id
       ORDER BY c.name ASC`
    )
    .all() as Record<string, unknown>[];

  res.json({
    categories: rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      slug: String(r.slug),
      description: String(r.description ?? ''),
      isSample: Boolean(r.is_sample),
      bookCount: Number(r.book_count ?? 0),
      createdAt: String(r.created_at),
    })),
  });
});

app.post('/api/categories', requireAuth, requireRole('admin'), (req: AuthRequest, res) => {
  const { name, description } = req.body ?? {};
  const cleanName = String(name ?? '').trim();
  const cleanDesc = String(description ?? '').trim();
  if (cleanName.length < 2) {
    return res.status(400).json({ error: 'Category name must be at least 2 characters.' });
  }
  const slug = slugify(cleanName);
  if (!slug) {
    return res.status(400).json({ error: 'Category name must include alphanumeric characters.' });
  }

  const existing = db.prepare(`SELECT id FROM categories WHERE slug = ? OR LOWER(name) = LOWER(?)`).get(slug, cleanName);
  if (existing) {
    return res.status(409).json({ error: 'A category with this name already exists.' });
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(`INSERT INTO categories (id, name, slug, description, is_sample, created_at) VALUES (?, ?, ?, ?, 0, ?)`).run(
    id,
    cleanName,
    slug,
    cleanDesc,
    now
  );

  logActivity({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    action: 'create_category',
    entityType: 'category',
    entityId: id,
    summary: `Added category "${cleanName}"`,
  });

  res.status(201).json({
    category: { id, name: cleanName, slug, description: cleanDesc, isSample: false, bookCount: 0, createdAt: now },
  });
});

app.patch('/api/categories/:id', requireAuth, requireRole('admin'), (req: AuthRequest, res) => {
  const id = String(req.params.id);
  const { name, description } = req.body ?? {};
  const cleanName = String(name ?? '').trim();
  const cleanDesc = String(description ?? '').trim();
  if (cleanName.length < 2) {
    return res.status(400).json({ error: 'Category name must be at least 2 characters.' });
  }
  const slug = slugify(cleanName);
  const existing = db.prepare(`SELECT id FROM categories WHERE id = ?`).get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Category not found.' });
  }

  const conflict = db
    .prepare(`SELECT id FROM categories WHERE (slug = ? OR LOWER(name) = LOWER(?)) AND id != ?`)
    .get(slug, cleanName, id);
  if (conflict) {
    return res.status(409).json({ error: 'Another category already uses this name.' });
  }

  db.prepare(`UPDATE categories SET name = ?, slug = ?, description = ?, is_sample = 0 WHERE id = ?`).run(
    cleanName,
    slug,
    cleanDesc,
    id
  );
  res.json({ success: true });
});

app.delete('/api/categories/:id', requireAuth, requireRole('admin'), (req: AuthRequest, res) => {
  const id = String(req.params.id);
  const existing = db.prepare(`SELECT name FROM categories WHERE id = ?`).get(id) as { name: string } | undefined;
  if (!existing) {
    return res.status(404).json({ error: 'Category not found.' });
  }
  db.prepare(`DELETE FROM categories WHERE id = ?`).run(id);
  logActivity({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    action: 'delete_category',
    entityType: 'category',
    entityId: id,
    summary: `Removed category "${existing.name}"`,
  });
  res.json({ success: true });
});

// ============================================================================
// Books Routes
// ============================================================================

app.get('/api/books', (req, res) => {
  const q = String(req.query.q ?? '').trim().toLowerCase();
  const categoryId = String(req.query.categoryId ?? '').trim();
  const availability = String(req.query.availability ?? 'all').trim();

  const conditions: string[] = [];
  const params: (string | number)[] = [];

  if (q) {
    conditions.push(`(LOWER(b.title) LIKE ? OR LOWER(b.author) LIKE ? OR LOWER(b.isbn) LIKE ? OR LOWER(COALESCE(c.name, '')) LIKE ?)`);
    const pattern = `%${q}%`;
    params.push(pattern, pattern, pattern, pattern);
  }
  if (categoryId && categoryId !== 'all') {
    conditions.push(`b.category_id = ?`);
    params.push(categoryId);
  }
  if (availability === 'available') {
    conditions.push(`b.available_copies > 0`);
  } else if (availability === 'unavailable') {
    conditions.push(`b.available_copies = 0`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT b.*, c.name as category_name
       FROM books b
       LEFT JOIN categories c ON b.category_id = c.id
       ${whereClause}
       ORDER BY b.created_at DESC, b.title ASC`
    )
    .all(...params) as Record<string, unknown>[];

  res.json({ books: rows.map(mapBookRow) });
});

app.get('/api/books/:id', (req, res) => {
  const row = db
    .prepare(
      `SELECT b.*, c.name as category_name
       FROM books b
       LEFT JOIN categories c ON b.category_id = c.id
       WHERE b.id = ?`
    )
    .get(String(req.params.id)) as Record<string, unknown> | undefined;

  if (!row) {
    return res.status(404).json({ error: 'Book not found.' });
  }
  res.json({ book: mapBookRow(row) });
});

app.post('/api/books', requireAuth, requireRole('admin'), (req: AuthRequest, res) => {
  const {
    title,
    author,
    isbn,
    categoryId,
    description,
    coverUrl,
    shelfLocation,
    publishedYear,
    totalPages,
    totalCopies,
    availableCopies,
  } = req.body ?? {};

  const cleanTitle = String(title ?? '').trim();
  const cleanAuthor = String(author ?? '').trim();
  const cleanIsbn = String(isbn ?? '').trim();
  const cleanDesc = String(description ?? '').trim();
  const cleanShelf = String(shelfLocation ?? 'General Stacks').trim() || 'General Stacks';
  const yearNum = Number(publishedYear ?? 2024);
  const pagesNum = Math.floor(Number(totalPages ?? 320));
  const totalNum = Math.floor(Number(totalCopies ?? 1));
  const availNum = availableCopies !== undefined ? Math.floor(Number(availableCopies)) : totalNum;

  if (!cleanTitle || !cleanAuthor || !cleanIsbn) {
    return res.status(400).json({ error: 'Title, author, and ISBN are required.' });
  }
  if (!Number.isFinite(totalNum) || totalNum < 1 || availNum < 0 || availNum > totalNum) {
    return res.status(400).json({ error: 'Available copies must be between 0 and total copies.' });
  }
  if (!Number.isFinite(yearNum) || yearNum < 1400 || yearNum > 2100) {
    return res.status(400).json({ error: 'Please provide a valid publication year.' });
  }
  if (!Number.isFinite(pagesNum) || pagesNum < 1 || pagesNum > 10000) {
    return res.status(400).json({ error: 'Total pages must be between 1 and 10,000.' });
  }

  const safeCover = sanitizeCoverUrl(coverUrl);
  const existingIsbn = db.prepare(`SELECT id FROM books WHERE isbn = ?`).get(cleanIsbn);
  if (existingIsbn) {
    return res.status(409).json({ error: 'A book with this ISBN already exists in the catalog.' });
  }

  const validCategory = categoryId
    ? db.prepare(`SELECT id FROM categories WHERE id = ?`).get(String(categoryId))
    : null;

  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO books (id, title, author, isbn, category_id, description, cover_url, shelf_location, published_year, total_pages, total_copies, available_copies, is_sample, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
  ).run(
    id,
    cleanTitle,
    cleanAuthor,
    cleanIsbn,
    validCategory ? String(categoryId) : null,
    cleanDesc,
    safeCover,
    cleanShelf,
    yearNum,
    pagesNum,
    totalNum,
    availNum,
    now,
    now
  );

  logActivity({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    action: 'add_book',
    entityType: 'book',
    entityId: id,
    summary: `Added book "${cleanTitle}" (${totalNum} copies)`,
  });

  const row = db
    .prepare(
      `SELECT b.*, c.name as category_name FROM books b LEFT JOIN categories c ON b.category_id = c.id WHERE b.id = ?`
    )
    .get(id) as Record<string, unknown>;

  res.status(201).json({ book: mapBookRow(row) });
});

app.patch('/api/books/:id', requireAuth, requireRole('admin', 'librarian'), (req: AuthRequest, res) => {
  const id = String(req.params.id);
  const existing = db.prepare(`SELECT * FROM books WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    return res.status(404).json({ error: 'Book not found.' });
  }

  const user = req.user!;
  const body = req.body ?? {};

  // Librarians can update availability & shelf location; Admins can update all fields
  const cleanTitle = user.role === 'admin' && body.title !== undefined ? String(body.title).trim() : String(existing.title);
  const cleanAuthor = user.role === 'admin' && body.author !== undefined ? String(body.author).trim() : String(existing.author);
  const cleanIsbn = user.role === 'admin' && body.isbn !== undefined ? String(body.isbn).trim() : String(existing.isbn);
  const cleanDesc =
    user.role === 'admin' && body.description !== undefined ? String(body.description).trim() : String(existing.description);
  const cleanShelf = body.shelfLocation !== undefined ? String(body.shelfLocation).trim() : String(existing.shelf_location);
  const yearNum =
    user.role === 'admin' && body.publishedYear !== undefined ? Number(body.publishedYear) : Number(existing.published_year);
  const pagesNum =
    user.role === 'admin' && body.totalPages !== undefined
      ? Math.floor(Number(body.totalPages))
      : Number(existing.total_pages ?? 320);
  const totalNum =
    user.role === 'admin' && body.totalCopies !== undefined ? Math.floor(Number(body.totalCopies)) : Number(existing.total_copies);
  const availNum =
    body.availableCopies !== undefined ? Math.floor(Number(body.availableCopies)) : Number(existing.available_copies);
  const safeCover =
    user.role === 'admin' && body.coverUrl !== undefined
      ? sanitizeCoverUrl(body.coverUrl)
      : String(existing.cover_url);
  const nextCategoryId =
    user.role === 'admin' && body.categoryId !== undefined
      ? body.categoryId
        ? String(body.categoryId)
        : null
      : existing.category_id
        ? String(existing.category_id)
        : null;

  if (!cleanTitle || !cleanAuthor || !cleanIsbn) {
    return res.status(400).json({ error: 'Title, author, and ISBN are required.' });
  }
  if (!Number.isFinite(totalNum) || totalNum < 0 || availNum < 0 || availNum > totalNum) {
    return res.status(400).json({ error: 'Available copies must be between 0 and total copies.' });
  }
  if (!Number.isFinite(pagesNum) || pagesNum < 1 || pagesNum > 10000) {
    return res.status(400).json({ error: 'Total pages must be between 1 and 10,000.' });
  }

  const dupIsbn = db.prepare(`SELECT id FROM books WHERE isbn = ? AND id != ?`).get(cleanIsbn, id);
  if (dupIsbn) {
    return res.status(409).json({ error: 'Another book already uses this ISBN.' });
  }

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE books
     SET title = ?, author = ?, isbn = ?, category_id = ?, description = ?, cover_url = ?,
         shelf_location = ?, published_year = ?, total_pages = ?, total_copies = ?, available_copies = ?, is_sample = 0, updated_at = ?
     WHERE id = ?`
  ).run(
    cleanTitle,
    cleanAuthor,
    cleanIsbn,
    nextCategoryId,
    cleanDesc,
    safeCover,
    cleanShelf,
    yearNum,
    pagesNum,
    totalNum,
    availNum,
    now,
    id
  );

  logActivity({
    actorId: user.id,
    actorName: user.fullName,
    action: 'update_book',
    entityType: 'book',
    entityId: id,
    summary: `Updated "${cleanTitle}" (Available: ${availNum}/${totalNum})`,
  });

  const updated = db
    .prepare(`SELECT b.*, c.name as category_name FROM books b LEFT JOIN categories c ON b.category_id = c.id WHERE b.id = ?`)
    .get(id) as Record<string, unknown>;
  res.json({ book: mapBookRow(updated) });
});

app.delete('/api/books/:id', requireAuth, requireRole('admin'), (req: AuthRequest, res) => {
  const id = String(req.params.id);
  const existing = db.prepare(`SELECT title FROM books WHERE id = ?`).get(id) as { title: string } | undefined;
  if (!existing) {
    return res.status(404).json({ error: 'Book not found.' });
  }

  const activeLoans = db
    .prepare(`SELECT COUNT(*) as count FROM borrow_records WHERE book_id = ? AND status != 'returned'`)
    .get(id) as { count: number };
  if (activeLoans.count > 0) {
    return res.status(409).json({ error: 'Cannot delete a book with active unreturned copies.' });
  }

  db.prepare(`DELETE FROM books WHERE id = ?`).run(id);
  logActivity({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    action: 'delete_book',
    entityType: 'book',
    entityId: id,
    summary: `Deleted book "${existing.title}" from catalog`,
  });
  res.json({ success: true });
});

// ============================================================================
// Borrow Requests Routes
// ============================================================================

app.get('/api/requests', requireAuth, (req: AuthRequest, res) => {
  const user = req.user!;
  const isStaff = user.role === 'admin' || user.role === 'librarian';
  const whereClause = isStaff ? '' : 'WHERE br.user_id = ?';
  const params = isStaff ? [] : [user.id];

  const rows = db
    .prepare(
      `SELECT br.*,
              b.title as book_title, b.author as book_author, b.isbn as book_isbn, b.available_copies as book_available_copies,
              p.full_name as user_name, p.email as user_email, p.student_id as user_student_id, p.department as user_department
       FROM borrow_requests br
       JOIN books b ON br.book_id = b.id
       JOIN profiles p ON br.user_id = p.id
       ${whereClause}
       ORDER BY CASE br.status WHEN 'pending' THEN 0 ELSE 1 END, br.requested_at DESC`
    )
    .all(...params) as Record<string, unknown>[];

  res.json({
    requests: rows.map((r) => ({
      id: String(r.id),
      bookId: String(r.book_id),
      bookTitle: String(r.book_title),
      bookAuthor: String(r.book_author),
      bookIsbn: String(r.book_isbn),
      bookAvailableCopies: Number(r.book_available_copies),
      userId: String(r.user_id),
      userName: String(r.user_name),
      userEmail: String(r.user_email),
      userStudentId: r.user_student_id ? String(r.user_student_id) : null,
      userDepartment: String(r.user_department ?? ''),
      status: String(r.status),
      notes: String(r.notes ?? ''),
      requestedAt: String(r.requested_at),
      reviewedAt: r.reviewed_at ? String(r.reviewed_at) : null,
    })),
  });
});

app.post('/api/requests', requireAuth, (req: AuthRequest, res) => {
  const user = req.user!;
  const { bookId, notes } = req.body ?? {};
  const cleanBookId = String(bookId ?? '').trim();
  const cleanNotes = String(notes ?? '').trim().slice(0, 300);

  if (!cleanBookId) {
    return res.status(400).json({ error: 'Book ID is required.' });
  }

  try {
    const requestRecord = runInTransaction(() => {
      const book = db.prepare(`SELECT id, title, available_copies FROM books WHERE id = ?`).get(cleanBookId) as
        | { id: string; title: string; available_copies: number }
        | undefined;
      if (!book) {
        const err = new Error('Book not found.') as Error & { status?: number };
        err.status = 404;
        throw err;
      }
      if (book.available_copies < 1) {
        const err = new Error('No copies of this book are currently available to request.') as Error & { status?: number };
        err.status = 409;
        throw err;
      }

      const existingPending = db
        .prepare(`SELECT id FROM borrow_requests WHERE book_id = ? AND user_id = ? AND status = 'pending'`)
        .get(cleanBookId, user.id);
      if (existingPending) {
        const err = new Error('You already have a pending request for this book.') as Error & { status?: number };
        err.status = 409;
        throw err;
      }

      const existingLoan = db
        .prepare(`SELECT id FROM borrow_records WHERE book_id = ? AND user_id = ? AND status != 'returned'`)
        .get(cleanBookId, user.id);
      if (existingLoan) {
        const err = new Error('You already have an active borrowed copy of this book.') as Error & { status?: number };
        err.status = 409;
        throw err;
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO borrow_requests (id, book_id, user_id, status, notes, requested_at)
         VALUES (?, ?, ?, 'pending', ?, ?)`
      ).run(id, cleanBookId, user.id, cleanNotes, now);

      logActivity({
        actorId: user.id,
        actorName: user.fullName,
        action: 'request_book',
        entityType: 'borrow_request',
        entityId: id,
        summary: `Requested "${book.title}"`,
      });

      return { id, bookId: cleanBookId, status: 'pending', requestedAt: now };
    });

    res.status(201).json({ request: requestRecord });
  } catch (error: unknown) {
    const err = error as Error & { status?: number };
    res.status(err.status ?? 500).json({ error: err.message || 'Could not submit borrow request.' });
  }
});

app.patch('/api/requests/:id/cancel', requireAuth, (req: AuthRequest, res) => {
  const user = req.user!;
  const id = String(req.params.id);
  const existing = db.prepare(`SELECT user_id, status FROM borrow_requests WHERE id = ?`).get(id) as
    | { user_id: string; status: string }
    | undefined;

  if (!existing) {
    return res.status(404).json({ error: 'Request not found.' });
  }
  if (existing.user_id !== user.id && user.role !== 'admin') {
    return res.status(403).json({ error: 'You can only cancel your own requests.' });
  }
  if (existing.status !== 'pending') {
    return res.status(409).json({ error: 'Only pending requests can be cancelled.' });
  }

  db.prepare(`UPDATE borrow_requests SET status = 'cancelled', reviewed_at = ? WHERE id = ?`).run(
    new Date().toISOString(),
    id
  );
  res.json({ success: true });
});

// Atomic Approve & Issue Transaction (prevents simultaneous double-borrowing!)
app.post('/api/requests/:id/approve', requireAuth, requireRole('admin', 'librarian'), (req: AuthRequest, res) => {
  const staff = req.user!;
  const requestId = String(req.params.id);
  const dueDays = Math.min(90, Math.max(1, Number(req.body?.dueDays ?? 14)));
  const customDueDate = req.body?.dueDate ? new Date(String(req.body.dueDate)) : null;

  const dueIso =
    customDueDate && !Number.isNaN(customDueDate.getTime())
      ? customDueDate.toISOString()
      : new Date(Date.now() + dueDays * 24 * 60 * 60 * 1000).toISOString();

  try {
    const result = runInTransaction(() => {
      const reqRow = db
        .prepare(`SELECT id, book_id, user_id, status FROM borrow_requests WHERE id = ?`)
        .get(requestId) as { id: string; book_id: string; user_id: string; status: string } | undefined;

      if (!reqRow) {
        const err = new Error('Borrow request not found.') as Error & { status?: number };
        err.status = 404;
        throw err;
      }
      if (reqRow.status !== 'pending') {
        const err = new Error('This request has already been processed.') as Error & { status?: number };
        err.status = 409;
        throw err;
      }

      const activeLoan = db
        .prepare(`SELECT id FROM borrow_records WHERE book_id = ? AND user_id = ? AND status != 'returned'`)
        .get(reqRow.book_id, reqRow.user_id);
      if (activeLoan) {
        const err = new Error('Student already has an unreturned copy of this book.') as Error & { status?: number };
        err.status = 409;
        throw err;
      }

      // Atomic conditional decrement
      const decrement = db
        .prepare(
          `UPDATE books
           SET available_copies = available_copies - 1, updated_at = ?
           WHERE id = ? AND available_copies > 0`
        )
        .run(new Date().toISOString(), reqRow.book_id);

      if (decrement.changes !== 1) {
        const err = new Error('No available copies remaining for this book.') as Error & { status?: number };
        err.status = 409;
        throw err;
      }

      const now = new Date().toISOString();
      db.prepare(`UPDATE borrow_requests SET status = 'approved', reviewed_by = ?, reviewed_at = ? WHERE id = ?`).run(
        staff.id,
        now,
        requestId
      );

      const recordId = crypto.randomUUID();
      db.prepare(
        `INSERT INTO borrow_records (id, book_id, user_id, request_id, issued_by, issued_at, due_date, status, is_sample)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'issued', 0)`
      ).run(recordId, reqRow.book_id, reqRow.user_id, requestId, staff.id, now, dueIso);

      const book = db.prepare(`SELECT title FROM books WHERE id = ?`).get(reqRow.book_id) as { title: string };
      const borrower = db.prepare(`SELECT full_name FROM profiles WHERE id = ?`).get(reqRow.user_id) as {
        full_name: string;
      };

      logActivity({
        actorId: staff.id,
        actorName: staff.fullName,
        action: 'issue_book',
        entityType: 'borrow_record',
        entityId: recordId,
        summary: `Approved request & issued "${book.title}" to ${borrower.full_name}`,
      });

      return { recordId };
    });

    res.json({ success: true, recordId: result.recordId });
  } catch (error: unknown) {
    const err = error as Error & { status?: number };
    res.status(err.status ?? 500).json({ error: err.message || 'Failed to approve borrow request.' });
  }
});

app.post('/api/requests/:id/decline', requireAuth, requireRole('admin', 'librarian'), (req: AuthRequest, res) => {
  const staff = req.user!;
  const id = String(req.params.id);
  const notes = String(req.body?.notes ?? '').trim().slice(0, 300);

  const existing = db.prepare(`SELECT id, status FROM borrow_requests WHERE id = ?`).get(id) as
    | { id: string; status: string }
    | undefined;
  if (!existing) {
    return res.status(404).json({ error: 'Request not found.' });
  }
  if (existing.status !== 'pending') {
    return res.status(409).json({ error: 'Only pending requests can be declined.' });
  }

  db.prepare(
    `UPDATE borrow_requests SET status = 'declined', notes = CASE WHEN ? != '' THEN ? ELSE notes END, reviewed_by = ?, reviewed_at = ? WHERE id = ?`
  ).run(notes, notes, staff.id, new Date().toISOString(), id);

  logActivity({
    actorId: staff.id,
    actorName: staff.fullName,
    action: 'decline_request',
    entityType: 'borrow_request',
    entityId: id,
    summary: `Declined borrow request ${id.slice(0, 8)}`,
  });

  res.json({ success: true });
});

// ============================================================================
// Circulation (Issue & Return Records) Routes
// ============================================================================

app.get('/api/records', requireAuth, (req: AuthRequest, res) => {
  const user = req.user!;
  const isStaff = user.role === 'admin' || user.role === 'librarian';
  const targetUserId = isStaff && req.query.userId ? String(req.query.userId) : isStaff ? null : user.id;

  const whereClause = targetUserId ? 'WHERE rec.user_id = ?' : '';
  const params = targetUserId ? [targetUserId] : [];

  const rows = db
    .prepare(
      `SELECT rec.*,
              b.title as book_title, b.author as book_author, b.isbn as book_isbn, b.cover_url as book_cover_url,
              p.full_name as user_name, p.email as user_email, p.student_id as user_student_id, p.department as user_department,
              staff.full_name as issued_by_name
       FROM borrow_records rec
       JOIN books b ON rec.book_id = b.id
       JOIN profiles p ON rec.user_id = p.id
       LEFT JOIN profiles staff ON rec.issued_by = staff.id
       ${whereClause}
       ORDER BY CASE WHEN rec.status != 'returned' THEN 0 ELSE 1 END, rec.issued_at DESC`
    )
    .all(...params) as Record<string, unknown>[];

  res.json({ records: rows.map(mapBorrowRecordRow) });
});

app.post('/api/records/issue', requireAuth, requireRole('admin', 'librarian'), (req: AuthRequest, res) => {
  const staff = req.user!;
  const { bookId, userId, dueDate, dueDays } = req.body ?? {};
  const cleanBookId = String(bookId ?? '').trim();
  const cleanUserId = String(userId ?? '').trim();

  if (!cleanBookId || !cleanUserId) {
    return res.status(400).json({ error: 'Both book and member must be selected.' });
  }

  const parsedDue = dueDate ? new Date(String(dueDate)) : null;
  const days = Math.min(90, Math.max(1, Number(dueDays ?? 14)));
  const dueIso =
    parsedDue && !Number.isNaN(parsedDue.getTime())
      ? parsedDue.toISOString()
      : new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();

  try {
    const result = runInTransaction(() => {
      const member = db.prepare(`SELECT id, full_name FROM profiles WHERE id = ?`).get(cleanUserId) as
        | { id: string; full_name: string }
        | undefined;
      if (!member) {
        const err = new Error('Selected member was not found.') as Error & { status?: number };
        err.status = 404;
        throw err;
      }

      const activeLoan = db
        .prepare(`SELECT id FROM borrow_records WHERE book_id = ? AND user_id = ? AND status != 'returned'`)
        .get(cleanBookId, cleanUserId);
      if (activeLoan) {
        const err = new Error('This member already holds an unreturned copy of the selected book.') as Error & {
          status?: number;
        };
        err.status = 409;
        throw err;
      }

      const decrement = db
        .prepare(
          `UPDATE books
           SET available_copies = available_copies - 1, updated_at = ?
           WHERE id = ? AND available_copies > 0`
        )
        .run(new Date().toISOString(), cleanBookId);

      if (decrement.changes !== 1) {
        const err = new Error('No available copies left for this book.') as Error & { status?: number };
        err.status = 409;
        throw err;
      }

      const now = new Date().toISOString();
      const recordId = crypto.randomUUID();
      db.prepare(
        `INSERT INTO borrow_records (id, book_id, user_id, request_id, issued_by, issued_at, due_date, status, is_sample)
         VALUES (?, ?, ?, NULL, ?, ?, ?, 'issued', 0)`
      ).run(recordId, cleanBookId, cleanUserId, staff.id, now, dueIso);

      // Auto-approve any matching pending request by this member for this book
      db.prepare(
        `UPDATE borrow_requests SET status = 'approved', reviewed_by = ?, reviewed_at = ?
         WHERE book_id = ? AND user_id = ? AND status = 'pending'`
      ).run(staff.id, now, cleanBookId, cleanUserId);

      const book = db.prepare(`SELECT title FROM books WHERE id = ?`).get(cleanBookId) as { title: string };
      logActivity({
        actorId: staff.id,
        actorName: staff.fullName,
        action: 'issue_book',
        entityType: 'borrow_record',
        entityId: recordId,
        summary: `Issued "${book.title}" to ${member.full_name}`,
      });

      return { recordId };
    });

    res.status(201).json({ success: true, recordId: result.recordId });
  } catch (error: unknown) {
    const err = error as Error & { status?: number };
    res.status(err.status ?? 500).json({ error: err.message || 'Failed to issue book.' });
  }
});

function resequenceWaitingQueue(bookId: string) {
  const waitingRows = db
    .prepare(
      `SELECT id FROM book_reservations
       WHERE book_id = ? AND status = 'waiting'
       ORDER BY reserved_at ASC`
    )
    .all(bookId) as { id: string }[];

  const upd = db.prepare(`UPDATE book_reservations SET queue_position = ? WHERE id = ?`);
  waitingRows.forEach((row, idx) => {
    upd.run(idx + 1, row.id);
  });
}

function promoteNextWaiterOrRestoreCopy(bookId: string, nowIso: string): string | null {
  const nextWaiter = db
    .prepare(
      `SELECT r.id, r.user_id, p.full_name as user_name
       FROM book_reservations r
       JOIN profiles p ON p.id = r.user_id
       WHERE r.book_id = ? AND r.status = 'waiting'
       ORDER BY r.reserved_at ASC
       LIMIT 1`
    )
    .get(bookId) as { id: string; user_id: string; user_name: string } | undefined;

  if (nextWaiter) {
    const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
    db.prepare(
      `UPDATE book_reservations
       SET status = 'ready_for_pickup', queue_position = 0, ready_at = ?, expires_at = ?
       WHERE id = ?`
    ).run(nowIso, expiresAt, nextWaiter.id);
    resequenceWaitingQueue(bookId);
    return nextWaiter.user_name;
  }

  db.prepare(
    `UPDATE books
     SET available_copies = MIN(total_copies, available_copies + 1), updated_at = ?
     WHERE id = ?`
  ).run(nowIso, bookId);
  return null;
}

function expireStaleReservations() {
  const nowIso = new Date().toISOString();
  const expired = db
    .prepare(
      `SELECT id, book_id FROM book_reservations
       WHERE status = 'ready_for_pickup' AND expires_at IS NOT NULL AND expires_at < ?`
    )
    .all(nowIso) as { id: string; book_id: string }[];

  for (const row of expired) {
    db.prepare(`UPDATE book_reservations SET status = 'expired' WHERE id = ?`).run(row.id);
    promoteNextWaiterOrRestoreCopy(row.book_id, nowIso);
  }
}

app.post('/api/records/:id/return', requireAuth, requireRole('admin', 'librarian'), (req: AuthRequest, res) => {
  const staff = req.user!;
  const recordId = String(req.params.id);

  try {
    const outcome = runInTransaction(() => {
      expireStaleReservations();
      const rec = db
        .prepare(`SELECT id, book_id, user_id, status FROM borrow_records WHERE id = ?`)
        .get(recordId) as { id: string; book_id: string; user_id: string; status: string } | undefined;

      if (!rec) {
        const err = new Error('Circulation record not found.') as Error & { status?: number };
        err.status = 404;
        throw err;
      }
      if (rec.status === 'returned') {
        const err = new Error('This copy has already been marked as returned.') as Error & { status?: number };
        err.status = 409;
        throw err;
      }

      const now = new Date().toISOString();
      db.prepare(`UPDATE borrow_records SET status = 'returned', returned_at = ? WHERE id = ?`).run(now, recordId);

      const promotedMemberName = promoteNextWaiterOrRestoreCopy(rec.book_id, now);
      const book = db.prepare(`SELECT title FROM books WHERE id = ?`).get(rec.book_id) as { title: string };
      const member = db.prepare(`SELECT full_name FROM profiles WHERE id = ?`).get(rec.user_id) as {
        full_name: string;
      };

      logActivity({
        actorId: staff.id,
        actorName: staff.fullName,
        action: 'return_book',
        entityType: 'borrow_record',
        entityId: recordId,
        summary: promotedMemberName
          ? `Accepted return of "${book.title}" from ${member.full_name} & held copy for ${promotedMemberName}`
          : `Accepted return of "${book.title}" from ${member.full_name}`,
      });

      const newlyUnlocked = evaluateAndUnlockAchievements(rec.user_id);
      return { promotedMemberName, newlyUnlocked };
    });

    res.json({ success: true, ...outcome });
  } catch (error: unknown) {
    const err = error as Error & { status?: number };
    res.status(err.status ?? 500).json({ error: err.message || 'Failed to process return.' });
  }
});

// ============================================================================
// AI-Powered Book Recommendations (Server-Side Gemini API)
// ============================================================================

app.post('/api/recommendations', requireAuth, async (req: AuthRequest, res) => {
  const user = req.user!;
  const interestPrompt = String(req.body?.focus ?? '').trim().slice(0, 200);
  const apiKey = process.env.GEMINI_API_KEY?.trim();

  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return res.status(503).json({
      error: 'AI recommendations require GEMINI_API_KEY to be configured in Settings > Secrets.',
    });
  }

  try {
    const borrowHistory = db
      .prepare(
        `SELECT b.id, b.title, b.author, COALESCE(c.name, 'General') as category_name, rec.status
         FROM borrow_records rec
         JOIN books b ON b.id = rec.book_id
         LEFT JOIN categories c ON c.id = b.category_id
         WHERE rec.user_id = ?
         ORDER BY rec.issued_at DESC
         LIMIT 10`
      )
      .all(user.id) as { id: string; title: string; author: string; category_name: string; status: string }[];

    const trackedProgress = db
      .prepare(
        `SELECT b.id, b.title, rp.status, rp.current_page, rp.total_pages
         FROM reading_progress rp
         JOIN books b ON b.id = rp.book_id
         WHERE rp.user_id = ?
         ORDER BY rp.updated_at DESC
         LIMIT 8`
      )
      .all(user.id) as { id: string; title: string; status: string; current_page: number; total_pages: number }[];

    const catalogRows = db
      .prepare(
        `SELECT b.*, c.name as category_name
         FROM books b
         LEFT JOIN categories c ON b.category_id = c.id
         ORDER BY b.available_copies DESC, b.title ASC`
      )
      .all() as Record<string, unknown>[];

    if (catalogRows.length === 0) {
      return res.json({ recommendations: [] });
    }

    const catalogSummary = catalogRows.map((b) => ({
      id: String(b.id),
      title: String(b.title),
      author: String(b.author),
      category: b.category_name ? String(b.category_name) : 'Uncategorized',
      availableCopies: Number(b.available_copies),
      totalPages: Number(b.total_pages ?? 320),
      description: String(b.description ?? '').slice(0, 220),
    }));

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const prompt = [
      `You are the academic librarian advisor for BookBridge.`,
      `Recommend up to 4 distinct books exclusively from the provided catalog JSON that best fit this library member.`,
      `Member profile: Department="${user.department}", College="${user.collegeName}", Role="${user.role}".`,
      interestPrompt ? `Member's stated reading focus right now: "${interestPrompt}".` : '',
      borrowHistory.length > 0
        ? `Recent borrowings: ${borrowHistory.map((h) => `"${h.title}" (${h.category_name}, ${h.status})`).join('; ')}.`
        : `Recent borrowings: None yet.`,
      trackedProgress.length > 0
        ? `Reading progress log: ${trackedProgress.map((p) => `"${p.title}" (${p.status}, ${p.current_page}/${p.total_pages}p)`).join('; ')}.`
        : '',
      `Prefer available books and titles the member has not already completed unless relevant. Use ONLY exact book IDs from the catalog below.`,
      `Catalog JSON: ${JSON.stringify(catalogSummary)}`,
    ]
      .filter(Boolean)
      .join('\n');

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            recommendations: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  bookId: { type: Type.STRING },
                  reason: { type: Type.STRING },
                  matchTag: { type: Type.STRING },
                },
                required: ['bookId', 'reason', 'matchTag'],
              },
            },
          },
          required: ['recommendations'],
        },
      },
    });

    const rawText = response.text;
    if (!rawText) {
      return res.status(502).json({ error: 'Gemini returned an empty recommendation response.' });
    }

    const parsed = JSON.parse(rawText) as {
      recommendations?: { bookId: string; reason: string; matchTag: string }[];
    };

    const bookMap = new Map(catalogRows.map((r) => [String(r.id), mapBookRow(r)]));
    const seen = new Set<string>();
    const recommendations = (parsed.recommendations ?? [])
      .filter((item) => {
        if (!item?.bookId || seen.has(item.bookId) || !bookMap.has(item.bookId)) return false;
        seen.add(item.bookId);
        return true;
      })
      .slice(0, 4)
      .map((item) => ({
        book: bookMap.get(item.bookId)!,
        reason: String(item.reason).trim(),
        matchTag: String(item.matchTag).trim().slice(0, 32) || 'Recommended',
      }));

    return res.json({ recommendations });
  } catch (error: unknown) {
    const err = error as Error & { status?: number };
    const status = typeof err.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 502;
    return res.status(status).json({
      error: err.message || 'Failed to generate AI book recommendations.',
    });
  }
});

// ============================================================================
// Reading Progress Tracker Routes
// ============================================================================

function mapReadingProgressRow(row: Record<string, unknown>) {
  const currentPage = Number(row.current_page ?? 0);
  const totalPages = Math.max(1, Number(row.total_pages ?? 320));
  const percentComplete = Math.min(100, Math.round((currentPage / totalPages) * 100));
  return {
    id: String(row.id),
    userId: String(row.user_id),
    bookId: String(row.book_id),
    bookTitle: String(row.book_title),
    bookAuthor: String(row.book_author),
    bookCoverUrl: String(row.book_cover_url ?? ''),
    categoryName: row.category_name ? String(row.category_name) : 'Uncategorized',
    currentPage,
    totalPages,
    percentComplete,
    status: String(row.status) as 'not_started' | 'reading' | 'completed',
    notes: String(row.notes ?? ''),
    startedAt: row.started_at ? String(row.started_at) : null,
    completedAt: row.completed_at ? String(row.completed_at) : null,
    updatedAt: String(row.updated_at),
  };
}

app.get('/api/reading-progress', requireAuth, (req: AuthRequest, res) => {
  const rows = db
    .prepare(
      `SELECT rp.*, b.title as book_title, b.author as book_author, b.cover_url as book_cover_url,
              c.name as category_name
       FROM reading_progress rp
       JOIN books b ON b.id = rp.book_id
       LEFT JOIN categories c ON c.id = b.category_id
       WHERE rp.user_id = ?
       ORDER BY rp.updated_at DESC`
    )
    .all(req.user!.id) as Record<string, unknown>[];

  res.json({ progressList: rows.map(mapReadingProgressRow) });
});

app.put('/api/reading-progress', requireAuth, (req: AuthRequest, res) => {
  const user = req.user!;
  const { bookId, currentPage, totalPages, status, notes } = req.body ?? {};
  const cleanBookId = String(bookId ?? '').trim();

  if (!cleanBookId) {
    return res.status(400).json({ error: 'Book ID is required.' });
  }

  try {
    const result = runInTransaction(() => {
      const book = db
        .prepare(`SELECT id, title, total_pages FROM books WHERE id = ?`)
        .get(cleanBookId) as { id: string; title: string; total_pages: number } | undefined;

      if (!book) {
        const err = new Error('Book not found.') as Error & { status?: number };
        err.status = 404;
        throw err;
      }

      const existing = db
        .prepare(`SELECT * FROM reading_progress WHERE user_id = ? AND book_id = ?`)
        .get(user.id, cleanBookId) as Record<string, unknown> | undefined;

      const resolvedTotal = Math.min(
        10000,
        Math.max(1, Math.floor(Number(totalPages ?? existing?.total_pages ?? book.total_pages ?? 320)))
      );
      let resolvedPage = Math.min(resolvedTotal, Math.max(0, Math.floor(Number(currentPage ?? existing?.current_page ?? 0))));
      let resolvedStatus: 'not_started' | 'reading' | 'completed' =
        status === 'not_started' || status === 'reading' || status === 'completed'
          ? status
          : resolvedPage >= resolvedTotal
            ? 'completed'
            : resolvedPage > 0
              ? 'reading'
              : 'not_started';

      if (resolvedStatus === 'completed') {
        resolvedPage = resolvedTotal;
      } else if (resolvedPage >= resolvedTotal) {
        resolvedStatus = 'completed';
      } else if (resolvedPage > 0 && resolvedStatus === 'not_started') {
        resolvedStatus = 'reading';
      }

      const cleanNotes = notes !== undefined ? String(notes).trim().slice(0, 500) : String(existing?.notes ?? '');
      const now = new Date().toISOString();
      const startedAt =
        existing?.started_at
          ? String(existing.started_at)
          : resolvedStatus !== 'not_started' || resolvedPage > 0
            ? now
            : null;
      const completedAt =
        resolvedStatus === 'completed'
          ? existing?.completed_at
            ? String(existing.completed_at)
            : now
          : null;

      if (existing) {
        db.prepare(
          `UPDATE reading_progress
           SET current_page = ?, total_pages = ?, status = ?, notes = ?, started_at = ?, completed_at = ?, updated_at = ?
           WHERE id = ?`
        ).run(resolvedPage, resolvedTotal, resolvedStatus, cleanNotes, startedAt, completedAt, now, String(existing.id));
      } else {
        db.prepare(
          `INSERT INTO reading_progress (id, user_id, book_id, current_page, total_pages, status, notes, started_at, completed_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          crypto.randomUUID(),
          user.id,
          cleanBookId,
          resolvedPage,
          resolvedTotal,
          resolvedStatus,
          cleanNotes,
          startedAt,
          completedAt,
          now
        );
      }

      if (resolvedStatus === 'completed' && existing?.status !== 'completed') {
        logActivity({
          actorId: user.id,
          actorName: user.fullName,
          action: 'complete_reading',
          entityType: 'reading_progress',
          entityId: cleanBookId,
          summary: `Completed reading "${book.title}" (${resolvedTotal} pages)`,
        });
      }

      const newlyUnlocked = evaluateAndUnlockAchievements(user.id);
      const updatedRow = db
        .prepare(
          `SELECT rp.*, b.title as book_title, b.author as book_author, b.cover_url as book_cover_url,
                  c.name as category_name
           FROM reading_progress rp
           JOIN books b ON b.id = rp.book_id
           LEFT JOIN categories c ON c.id = b.category_id
           WHERE rp.user_id = ? AND rp.book_id = ?`
        )
        .get(user.id, cleanBookId) as Record<string, unknown>;

      return { progress: mapReadingProgressRow(updatedRow), newlyUnlocked };
    });

    res.json(result);
  } catch (error: unknown) {
    const err = error as Error & { status?: number };
    res.status(err.status ?? 500).json({ error: err.message || 'Failed to update reading progress.' });
  }
});

// ============================================================================
// Smart Book Reservation & Waiting List Routes
// ============================================================================

function mapReservationRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    bookId: String(row.book_id),
    bookTitle: String(row.book_title),
    bookAuthor: String(row.book_author),
    bookIsbn: String(row.book_isbn),
    bookAvailableCopies: Number(row.book_available_copies ?? 0),
    userId: String(row.user_id),
    userName: String(row.user_name),
    userEmail: String(row.user_email),
    userStudentId: row.user_student_id ? String(row.user_student_id) : null,
    status: String(row.status) as 'waiting' | 'ready_for_pickup' | 'fulfilled' | 'cancelled' | 'expired',
    queuePosition: Number(row.queue_position ?? 0),
    totalWaitingForBook: Number(row.total_waiting_for_book ?? 0),
    reservedAt: String(row.reserved_at),
    readyAt: row.ready_at ? String(row.ready_at) : null,
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    fulfilledAt: row.fulfilled_at ? String(row.fulfilled_at) : null,
  };
}

app.get('/api/reservations', requireAuth, (req: AuthRequest, res) => {
  const user = req.user!;
  const isStaff = user.role === 'admin' || user.role === 'librarian';
  const targetBookId = req.query.bookId ? String(req.query.bookId).trim() : null;

  const rows = runInTransaction(() => {
    expireStaleReservations();
    const conditions: string[] = [];
    const params: string[] = [];

    if (!isStaff) {
      conditions.push(`r.user_id = ?`);
      params.push(user.id);
    }
    if (targetBookId) {
      conditions.push(`r.book_id = ?`);
      params.push(targetBookId);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    return db
      .prepare(
        `SELECT r.*,
                b.title as book_title, b.author as book_author, b.isbn as book_isbn, b.available_copies as book_available_copies,
                p.full_name as user_name, p.email as user_email, p.student_id as user_student_id,
                (SELECT COUNT(*) FROM book_reservations w WHERE w.book_id = r.book_id AND w.status = 'waiting') as total_waiting_for_book
         FROM book_reservations r
         JOIN books b ON b.id = r.book_id
         JOIN profiles p ON p.id = r.user_id
         ${whereClause}
         ORDER BY
           CASE r.status
             WHEN 'ready_for_pickup' THEN 0
             WHEN 'waiting' THEN 1
             ELSE 2
           END,
           r.queue_position ASC,
           r.reserved_at DESC`
      )
      .all(...params) as Record<string, unknown>[];
  });

  res.json({ reservations: rows.map(mapReservationRow) });
});

app.post('/api/reservations', requireAuth, (req: AuthRequest, res) => {
  const user = req.user!;
  const cleanBookId = String(req.body?.bookId ?? '').trim();

  if (!cleanBookId) {
    return res.status(400).json({ error: 'Book ID is required.' });
  }

  try {
    const created = runInTransaction(() => {
      expireStaleReservations();
      const book = db
        .prepare(`SELECT id, title, available_copies FROM books WHERE id = ?`)
        .get(cleanBookId) as { id: string; title: string; available_copies: number } | undefined;

      if (!book) {
        const err = new Error('Book not found.') as Error & { status?: number };
        err.status = 404;
        throw err;
      }

      const activeLoan = db
        .prepare(`SELECT id FROM borrow_records WHERE book_id = ? AND user_id = ? AND status != 'returned'`)
        .get(cleanBookId, user.id);
      if (activeLoan) {
        const err = new Error('You already have this book checked out.') as Error & { status?: number };
        err.status = 409;
        throw err;
      }

      const activeReq = db
        .prepare(`SELECT id FROM borrow_requests WHERE book_id = ? AND user_id = ? AND status = 'pending'`)
        .get(cleanBookId, user.id);
      if (activeReq) {
        const err = new Error('You already have a pending borrow request for this book.') as Error & { status?: number };
        err.status = 409;
        throw err;
      }

      const existingRes = db
        .prepare(
          `SELECT id FROM book_reservations WHERE book_id = ? AND user_id = ? AND status IN ('waiting', 'ready_for_pickup')`
        )
        .get(cleanBookId, user.id);
      if (existingRes) {
        const err = new Error('You already hold an active reservation or waitlist spot for this book.') as Error & {
          status?: number;
        };
        err.status = 409;
        throw err;
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();

      if (book.available_copies > 0) {
        db.prepare(`UPDATE books SET available_copies = available_copies - 1, updated_at = ? WHERE id = ?`).run(
          now,
          cleanBookId
        );
        const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
        db.prepare(
          `INSERT INTO book_reservations (id, book_id, user_id, status, queue_position, reserved_at, ready_at, expires_at)
           VALUES (?, ?, ?, 'ready_for_pickup', 0, ?, ?, ?)`
        ).run(id, cleanBookId, user.id, now, now, expiresAt);

        logActivity({
          actorId: user.id,
          actorName: user.fullName,
          action: 'reserve_book',
          entityType: 'book_reservation',
          entityId: id,
          summary: `Placed 48-hour shelf hold on "${book.title}"`,
        });
      } else {
        const queueAgg = db
          .prepare(`SELECT COUNT(*) as count FROM book_reservations WHERE book_id = ? AND status = 'waiting'`)
          .get(cleanBookId) as { count: number };
        const nextPosition = Number(queueAgg.count ?? 0) + 1;

        db.prepare(
          `INSERT INTO book_reservations (id, book_id, user_id, status, queue_position, reserved_at)
           VALUES (?, ?, ?, 'waiting', ?, ?)`
        ).run(id, cleanBookId, user.id, nextPosition, now);

        logActivity({
          actorId: user.id,
          actorName: user.fullName,
          action: 'join_waitlist',
          entityType: 'book_reservation',
          entityId: id,
          summary: `Joined waiting list (#${nextPosition}) for "${book.title}"`,
        });
      }

      const row = db
        .prepare(
          `SELECT r.*,
                  b.title as book_title, b.author as book_author, b.isbn as book_isbn, b.available_copies as book_available_copies,
                  p.full_name as user_name, p.email as user_email, p.student_id as user_student_id,
                  (SELECT COUNT(*) FROM book_reservations w WHERE w.book_id = r.book_id AND w.status = 'waiting') as total_waiting_for_book
           FROM book_reservations r
           JOIN books b ON b.id = r.book_id
           JOIN profiles p ON p.id = r.user_id
           WHERE r.id = ?`
        )
        .get(id) as Record<string, unknown>;

      return mapReservationRow(row);
    });

    res.status(201).json({ reservation: created });
  } catch (error: unknown) {
    const err = error as Error & { status?: number };
    res.status(err.status ?? 500).json({ error: err.message || 'Could not create reservation.' });
  }
});

app.patch('/api/reservations/:id/cancel', requireAuth, (req: AuthRequest, res) => {
  const user = req.user!;
  const id = String(req.params.id);

  try {
    runInTransaction(() => {
      expireStaleReservations();
      const existing = db
        .prepare(`SELECT id, book_id, user_id, status FROM book_reservations WHERE id = ?`)
        .get(id) as { id: string; book_id: string; user_id: string; status: string } | undefined;

      if (!existing) {
        const err = new Error('Reservation not found.') as Error & { status?: number };
        err.status = 404;
        throw err;
      }
      if (existing.user_id !== user.id && user.role !== 'admin' && user.role !== 'librarian') {
        const err = new Error('You can only cancel your own reservations.') as Error & { status?: number };
        err.status = 403;
        throw err;
      }
      if (!['waiting', 'ready_for_pickup'].includes(existing.status)) {
        const err = new Error('Only active or ready reservations can be cancelled.') as Error & { status?: number };
        err.status = 409;
        throw err;
      }

      const now = new Date().toISOString();
      db.prepare(`UPDATE book_reservations SET status = 'cancelled' WHERE id = ?`).run(id);

      if (existing.status === 'ready_for_pickup') {
        promoteNextWaiterOrRestoreCopy(existing.book_id, now);
      } else {
        resequenceWaitingQueue(existing.book_id);
      }
    });

    res.json({ success: true });
  } catch (error: unknown) {
    const err = error as Error & { status?: number };
    res.status(err.status ?? 500).json({ error: err.message || 'Failed to cancel reservation.' });
  }
});

app.post('/api/reservations/:id/fulfill', requireAuth, requireRole('admin', 'librarian'), (req: AuthRequest, res) => {
  const staff = req.user!;
  const id = String(req.params.id);
  const dueDays = Math.min(90, Math.max(1, Number(req.body?.dueDays ?? 14)));
  const dueIso = new Date(Date.now() + dueDays * 24 * 60 * 60 * 1000).toISOString();

  try {
    const result = runInTransaction(() => {
      expireStaleReservations();
      const resRow = db
        .prepare(`SELECT id, book_id, user_id, status FROM book_reservations WHERE id = ?`)
        .get(id) as { id: string; book_id: string; user_id: string; status: string } | undefined;

      if (!resRow) {
        const err = new Error('Reservation not found.') as Error & { status?: number };
        err.status = 404;
        throw err;
      }
      if (!['ready_for_pickup', 'waiting'].includes(resRow.status)) {
        const err = new Error('This reservation is no longer active.') as Error & { status?: number };
        err.status = 409;
        throw err;
      }

      const activeLoan = db
        .prepare(`SELECT id FROM borrow_records WHERE book_id = ? AND user_id = ? AND status != 'returned'`)
        .get(resRow.book_id, resRow.user_id);
      if (activeLoan) {
        const err = new Error('Member already holds an active loan for this book.') as Error & { status?: number };
        err.status = 409;
        throw err;
      }

      const now = new Date().toISOString();
      if (resRow.status === 'waiting') {
        const decrement = db
          .prepare(
            `UPDATE books SET available_copies = available_copies - 1, updated_at = ?
             WHERE id = ? AND available_copies > 0`
          )
          .run(now, resRow.book_id);
        if (decrement.changes !== 1) {
          const err = new Error('No copies currently available on shelf to fulfill this waitlisted entry.') as Error & {
            status?: number;
          };
          err.status = 409;
          throw err;
        }
      }

      db.prepare(`UPDATE book_reservations SET status = 'fulfilled', fulfilled_at = ? WHERE id = ?`).run(now, id);
      resequenceWaitingQueue(resRow.book_id);

      const recordId = crypto.randomUUID();
      db.prepare(
        `INSERT INTO borrow_records (id, book_id, user_id, request_id, issued_by, issued_at, due_date, status, is_sample)
         VALUES (?, ?, ?, NULL, ?, ?, ?, 'issued', 0)`
      ).run(recordId, resRow.book_id, resRow.user_id, staff.id, now, dueIso);

      const book = db.prepare(`SELECT title FROM books WHERE id = ?`).get(resRow.book_id) as { title: string };
      const member = db.prepare(`SELECT full_name FROM profiles WHERE id = ?`).get(resRow.user_id) as {
        full_name: string;
      };

      logActivity({
        actorId: staff.id,
        actorName: staff.fullName,
        action: 'fulfill_reservation',
        entityType: 'borrow_record',
        entityId: recordId,
        summary: `Fulfilled reservation & issued "${book.title}" to ${member.full_name}`,
      });

      return { recordId };
    });

    res.json({ success: true, recordId: result.recordId });
  } catch (error: unknown) {
    const err = error as Error & { status?: number };
    res.status(err.status ?? 500).json({ error: err.message || 'Failed to fulfill reservation.' });
  }
});

// ============================================================================
// Reading Achievements & Badges Routes
// ============================================================================

app.get('/api/achievements', requireAuth, (req: AuthRequest, res) => {
  const user = req.user!;
  const newlyUnlocked = evaluateAndUnlockAchievements(user.id);
  const metrics = getUserReadingMetrics(user.id);

  const rows = db
    .prepare(
      `SELECT a.*, ua.unlocked_at
       FROM achievements a
       LEFT JOIN user_achievements ua ON ua.achievement_id = a.id AND ua.user_id = ?
       ORDER BY a.target_value ASC, a.title ASC`
    )
    .all(user.id) as Record<string, unknown>[];

  const currentForCode = (code: string): number => {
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

  res.json({
    achievements: rows.map((r) => {
      const code = String(r.code);
      const targetValue = Number(r.target_value);
      return {
        id: String(r.id),
        code,
        title: String(r.title),
        description: String(r.description),
        iconName: String(r.icon_name),
        metricLabel: String(r.metric_label),
        targetValue,
        currentValue: currentForCode(code),
        unlocked: Boolean(r.unlocked_at),
        unlockedAt: r.unlocked_at ? String(r.unlocked_at) : null,
      };
    }),
    metrics,
    newlyUnlocked,
  });
});

// ============================================================================
// Members Management Routes
// ============================================================================

app.get('/api/members', requireAuth, requireRole('admin', 'librarian'), (req, res) => {
  const q = String(req.query.q ?? '').trim().toLowerCase();
  const roleFilter = String(req.query.role ?? 'all').trim();

  const conditions: string[] = [];
  const params: string[] = [];

  if (q) {
    conditions.push(
      `(LOWER(p.full_name) LIKE ? OR LOWER(p.email) LIKE ? OR LOWER(COALESCE(p.student_id, '')) LIKE ? OR LOWER(p.department) LIKE ?)`
    );
    const pattern = `%${q}%`;
    params.push(pattern, pattern, pattern, pattern);
  }
  if (roleFilter !== 'all') {
    conditions.push(`p.role = ?`);
    params.push(roleFilter);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT p.id, p.email, p.full_name, p.role, p.student_id, p.department, p.college_name, p.is_sample, p.created_at,
              COUNT(CASE WHEN br.status != 'returned' THEN 1 END) as active_borrows,
              COUNT(br.id) as total_borrows
       FROM profiles p
       LEFT JOIN borrow_records br ON br.user_id = p.id
       ${whereClause}
       GROUP BY p.id
       ORDER BY p.is_sample ASC, p.created_at DESC`
    )
    .all(...params) as Record<string, unknown>[];

  res.json({
    members: rows.map((r) => ({
      id: String(r.id),
      email: String(r.email),
      fullName: String(r.full_name),
      role: r.role as UserRole,
      studentId: r.student_id ? String(r.student_id) : null,
      department: String(r.department),
      collegeName: String(r.college_name),
      isSample: Boolean(r.is_sample),
      createdAt: String(r.created_at),
      activeBorrows: Number(r.active_borrows ?? 0),
      totalBorrows: Number(r.total_borrows ?? 0),
    })),
  });
});

app.post('/api/members', requireAuth, requireRole('admin'), (req: AuthRequest, res) => {
  const { fullName, email, password, role, studentId, department, collegeName } = req.body ?? {};
  const cleanName = String(fullName ?? '').trim();
  const cleanEmail = String(email ?? '').trim().toLowerCase();
  const rawPassword = String(password ?? '');
  const cleanRole = (['admin', 'librarian', 'student'].includes(String(role)) ? String(role) : 'librarian') as UserRole;
  const cleanStudentId = studentId ? String(studentId).trim().toUpperCase() : null;
  const cleanDept = String(department ?? 'Library Services').trim() || 'Library Services';
  const cleanCollege = String(collegeName ?? 'BookBridge University').trim() || 'BookBridge University';

  if (cleanName.length < 2 || !isValidEmail(cleanEmail) || rawPassword.length < 8) {
    return res.status(400).json({ error: 'Valid name, email, and password (min 8 chars) are required.' });
  }

  const dupEmail = db.prepare(`SELECT id FROM profiles WHERE email = ?`).get(cleanEmail);
  if (dupEmail) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }
  if (cleanStudentId) {
    const dupStu = db.prepare(`SELECT id FROM profiles WHERE student_id = ?`).get(cleanStudentId);
    if (dupStu) {
      return res.status(409).json({ error: 'This Student/Staff ID is already in use.' });
    }
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO profiles (id, email, password_hash, full_name, role, student_id, department, college_name, can_login, is_sample, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)`
  ).run(id, cleanEmail, hashPassword(rawPassword), cleanName, cleanRole, cleanStudentId, cleanDept, cleanCollege, now, now);

  logActivity({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    action: 'create_member',
    entityType: 'profile',
    entityId: id,
    summary: `Created ${cleanRole} account for ${cleanName}`,
  });

  res.status(201).json({
    member: {
      id,
      email: cleanEmail,
      fullName: cleanName,
      role: cleanRole,
      studentId: cleanStudentId,
      department: cleanDept,
      collegeName: cleanCollege,
      isSample: false,
      createdAt: now,
    },
  });
});

app.patch('/api/members/:id/role', requireAuth, requireRole('admin'), (req: AuthRequest, res) => {
  const id = String(req.params.id);
  const nextRole = String(req.body?.role ?? '') as UserRole;
  if (!['admin', 'librarian', 'student'].includes(nextRole)) {
    return res.status(400).json({ error: 'Invalid role selected.' });
  }
  if (id === req.user!.id && nextRole !== 'admin') {
    return res.status(400).json({ error: 'You cannot downgrade your own administrator role.' });
  }

  const target = db.prepare(`SELECT full_name, is_sample FROM profiles WHERE id = ?`).get(id) as
    | { full_name: string; is_sample: number }
    | undefined;
  if (!target) {
    return res.status(404).json({ error: 'Member not found.' });
  }
  if (target.is_sample) {
    return res.status(400).json({ error: 'Sample placeholder records cannot be promoted to staff login roles.' });
  }

  db.prepare(`UPDATE profiles SET role = ?, updated_at = ? WHERE id = ?`).run(
    nextRole,
    new Date().toISOString(),
    id
  );

  logActivity({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    action: 'update_role',
    entityType: 'profile',
    entityId: id,
    summary: `Changed role for ${target.full_name} to ${nextRole}`,
  });

  res.json({ success: true });
});

// ============================================================================
// Dashboard & Analytics Reports Routes
// ============================================================================

function computeMonthlyTrends() {
  const months: { month: string; label: string; issued: number; returned: number }[] = [];
  const now = new Date();
  const fmt = new Intl.DateTimeFormat('en-US', { month: 'short' });

  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    months.push({ month: key, label: fmt.format(d), issued: 0, returned: 0 });
  }

  const rows = db.prepare(`SELECT issued_at, returned_at FROM borrow_records`).all() as {
    issued_at: string;
    returned_at: string | null;
  }[];

  for (const r of rows) {
    const issuedKey = r.issued_at.slice(0, 7);
    const m1 = months.find((m) => m.month === issuedKey);
    if (m1) m1.issued += 1;

    if (r.returned_at) {
      const retKey = r.returned_at.slice(0, 7);
      const m2 = months.find((m) => m.month === retKey);
      if (m2) m2.returned += 1;
    }
  }
  return months;
}

app.get('/api/dashboard/stats', requireAuth, requireRole('admin', 'librarian'), (_req, res) => {
  const bookTotals = db
    .prepare(
      `SELECT COUNT(*) as total_books,
              COALESCE(SUM(total_copies), 0) as total_copies,
              COALESCE(SUM(available_copies), 0) as available_copies
       FROM books`
    )
    .get() as { total_books: number; total_copies: number; available_copies: number };

  const memberCount = db
    .prepare(`SELECT COUNT(*) as count FROM profiles WHERE role = 'student'`)
    .get() as { count: number };

  const nowIso = new Date().toISOString();
  const circulationCounts = db
    .prepare(
      `SELECT COUNT(CASE WHEN status != 'returned' THEN 1 END) as currently_issued,
              COUNT(CASE WHEN status != 'returned' AND due_date < ? THEN 1 END) as overdue_count
       FROM borrow_records`
    )
    .get(nowIso) as { currently_issued: number; overdue_count: number };

  const pendingReq = db
    .prepare(`SELECT COUNT(*) as count FROM borrow_requests WHERE status = 'pending'`)
    .get() as { count: number };

  const categoryRows = db
    .prepare(
      `SELECT c.name,
              COUNT(b.id) as book_count,
              COALESCE(SUM(b.total_copies), 0) as total_copies,
              COALESCE(SUM(b.available_copies), 0) as available_copies
       FROM categories c
       LEFT JOIN books b ON b.category_id = c.id
       GROUP BY c.id
       ORDER BY total_copies DESC`
    )
    .all() as Record<string, unknown>[];

  const activityRows = db
    .prepare(`SELECT * FROM activity_logs ORDER BY created_at DESC LIMIT 12`)
    .all() as Record<string, unknown>[];

  res.json({
    totalBooks: Number(bookTotals.total_books),
    totalCopies: Number(bookTotals.total_copies),
    availableCopies: Number(bookTotals.available_copies),
    registeredMembers: Number(memberCount.count),
    currentlyIssued: Number(circulationCounts.currently_issued),
    overdueCount: Number(circulationCounts.overdue_count),
    pendingRequests: Number(pendingReq.count),
    monthlyTrends: computeMonthlyTrends(),
    categoryBreakdown: categoryRows.map((r) => ({
      name: String(r.name),
      bookCount: Number(r.book_count),
      totalCopies: Number(r.total_copies),
      availableCopies: Number(r.available_copies),
    })),
    recentActivities: activityRows.map((r) => ({
      id: String(r.id),
      actorName: String(r.actor_name),
      action: String(r.action),
      entityType: String(r.entity_type),
      summary: String(r.summary),
      isSample: Boolean(r.is_sample),
      createdAt: String(r.created_at),
    })),
  });
});

app.get('/api/reports', requireAuth, requireRole('admin', 'librarian'), (_req, res) => {
  const popularRows = db
    .prepare(
      `SELECT b.id, b.title, b.author, b.isbn, COALESCE(c.name, 'Uncategorized') as category_name,
              b.available_copies, b.total_copies, COUNT(rec.id) as borrow_count
       FROM books b
       LEFT JOIN categories c ON b.category_id = c.id
       LEFT JOIN borrow_records rec ON rec.book_id = b.id
       GROUP BY b.id
       ORDER BY borrow_count DESC, b.title ASC
       LIMIT 10`
    )
    .all() as Record<string, unknown>[];

  const nowIso = new Date().toISOString();
  const overdueRows = db
    .prepare(
      `SELECT rec.*,
              b.title as book_title, b.author as book_author, b.isbn as book_isbn, b.cover_url as book_cover_url,
              p.full_name as user_name, p.email as user_email, p.student_id as user_student_id, p.department as user_department,
              staff.full_name as issued_by_name
       FROM borrow_records rec
       JOIN books b ON rec.book_id = b.id
       JOIN profiles p ON rec.user_id = p.id
       LEFT JOIN profiles staff ON rec.issued_by = staff.id
       WHERE rec.status != 'returned' AND rec.due_date < ?
       ORDER BY rec.due_date ASC`
    )
    .all(nowIso) as Record<string, unknown>[];

  const categoryRows = db
    .prepare(
      `SELECT c.name,
              COUNT(b.id) as book_count,
              COALESCE(SUM(b.total_copies), 0) as total_copies,
              COALESCE(SUM(b.available_copies), 0) as available_copies
       FROM categories c
       LEFT JOIN books b ON b.category_id = c.id
       GROUP BY c.id
       ORDER BY book_count DESC`
    )
    .all() as Record<string, unknown>[];

  const bookSplit = db
    .prepare(
      `SELECT COUNT(CASE WHEN is_sample = 1 THEN 1 END) as sample_books,
              COUNT(CASE WHEN is_sample = 0 THEN 1 END) as staff_added_books,
              COALESCE(SUM(total_copies), 0) as total_copies
       FROM books`
    )
    .get() as { sample_books: number; staff_added_books: number; total_copies: number };

  const activeLoans = db
    .prepare(`SELECT COUNT(*) as count FROM borrow_records WHERE status != 'returned'`)
    .get() as { count: number };

  const returnMetrics = db
    .prepare(
      `SELECT COUNT(*) as total_returned,
              COUNT(CASE WHEN returned_at IS NOT NULL AND returned_at <= due_date THEN 1 END) as on_time_returned,
              AVG(CASE WHEN returned_at IS NOT NULL THEN julianday(returned_at) - julianday(issued_at) END) as avg_loan_days
       FROM borrow_records
       WHERE status = 'returned'`
    )
    .get() as { total_returned: number; on_time_returned: number; avg_loan_days: number | null };

  const progressTotals = db
    .prepare(
      `SELECT COALESCE(SUM(current_page), 0) as total_pages_logged,
              COUNT(CASE WHEN status = 'completed' THEN 1 END) as completed_books_count
       FROM reading_progress`
    )
    .get() as { total_pages_logged: number; completed_books_count: number };

  const activeResCount = db
    .prepare(`SELECT COUNT(*) as count FROM book_reservations WHERE status IN ('waiting', 'ready_for_pickup')`)
    .get() as { count: number };

  const departmentRows = db
    .prepare(
      `SELECT p.department as department,
              COUNT(rec.id) as total_loans,
              COUNT(CASE WHEN rec.status != 'returned' THEN 1 END) as active_loans,
              COUNT(CASE WHEN rec.status != 'returned' AND rec.due_date < ? THEN 1 END) as overdue_loans
       FROM borrow_records rec
       JOIN profiles p ON p.id = rec.user_id
       GROUP BY p.department
       ORDER BY total_loans DESC`
    )
    .all(nowIso) as Record<string, unknown>[];

  const waitlistRows = db
    .prepare(
      `SELECT b.id as book_id, b.title, b.author, b.available_copies, b.total_copies,
              COUNT(CASE WHEN r.status = 'waiting' THEN 1 END) as waiting_count,
              COUNT(CASE WHEN r.status = 'ready_for_pickup' THEN 1 END) as ready_count
       FROM book_reservations r
       JOIN books b ON b.id = r.book_id
       WHERE r.status IN ('waiting', 'ready_for_pickup')
       GROUP BY b.id
       ORDER BY waiting_count DESC, ready_count DESC`
    )
    .all() as Record<string, unknown>[];

  const totalReturned = Number(returnMetrics.total_returned ?? 0);
  const onTimeReturnRate =
    totalReturned > 0 ? Math.round((Number(returnMetrics.on_time_returned ?? 0) / totalReturned) * 1000) / 10 : 100;
  const avgLoanDays = returnMetrics.avg_loan_days ? Math.round(Number(returnMetrics.avg_loan_days) * 10) / 10 : 0;
  const totalCopiesNum = Number(bookSplit.total_copies ?? 0);
  const utilizationRate =
    totalCopiesNum > 0 ? Math.round((Number(activeLoans.count ?? 0) / totalCopiesNum) * 1000) / 10 : 0;

  res.json({
    monthlyTrends: computeMonthlyTrends(),
    popularBooks: popularRows.map((r) => ({
      id: String(r.id),
      title: String(r.title),
      author: String(r.author),
      isbn: String(r.isbn),
      categoryName: String(r.category_name),
      borrowCount: Number(r.borrow_count),
      availableCopies: Number(r.available_copies),
      totalCopies: Number(r.total_copies),
    })),
    overdueRecords: overdueRows.map(mapBorrowRecordRow),
    inventoryByCategory: categoryRows.map((r) => ({
      name: String(r.name),
      bookCount: Number(r.book_count),
      totalCopies: Number(r.total_copies),
      availableCopies: Number(r.available_copies),
    })),
    totals: {
      sampleBooks: Number(bookSplit.sample_books),
      staffAddedBooks: Number(bookSplit.staff_added_books),
      totalCopies: totalCopiesNum,
      activeLoans: Number(activeLoans.count),
    },
    advanced: {
      onTimeReturnRate,
      avgLoanDays,
      utilizationRate,
      totalPagesLogged: Number(progressTotals.total_pages_logged ?? 0),
      completedBooksCount: Number(progressTotals.completed_books_count ?? 0),
      activeReservationsCount: Number(activeResCount.count ?? 0),
      departmentStats: departmentRows.map((r) => ({
        department: String(r.department),
        totalLoans: Number(r.total_loans),
        activeLoans: Number(r.active_loans),
        overdueLoans: Number(r.overdue_loans),
      })),
      waitlistDemand: waitlistRows.map((r) => ({
        bookId: String(r.book_id),
        title: String(r.title),
        author: String(r.author),
        availableCopies: Number(r.available_copies),
        totalCopies: Number(r.total_copies),
        waitingCount: Number(r.waiting_count),
        readyCount: Number(r.ready_count),
      })),
    },
  });
});

// ============================================================================
// Vite Dev Middleware / Production Static Serving (Port 3000)
// ============================================================================

async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BookBridge server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
