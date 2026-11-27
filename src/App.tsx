import { useCallback, useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { ToastProvider } from './context/ToastContext.tsx';
import { AdminDashboard } from './pages/AdminDashboard.tsx';
import { LoginPage, SignupPage } from './pages/AuthPages.tsx';
import { BookDetailPage } from './pages/BookDetailPage.tsx';
import { BooksPage } from './pages/BooksPage.tsx';
import { CirculationPage } from './pages/CirculationPage.tsx';
import { LandingPage } from './pages/LandingPage.tsx';
import { MembersPage } from './pages/MembersPage.tsx';
import { ProfilePage } from './pages/ProfilePage.tsx';
import { ReportsPage } from './pages/ReportsPage.tsx';
import { StudentDashboard } from './pages/StudentDashboard.tsx';
import type { UserRole } from './types/library.ts';

function defaultHomeForRole(role: UserRole): string {
  if (role === 'admin') return '/dashboard/admin';
  if (role === 'librarian') return '/dashboard/librarian';
  return '/dashboard/student';
}

function AppRouter() {
  const { user, loading } = useAuth();
  const [path, setPath] = useState<string>(() => window.location.pathname || '/');

  useEffect(() => {
    const handlePopState = () => {
      setPath(window.location.pathname || '/');
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = useCallback((nextPath: string) => {
    if (nextPath !== window.location.pathname) {
      window.history.pushState({}, '', nextPath);
    }
    setPath(nextPath);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-center">
          <p className="font-editorial text-2xl font-semibold text-slate-900">BookBridge</p>
          <p className="mt-1 text-xs text-slate-500">Loading library workspace...</p>
        </div>
      </div>
    );
  }

  // Book Details route (public or authenticated)
  if (path.startsWith('/books/')) {
    const bookId = decodeURIComponent(path.slice('/books/'.length));
    return <BookDetailPage bookId={bookId} onNavigate={navigate} />;
  }

  // Auth routes
  if (path === '/login') {
    if (user) {
      const home = defaultHomeForRole(user.role);
      return <RoleRedirect target={home} onNavigate={navigate} />;
    }
    return <LoginPage onNavigate={navigate} />;
  }

  if (path === '/signup') {
    if (user) {
      const home = defaultHomeForRole(user.role);
      return <RoleRedirect target={home} onNavigate={navigate} />;
    }
    return <SignupPage onNavigate={navigate} />;
  }

  // Protected Dashboard routes
  if (path.startsWith('/dashboard')) {
    if (!user) {
      return <LoginPage onNavigate={navigate} />;
    }

    const isStaff = user.role === 'admin' || user.role === 'librarian';

    if (path === '/dashboard' || path === '/dashboard/') {
      return <RoleRedirect target={defaultHomeForRole(user.role)} onNavigate={navigate} />;
    }
    if (path === '/dashboard/admin') {
      if (user.role !== 'admin') return <RoleRedirect target={defaultHomeForRole(user.role)} onNavigate={navigate} />;
      return <AdminDashboard currentPath={path} onNavigate={navigate} />;
    }
    if (path === '/dashboard/librarian') {
      if (!isStaff) return <RoleRedirect target={defaultHomeForRole(user.role)} onNavigate={navigate} />;
      return <AdminDashboard currentPath={path} onNavigate={navigate} />;
    }
    if (path === '/dashboard/student') {
      if (user.role !== 'student') return <RoleRedirect target={defaultHomeForRole(user.role)} onNavigate={navigate} />;
      return <StudentDashboard currentPath={path} onNavigate={navigate} />;
    }
    if (path === '/dashboard/my-borrows') {
      if (user.role !== 'student') return <RoleRedirect target={defaultHomeForRole(user.role)} onNavigate={navigate} />;
      return <StudentDashboard currentPath={path} onNavigate={navigate} historyMode />;
    }
    if (path === '/dashboard/books') {
      return <BooksPage currentPath={path} onNavigate={navigate} />;
    }
    if (path === '/dashboard/circulation') {
      if (!isStaff) return <RoleRedirect target={defaultHomeForRole(user.role)} onNavigate={navigate} />;
      return <CirculationPage currentPath={path} onNavigate={navigate} />;
    }
    if (path === '/dashboard/members') {
      if (!isStaff) return <RoleRedirect target={defaultHomeForRole(user.role)} onNavigate={navigate} />;
      return <MembersPage currentPath={path} onNavigate={navigate} />;
    }
    if (path === '/dashboard/reports') {
      if (!isStaff) return <RoleRedirect target={defaultHomeForRole(user.role)} onNavigate={navigate} />;
      return <ReportsPage currentPath={path} onNavigate={navigate} />;
    }
    if (path === '/dashboard/profile') {
      return <ProfilePage currentPath={path} onNavigate={navigate} />;
    }

    return <RoleRedirect target={defaultHomeForRole(user.role)} onNavigate={navigate} />;
  }

  return <LandingPage onNavigate={navigate} />;
}

function RoleRedirect({ target, onNavigate }: { target: string; onNavigate: (p: string) => void }) {
  useEffect(() => {
    onNavigate(target);
  }, [target, onNavigate]);
  return null;
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <AppRouter />
      </AuthProvider>
    </ToastProvider>
  );
}
