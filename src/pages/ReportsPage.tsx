import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { CategoryCapacityChart, MonthlyCirculationChart } from '../components/Charts.tsx';
import { DashboardLayout } from '../components/DashboardLayout.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { api } from '../lib/api.ts';
import type { ReportsData } from '../types/library.ts';

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function ReportsPage({
  currentPath,
  onNavigate,
}: {
  currentPath: string;
  onNavigate: (path: string) => void;
}) {
  const { showToast } = useToast();
  const [reports, setReports] = useState<ReportsData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    api
      .getReports()
      .then((data) => {
        if (mounted) setReports(data);
      })
      .catch((err: unknown) => {
        if (mounted) showToast((err as Error).message || 'Failed to load reports.', 'error');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [showToast]);

  const handleDownloadCsv = () => {
    if (!reports) return;
    const rows: string[] = [
      'Report Type,Title/Category,Detail,Metric 1,Metric 2',
      ...reports.popularBooks.map(
        (b) =>
          `Popular Book,"${b.title.replace(/"/g, '""')}","${b.author.replace(/"/g, '""')}",Borrows:${b.borrowCount},Avail:${b.availableCopies}/${b.totalCopies}`
      ),
      ...reports.overdueRecords.map(
        (o) =>
          `Overdue,"${o.bookTitle.replace(/"/g, '""')}","${o.userName.replace(/"/g, '""')}",DaysOverdue:${o.daysOverdue},Due:${o.dueDate.slice(0, 10)}`
      ),
      ...reports.inventoryByCategory.map(
        (c) =>
          `Inventory,"${c.name.replace(/"/g, '""')}",Titles:${c.bookCount},Available:${c.availableCopies},Total:${c.totalCopies}`
      ),
      ...reports.advanced.departmentStats.map(
        (d) =>
          `Department Engagement,"${d.department.replace(/"/g, '""')}",TotalLoans:${d.totalLoans},Active:${d.activeLoans},Overdue:${d.overdueLoans}`
      ),
      ...reports.advanced.waitlistDemand.map(
        (w) =>
          `Waitlist Demand,"${w.title.replace(/"/g, '""')}","${w.author.replace(/"/g, '""')}",Waiting:${w.waitingCount},Held:${w.readyCount}`
      ),
    ];

    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bookbridge-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported library report CSV.', 'success');
  };

  return (
    <DashboardLayout
      currentPath={currentPath}
      onNavigate={onNavigate}
      title="Analytics & Library Reports"
      subtitle="Monthly circulation metrics, top requested titles, overdue records, and inventory breakdown."
      actions={
        <button
          type="button"
          disabled={!reports}
          onClick={handleDownloadCsv}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-violet-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Download CSV
        </button>
      }
    >
      {loading || !reports ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          Compiling circulation and inventory reports...
        </div>
      ) : (
        <div className="space-y-6">
          {/* Inventory Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">Total Physical Copies</p>
              <p className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                {reports.totals.totalCopies}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">Active Loans</p>
              <p className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                {reports.totals.activeLoans}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">Staff-Added Titles</p>
              <p className="mt-1.5 text-2xl font-semibold text-violet-700 font-mono tabular-nums">
                {reports.totals.staffAddedBooks}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">Sample Catalog Titles</p>
              <p className="mt-1.5 text-2xl font-semibold text-slate-600 font-mono tabular-nums">
                {reports.totals.sampleBooks}
              </p>
            </div>
          </div>

          {/* Monthly Borrowing & Inventory Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
              <h2 className="text-base font-semibold text-slate-900">Monthly Borrowing Statistics</h2>
              <p className="text-xs text-slate-500 mb-4">6-month rolling volume of issued and returned copies</p>
              <MonthlyCirculationChart data={reports.monthlyTrends} />
            </section>

            <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
              <h2 className="text-base font-semibold text-slate-900">Inventory by Category</h2>
              <p className="text-xs text-slate-500 mb-4">Stock availability across academic disciplines</p>
              <CategoryCapacityChart data={reports.inventoryByCategory} />
            </section>
          </div>

          {/* Most Popular Books */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">Most Popular Books</h2>
              <p className="text-xs text-slate-500">Ranked by historical and active circulation count</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <tr>
                    <th className="py-3 px-6 font-medium">Title &amp; Author</th>
                    <th className="py-3 px-4 font-medium">Category</th>
                    <th className="py-3 px-4 font-medium">ISBN</th>
                    <th className="py-3 px-4 font-medium text-right">Total Borrows</th>
                    <th className="py-3 px-6 font-medium text-right">Availability</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {reports.popularBooks.map((b) => (
                    <tr key={b.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-6">
                        <button
                          type="button"
                          onClick={() => onNavigate(`/books/${b.id}`)}
                          className="font-semibold text-slate-900 hover:text-violet-800 text-left cursor-pointer"
                        >
                          {b.title}
                        </button>
                        <p className="text-xs text-slate-500">{b.author}</p>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">{b.categoryName}</td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-500">{b.isbn}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {b.borrowCount}
                      </td>
                      <td className="py-3 px-6 text-right font-mono tabular-nums text-xs text-slate-700">
                        {b.availableCopies} / {b.totalCopies}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Advanced Library Analytics KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">On-Time Return Rate</p>
              <p className="mt-1.5 text-2xl font-semibold text-emerald-700 font-mono tabular-nums">
                {reports.advanced.onTimeReturnRate}%
              </p>
              <p className="text-[11px] text-slate-400 mt-1">Returned on or before due date</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">Avg. Loan Duration</p>
              <p className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                {reports.advanced.avgLoanDays}d
              </p>
              <p className="text-[11px] text-slate-400 mt-1">Across completed returns</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">Collection Utilization</p>
              <p className="mt-1.5 text-2xl font-semibold text-violet-700 font-mono tabular-nums">
                {reports.advanced.utilizationRate}%
              </p>
              <p className="text-[11px] text-slate-400 mt-1">Physical copies currently in use</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">Reader Pages Logged</p>
              <p className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                {reports.advanced.totalPagesLogged.toLocaleString()}
              </p>
              <p className="text-[11px] text-slate-400 mt-1 font-mono tabular-nums">
                {reports.advanced.completedBooksCount} finished · {reports.advanced.activeReservationsCount} queued
              </p>
            </div>
          </div>

          {/* Departmental Borrowing & Waitlist Acquisition Insights */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200">
                <h2 className="text-base font-semibold text-slate-900">Departmental Borrowing Breakdown</h2>
                <p className="text-xs text-slate-500">Circulation volume and overdue exposure by academic department</p>
              </div>
              {reports.advanced.departmentStats.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">No departmental borrowing data yet.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                      <tr>
                        <th className="py-3 px-6 font-medium">Department</th>
                        <th className="py-3 px-4 font-medium text-right">Total Loans</th>
                        <th className="py-3 px-4 font-medium text-right">Active</th>
                        <th className="py-3 px-6 font-medium text-right">Overdue</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {reports.advanced.departmentStats.map((dept) => (
                        <tr key={dept.department} className="hover:bg-slate-50/70">
                          <td className="py-3 px-6 font-medium text-slate-900">{dept.department}</td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                            {dept.totalLoans}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                            {dept.activeLoans}
                          </td>
                          <td
                            className={`py-3 px-6 text-right font-mono tabular-nums font-semibold ${
                              dept.overdueLoans > 0 ? 'text-red-700' : 'text-slate-500'
                            }`}
                          >
                            {dept.overdueLoans}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200">
                <h2 className="text-base font-semibold text-slate-900">Waitlist Demand &amp; Acquisition Signals</h2>
                <p className="text-xs text-slate-500">Titles with active queues or reserved shelf holds</p>
              </div>
              {reports.advanced.waitlistDemand.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  No titles currently have active waiting lists or holds.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                      <tr>
                        <th className="py-3 px-6 font-medium">Title</th>
                        <th className="py-3 px-4 font-medium text-right">Waiting</th>
                        <th className="py-3 px-4 font-medium text-right">Held</th>
                        <th className="py-3 px-6 font-medium text-right">Stock</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {reports.advanced.waitlistDemand.map((w) => (
                        <tr key={w.bookId} className="hover:bg-slate-50/70">
                          <td className="py-3 px-6">
                            <button
                              type="button"
                              onClick={() => onNavigate(`/books/${w.bookId}`)}
                              className="font-medium text-slate-900 hover:text-violet-800 text-left cursor-pointer"
                            >
                              {w.title}
                            </button>
                            <p className="text-xs text-slate-500">{w.author}</p>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-amber-700">
                            {w.waitingCount}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-violet-700 font-semibold">
                            {w.readyCount}
                          </td>
                          <td className="py-3 px-6 text-right font-mono tabular-nums text-xs text-slate-600">
                            {w.availableCopies}/{w.totalCopies}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          {/* Overdue Records */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Overdue Records Report</h2>
                <p className="text-xs text-slate-500">Unreturned loans past their scheduled due date</p>
              </div>
              <span className="text-xs font-mono tabular-nums font-semibold text-red-700">
                {reports.overdueRecords.length} overdue
              </span>
            </div>
            {reports.overdueRecords.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">No overdue books at this time.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                    <tr>
                      <th className="py-3 px-6 font-medium">Book</th>
                      <th className="py-3 px-4 font-medium">Borrower</th>
                      <th className="py-3 px-4 font-medium">Department</th>
                      <th className="py-3 px-4 font-medium">Due Date</th>
                      <th className="py-3 px-6 font-medium text-right">Days Overdue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {reports.overdueRecords.map((rec) => (
                      <tr key={rec.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-6">
                          <p className="font-semibold text-slate-900">{rec.bookTitle}</p>
                          <p className="text-xs text-slate-500 font-mono">{rec.bookIsbn}</p>
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <p className="font-medium text-slate-900">{rec.userName}</p>
                          <p className="text-slate-500">{rec.userEmail}</p>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">{rec.userDepartment}</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-700">
                          {formatDate(rec.dueDate)}
                        </td>
                        <td className="py-3 px-6 text-right font-mono tabular-nums text-xs font-semibold text-red-700">
                          {rec.daysOverdue} days
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </DashboardLayout>
  );
}
