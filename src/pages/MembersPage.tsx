import React, { useCallback, useEffect, useState } from 'react';
import { History, Search, UserPlus, X } from 'lucide-react';
import { DashboardLayout } from '../components/DashboardLayout.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { api, type MemberWithCounts } from '../lib/api.ts';
import type { BorrowRecord, UserRole } from '../types/library.ts';

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function MembersPage({
  currentPath,
  onNavigate,
}: {
  currentPath: string;
  onNavigate: (path: string) => void;
}) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const isAdmin = user?.role === 'admin';

  const [members, setMembers] = useState<MemberWithCounts[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');

  // History modal
  const [selectedMember, setSelectedMember] = useState<MemberWithCounts | null>(null);
  const [memberHistory, setMemberHistory] = useState<BorrowRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Add Member / Staff modal (Admin only)
  const [addOpen, setAddOpen] = useState(false);
  const [newFullName, setNewFullName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('librarian');
  const [newStudentId, setNewStudentId] = useState('');
  const [newDept, setNewDept] = useState('Library Services');
  const [newCollege, setNewCollege] = useState('BookBridge University');
  const [creating, setCreating] = useState(false);

  const loadMembers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getMembers({ q: search, role: roleFilter });
      setMembers(res.members);
    } catch (err: unknown) {
      showToast((err as Error).message || 'Failed to load members.', 'error');
    } finally {
      setLoading(false);
    }
  }, [search, roleFilter, showToast]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadMembers();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loadMembers]);

  const openMemberHistory = async (member: MemberWithCounts) => {
    setSelectedMember(member);
    setLoadingHistory(true);
    try {
      const res = await api.getRecords(member.id);
      setMemberHistory(res.records);
    } catch (err: unknown) {
      showToast((err as Error).message || 'Could not load borrowing history.', 'error');
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleRoleChange = async (member: MemberWithCounts, nextRole: UserRole) => {
    try {
      await api.updateMemberRole(member.id, nextRole);
      showToast(`Updated ${member.fullName}'s role to ${nextRole}.`, 'success');
      await loadMembers();
    } catch (err: unknown) {
      showToast((err as Error).message || 'Unable to change role.', 'error');
    }
  };

  const handleCreateMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      showToast('Password must be at least 8 characters.', 'error');
      return;
    }
    setCreating(true);
    try {
      await api.createMember({
        fullName: newFullName,
        email: newEmail,
        password: newPassword,
        role: newRole,
        studentId: newStudentId || undefined,
        department: newDept,
        collegeName: newCollege,
      });
      showToast(`Created ${newRole} account for ${newFullName}.`, 'success');
      setAddOpen(false);
      setNewFullName('');
      setNewEmail('');
      setNewPassword('');
      setNewStudentId('');
      await loadMembers();
    } catch (err: unknown) {
      showToast((err as Error).message || 'Failed to create member.', 'error');
    } finally {
      setCreating(false);
    }
  };

  return (
    <DashboardLayout
      currentPath={currentPath}
      onNavigate={onNavigate}
      title="Member & Staff Directory"
      subtitle="Search students and staff by name, Student ID, email, or department, and inspect borrowing history."
      actions={
        isAdmin ? (
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-violet-700 hover:bg-violet-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Add Staff / Member
          </button>
        ) : undefined
      }
    >
      {/* Search & Filter */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 mb-6 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, Student ID, email, or department..."
            className="w-full pl-10 pr-4 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-violet-600/20 focus:border-violet-600"
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          aria-label="Filter by role"
          className="px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
        >
          <option value="all">All Roles</option>
          <option value="student">Students</option>
          <option value="librarian">Librarians</option>
          <option value="admin">Administrators</option>
        </select>
      </div>

      {/* Members Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading directory...</div>
        ) : members.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">No members match your search criteria.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="py-3 px-6 font-medium">Member</th>
                  <th className="py-3 px-4 font-medium">Student / Staff ID</th>
                  <th className="py-3 px-4 font-medium">Department &amp; College</th>
                  <th className="py-3 px-4 font-medium">Role</th>
                  <th className="py-3 px-4 font-medium text-right">Active / Total</th>
                  <th className="py-3 px-6 font-medium text-right">History</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {members.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-6">
                      <p className="font-semibold text-slate-900">{m.fullName}</p>
                      <p className="text-xs text-slate-500">
                        {m.email} · {m.isSample ? 'Sample Data' : 'Verified Member'}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-700">{m.studentId ?? 'Staff'}</td>
                    <td className="py-3.5 px-4 text-xs text-slate-600">
                      <p className="font-medium text-slate-800">{m.department}</p>
                      <p className="text-slate-500">{m.collegeName}</p>
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      {isAdmin && !m.isSample && m.id !== user?.id ? (
                        <select
                          value={m.role}
                          onChange={(e) => handleRoleChange(m, e.target.value as UserRole)}
                          aria-label={`Role for ${m.fullName}`}
                          className="px-2.5 py-1 text-xs font-medium border border-slate-300 rounded-md bg-white capitalize"
                        >
                          <option value="student">Student</option>
                          <option value="librarian">Librarian</option>
                          <option value="admin">Admin</option>
                        </select>
                      ) : (
                        <span className="capitalize font-medium text-slate-700">{m.role}</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs text-slate-700">
                      {m.activeBorrows} / {m.totalBorrows}
                    </td>
                    <td className="py-3.5 px-6 text-right">
                      <button
                        type="button"
                        onClick={() => openMemberHistory(m)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-violet-700 hover:bg-violet-50 rounded-lg transition-colors cursor-pointer"
                      >
                        <History className="w-3.5 h-3.5" />
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Member Borrowing History Modal */}
      {selectedMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-6">
            <div className="flex items-start justify-between pb-4 border-b border-slate-200 mb-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">{selectedMember.fullName}</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selectedMember.email} · {selectedMember.studentId ?? 'Staff'} · {selectedMember.department}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedMember(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {loadingHistory ? (
              <p className="text-sm text-slate-500 py-8 text-center">Loading borrowing ledger...</p>
            ) : memberHistory.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">No borrowing history found for this member.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {memberHistory.map((rec) => (
                  <div key={rec.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium text-slate-900">{rec.bookTitle}</p>
                      <p className="text-xs text-slate-500">
                        Issued {formatDate(rec.issuedAt)} · Due {formatDate(rec.dueDate)}
                      </p>
                    </div>
                    <span
                      className={`text-xs font-semibold ${
                        rec.status === 'returned'
                          ? 'text-emerald-700'
                          : rec.isOverdue
                            ? 'text-red-700'
                            : 'text-amber-700'
                      }`}
                    >
                      {rec.status === 'returned'
                        ? `Returned ${rec.returnedAt ? formatDate(rec.returnedAt) : ''}`
                        : rec.isOverdue
                          ? `Overdue (${rec.daysOverdue}d)`
                          : 'Checked Out'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Add Staff / Member Modal (Admin) */}
      {addOpen && isAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 mb-5">
              <h2 className="text-lg font-semibold text-slate-900">Create Staff or Member Account</h2>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateMember} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Full Name</label>
                  <input
                    type="text"
                    required
                    value={newFullName}
                    onChange={(e) => setNewFullName(e.target.value)}
                    placeholder="Clara Sterling"
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Role</label>
                  <select
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as UserRole)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="librarian">Librarian</option>
                    <option value="student">Student</option>
                    <option value="admin">Administrator</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Email Address</label>
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="librarian@university.edu"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Student / Staff ID</label>
                  <input
                    type="text"
                    value={newStudentId}
                    onChange={(e) => setNewStudentId(e.target.value)}
                    placeholder="LIB-004"
                    className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Department</label>
                  <input
                    type="text"
                    value={newDept}
                    onChange={(e) => setNewDept(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">College / Institution</label>
                <input
                  type="text"
                  value={newCollege}
                  onChange={(e) => setNewCollege(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Initial Password (min 8 chars)</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setAddOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-violet-800 rounded-lg cursor-pointer"
                >
                  {creating ? 'Creating...' : 'Create Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}
