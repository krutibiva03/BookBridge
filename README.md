# BookBridge — Library Management System

BookBridge is a full-stack academic and institutional library management platform featuring role-based portals (**Admin**, **Librarian**, and **Student**), atomic circulation controls, catalog management with cover uploads, and circulation analytics.

---

## 1. Project File Structure

```text
├── server.ts                  # Unified Express API server + Vite dev/prod static host (Port 3000)
├── server/
│   ├── db.ts                  # Relational SQLite schema, atomic transactions, password hashing, seed data
│   └── auth.ts                # Signed session tokens, HttpOnly cookies, CSRF & RBAC middleware
├── supabase/
│   └── schema.sql             # Production Supabase PostgreSQL schema, RLS policies & PL/pgSQL functions
├── src/
│   ├── App.tsx                # Client-side router and role-based portal redirection
│   ├── index.css              # Tailwind CSS v4 theme configuration and editorial typography
│   ├── types/library.ts       # Shared TypeScript interfaces
│   ├── lib/api.ts             # Typed API client with in-memory Bearer auth + cookie credentials
│   ├── context/
│   │   ├── AuthContext.tsx    # Persistent session hydration, login/signup/bootstrap/logout
│   │   └── ToastContext.tsx   # Accessible global notifications
│   ├── components/
│   │   ├── BookCover.tsx      # Cover image renderer with resilient hardcover jacket fallback
│   │   ├── Charts.tsx         # Interactive SVG monthly circulation & category analytics
│   │   └── DashboardLayout.tsx# Responsive sidebar shell + breadcrumb header
│   └── pages/
│       ├── LandingPage.tsx    # Public library showcase, featured books, categories, how it works
│       ├── AuthPages.tsx      # Login (with first-run Admin setup) and Student Signup
│       ├── AdminDashboard.tsx # Staff overview KPIs, charts, overdue summary, activity logs
│       ├── StudentDashboard.tsx# Welcome hub, borrowed books, due dates, pending requests
│       ├── BooksPage.tsx      # Book catalog & staff inventory CRUD + cover upload + categories
│       ├── BookDetailPage.tsx # Full metadata, availability & borrow request workflow
│       ├── MembersPage.tsx    # Member directory, borrowing history inspector & role management
│       ├── CirculationPage.tsx# Issue & return desk, request approvals & overdue detection
│       ├── ReportsPage.tsx    # Monthly trends, popular books, overdue & inventory CSV export
│       └── ProfilePage.tsx    # Personal profile and password settings
├── .env.example               # Environment variables template
├── package.json               # Scripts and dependencies
└── vite.config.ts             # Vite build configuration
```

---

## 2. Running Locally

1. Install dependencies:
   ```bash
   npm install
   ```
2. Start the full-stack server (Express API + Vite frontend on port `3000`):
   ```bash
   npm run dev
   ```
3. **First-Run Admin Setup**:
   - Open the app and click **Sign In**.
   - Select **Initialize Admin** to create the first administrator account with your chosen email and password (or configure `ADMIN_PASSCODE` in your environment).
   - Once logged in as Admin, you can promote or create **Librarian** accounts from **Members**, add/edit/delete books, manage categories, and test **Student** registration from `/signup`.

---

## 3. Connecting to Supabase (Optional External PostgreSQL Setup)

If you want to connect BookBridge to a hosted **Supabase** project:

1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** in your Supabase Dashboard and paste the entire contents of `supabase/schema.sql`, then click **Run**.
   - This creates `profiles`, `categories`, `books`, `borrow_requests`, `borrow_records`, and `activity_logs` with foreign keys, indexes, Row Level Security (RLS) policies, and atomic `approve_and_issue_book` / `return_book_record` functions.
3. Copy your **Project URL** and **anon public key** from **Project Settings -> API** into `.env`:
   ```env
   NEXT_PUBLIC_SUPABASE_URL="https://your-project-id.supabase.co"
   NEXT_PUBLIC_SUPABASE_ANON_KEY="your-supabase-anon-key"
   ```
4. Never place your `service_role` key in frontend code.

---

## 4. Deploying to GitHub & Vercel

1. **Push to GitHub**:
   ```bash
   git init
   git add .
   git commit -m "Initial BookBridge Library Management System"
   git branch -M main
   git remote add origin https://github.com/<your-username>/bookbridge.git
   git push -u origin main
   ```
2. **Deploy to Vercel**:
   - Go to [vercel.com/new](https://vercel.com/new) and import your GitHub repository.
   - Add your environment variables (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SESSION_SECRET`) in **Settings -> Environment Variables**.
   - Click **Deploy**.
