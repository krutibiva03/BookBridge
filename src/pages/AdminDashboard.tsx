import { useEffect, useState } from 'react';
import { ArrowRight, AlertTriangle, BookOpen, Clock, Users } from 'lucide-react';
import { CategoryCapacityChart, MonthlyCirculationChart } from '../components/Charts.tsx';
import { DashboardLayout } from '../components/DashboardLayout.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { api } from '../lib/api.ts';
import type { DashboardStats } from '../types/library.ts';

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AdminDashboard({
  currentPath,
  onNavigate,
}: {
  currentPath: string;
  onNavigate: (path: string) => void;
}) {
  const { user } = useAuth();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let mounted = true;
    api
      .getDashboardStats()
      .then((data) => {
        if (mounted) setStats(data);
      })
      .catch((err: unknown) => {
        if (mounted) setError((err as Error).message || 'Failed to load dashboard metrics.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const isLibrarian = user?.role === 'librarian';

  return (
    <DashboardLayout
      currentPath={currentPath}
      onNavigate={onNavigate}
      title={isLibrarian ? 'Librarian Desk Overview' : 'Administrator Overview'}
      subtitle="Live catalog inventory, active circulation ledger, overdue alerts, and recent library activity."
      actions={
        <button
          type="button"
          onClick={() => onNavigate('/dashboard/circulation')}
          className="px-3.5 py-2 text-xs font-semibold text-white bg-violet-700 hover:bg-violet-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Issue / Return Desk
        </button>
      }
    >
      {error && (
        <div role="alert" className="mb-6 p-4 rounded-xl border border-red-200 bg-red-50 text-sm text-red-800">
          {error}
        </div>
      )}

      {loading || !stats ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 mb-6">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="bg-white border border-slate-200 rounded-xl p-5 animate-pulse">
              <div className="h-3 bg-slate-200 rounded w-1/2 mb-3" />
              <div className="h-7 bg-slate-200 rounded w-1/3" />
            </div>
          ))}
        </div>
      ) : (
        <>
          {/* 5 Core KPI Metrics */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-6">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Total Books</span>
                <BookOpen className="w-4 h-4 text-slate-400" />
              </div>
              <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">{stats.totalBooks}</p>
              <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">{stats.totalCopies} total copies</p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Available Copies</span>
                <BookOpen className="w-4 h-4 text-emerald-600" />
              </div>
              <p className="mt-2 text-2xl font-semibold text-emerald-700 font-mono tabular-nums">
                {stats.availableCopies}
              </p>
              <p className="mt-1 text-xs text-slate-500">Ready on shelf</p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Registered Members</span>
                <Users className="w-4 h-4 text-slate-400" />
              </div>
              <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                {stats.registeredMembers}
              </p>
              <p className="mt-1 text-xs text-slate-500">Student accounts</p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Currently Issued</span>
                <Clock className="w-4 h-4 text-violet-700" />
              </div>
              <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                {stats.currentlyIssued}
              </p>
              <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
                {stats.pendingRequests} pending requests
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 col-span-2 lg:col-span-1">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Overdue Books</span>
                <AlertTriangle className="w-4 h-4 text-red-600" />
              </div>
              <p className="mt-2 text-2xl font-semibold text-red-700 font-mono tabular-nums">{stats.overdueCount}</p>
              <button
                type="button"
                onClick={() => onNavigate('/dashboard/circulation')}
                className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:underline cursor-pointer"
              >
                Review overdue
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Pending Requests Banner */}
          {stats.pendingRequests > 0 && (
            <div className="mb-6 bg-white border border-violet-200 rounded-xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  {stats.pendingRequests} pending borrow {stats.pendingRequests === 1 ? 'request' : 'requests'} awaiting
                  review
                </p>
                <p className="text-xs text-slate-600 mt-0.5">
                  Approve requests at the circulation desk to assign due dates and issue copies atomically.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/dashboard/circulation')}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-violet-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Review Requests
              </button>
            </div>
          )}

          {/* Analytics Row */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-6">
            <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Monthly Circulation Trends</h2>
                  <p className="text-xs text-slate-500">Books issued vs returned over the past 6 months</p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('/dashboard/reports')}
                  className="text-xs font-medium text-violet-700 hover:text-violet-900 cursor-pointer"
                >
                  Full Reports
                </button>
              </div>
              <MonthlyCirculationChart data={stats.monthlyTrends} />
            </section>

            <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
              <div className="flex items-center justify-between mb-5">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Inventory by Subject</h2>
                  <p className="text-xs text-slate-500">Available vs total copies per category</p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('/dashboard/books')}
                  className="text-xs font-medium text-violet-700 hover:text-violet-900 cursor-pointer"
                >
                  Manage Catalog
                </button>
              </div>
              <CategoryCapacityChart data={stats.categoryBreakdown} />
            </section>
          </div>

          {/* Recent Activity Feed */}
          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Recent Library Activity</h2>
                <p className="text-xs text-slate-500">Chronological audit trail of catalog and circulation events</p>
              </div>
            </div>

            {stats.recentActivities.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">No recent activity recorded yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {stats.recentActivities.map((act) => (
                  <div key={act.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm text-slate-900">{act.summary}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {act.actorName}
                        <span className="mx-1.5" aria-hidden="true">
                          ·
                        </span>
                        <span>{act.isSample ? 'Sample Activity' : 'Live Event'}</span>
                      </p>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-slate-400 shrink-0">
                      {formatDateTime(act.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </DashboardLayout>
  );
}
