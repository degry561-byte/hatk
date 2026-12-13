import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BadgeCheck,
  FileText,
  Flag,
  MessageSquare,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import { HatUser, Language } from '../types/hat';
import { MediaAvatar } from './MediaAvatar';
import {
  ActionButton,
  EmptyState,
  ErrorBanner,
  LoadingSkeleton,
  SegmentedTabs,
  SurfaceCard,
} from './ui/HatPrimitives';

interface AdminDashboardViewProps {
  currentUser: HatUser | null;
  lang: Language;
}

interface AdminOverview {
  metrics: {
    users: number;
    posts: number;
    messages: number;
    communities: number;
    pendingReports: number;
  };
  users: HatUser[];
  reports: Array<{
    id: number;
    targetType: string;
    targetId: number;
    reason: string;
    status: string;
    createdAt: string;
    reporter: HatUser;
  }>;
  auditLogs: Array<{
    id: number;
    action: string;
    targetType: string;
    targetId: number | null;
    details: string;
    createdAt: string;
    actor: HatUser | null;
  }>;
}

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  currentUser,
  lang,
}) => {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [curationData, setCurationData] = useState<{
    config: { xKeywords: string[]; xHashtags: string[]; fetchStatus: string; lastFetchedAt?: string };
    items: any[];
  } | null>(null);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [tab, setTab] = useState<'users' | 'reports' | 'logs' | 'curation'>('users');
  const [searchQuery, setSearchQuery] = useState('');

  // Curation form states
  const [igUrl, setIgUrl] = useState('');
  const [igCategory, setIgCategory] = useState('entertainment');
  const [xKeywordsInput, setXKeywordsInput] = useState('');
  const [xHashtagsInput, setXHashtagsInput] = useState('');
  const [curationLoading, setCurationLoading] = useState(false);

  const loadAdmin = async () => {
    try {
      const res = await apiFetch<AdminOverview>('/api/admin/overview');
      setData(res);
      const curRes = await apiFetch<{ config: any; items: any[] }>('/api/admin/curation');
      setCurationData(curRes);
      if (curRes?.config) {
        setXKeywordsInput((curRes.config.xKeywords || []).join(', '));
        setXHashtagsInput((curRes.config.xHashtags || []).join(', '));
      }
      setError('');
    } catch (err: any) {
      setError(
        err.message ||
          (lang === 'ar'
            ? 'يتطلب هذا القسم صلاحيات المشرف'
            : 'Administrator privileges required')
      );
    }
  };

  useEffect(() => {
    if (currentUser) loadAdmin();
  }, [currentUser?.id]);

  const runMutation = async (fn: () => Promise<unknown>) => {
    setActionError('');
    try {
      await fn();
      await loadAdmin();
    } catch (err: any) {
      setActionError(
        err?.message ||
          (lang === 'ar' ? 'تعذر تنفيذ الإجراء الإداري.' : 'Administrative update failed.')
      );
    }
  };

  const q = searchQuery.trim().toLowerCase();

  const filteredUsers = useMemo(() => {
    if (!data) return [];
    if (!q) return data.users;
    return data.users.filter(
      (u) =>
        u.displayName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q)
    );
  }, [data, q]);

  const filteredReports = useMemo(() => {
    if (!data) return [];
    if (!q) return data.reports;
    return data.reports.filter(
      (r) =>
        r.reason.toLowerCase().includes(q) ||
        r.targetType.toLowerCase().includes(q) ||
        r.status.toLowerCase().includes(q) ||
        r.reporter.username.toLowerCase().includes(q)
    );
  }, [data, q]);

  const filteredLogs = useMemo(() => {
    if (!data) return [];
    if (!q) return data.auditLogs;
    return data.auditLogs.filter(
      (l) =>
        l.action.toLowerCase().includes(q) ||
        l.details.toLowerCase().includes(q) ||
        l.targetType.toLowerCase().includes(q) ||
        (l.actor?.username || '').toLowerCase().includes(q)
    );
  }, [data, q]);

  if (error) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title={lang === 'ar' ? 'صلاحية الإدارة مطلوبة' : 'Administrator Access Required'}
        description={error}
      />
    );
  }

  if (!data) {
    return <LoadingSkeleton rows={3} />;
  }

  const metrics = [
    {
      label: lang === 'ar' ? 'المستخدمون' : 'Total Users',
      value: data.metrics.users,
      icon: Users,
      accent: 'text-[#725CFF]',
    },
    {
      label: lang === 'ar' ? 'المنشورات' : 'Total Posts',
      value: data.metrics.posts,
      icon: FileText,
      accent: 'text-[#29D3C2]',
    },
    {
      label: lang === 'ar' ? 'الرسائل' : 'Messages',
      value: data.metrics.messages,
      icon: MessageSquare,
      accent: 'text-[#725CFF]',
    },
    {
      label: lang === 'ar' ? 'المجتمعات' : 'Communities',
      value: data.metrics.communities,
      icon: ShieldCheck,
      accent: 'text-[#29D3C2]',
    },
    {
      label: lang === 'ar' ? 'بلاغات معلقة' : 'Pending Reports',
      value: data.metrics.pendingReports,
      icon: Flag,
      accent: data.metrics.pendingReports > 0 ? 'text-rose-500' : 'text-slate-400',
    },
  ];

  return (
    <div className="space-y-5">
      <SurfaceCard className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display font-bold text-lg sm:text-xl text-[#111426] dark:text-[#F4F5FA]">
            {lang === 'ar' ? 'لوحة إدارة منصة هاتك' : 'HATK Administration Console'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {lang === 'ar'
              ? 'إدارة الحسابات والتوثيق ومراجعة البلاغات وسجل التدقيق الأمني'
              : 'Account verification, moderation queue, and security audit trail'}
          </p>
        </div>
        <ActionButton variant="secondary" size="sm" onClick={loadAdmin}>
          <Activity className="w-4 h-4 text-[#29D3C2]" />
          {lang === 'ar' ? 'تحديث البيانات' : 'Refresh'}
        </ActionButton>
      </SurfaceCard>

      {actionError && <ErrorBanner message={actionError} />}

      {/* Metrics Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {metrics.map((m) => {
          const Icon = m.icon;
          return (
            <SurfaceCard key={m.label} className="p-4 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
                  {m.label}
                </span>
                <Icon className={`w-4 h-4 shrink-0 ${m.accent}`} />
              </div>
              <div className="text-2xl font-display font-bold tabular-nums text-[#111426] dark:text-[#F4F5FA]">
                {m.value}
              </div>
            </SurfaceCard>
          );
        })}
      </div>

      {/* Console Sub-Tabs & Live Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <SegmentedTabs
          value={tab}
          onChange={(id) => setTab(id as 'users' | 'reports' | 'logs' | 'curation')}
          items={[
            {
              id: 'users',
              label: lang === 'ar' ? 'المستخدمون' : 'Users',
              count: data.users.length,
            },
            {
              id: 'reports',
              label: lang === 'ar' ? 'البلاغات' : 'Reports',
              count: data.reports.length,
            },
            {
              id: 'logs',
              label: lang === 'ar' ? 'سجل التدقيق' : 'Audit Logs',
              count: data.auditLogs.length,
            },
            {
              id: 'curation',
              label: lang === 'ar' ? 'إدارة المحتوى (X & Instagram)' : 'Content Curation',
              count: curationData?.items?.length || 0,
            },
          ]}
        />

        <div className="relative sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={lang === 'ar' ? 'تصفية النتائج...' : 'Filter records...'}
            className="w-full min-h-[42px] bg-white dark:bg-[#181C32] border border-[#111426]/[0.08] dark:border-[#F4F5FA]/[0.1] rounded-xl ps-10 pe-9 py-2 text-xs text-[#111426] dark:text-[#F4F5FA] placeholder:text-slate-400 focus:outline-none focus:border-[#725CFF]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label={lang === 'ar' ? 'مسح البحث' : 'Clear filter'}
              className="absolute end-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-[#111426] dark:hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* USERS VIEW */}
      {tab === 'users' && (
        <>
          {filteredUsers.length === 0 ? (
            <EmptyState
              icon={Users}
              title={lang === 'ar' ? 'لا توجد حسابات مطابقة' : 'No matching accounts'}
            />
          ) : (
            <>
              {/* Mobile Cards */}
              <div className="space-y-3 md:hidden">
                {filteredUsers.map((u) => (
                  <SurfaceCard key={u.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <MediaAvatar src={u.avatarUrl} name={u.displayName} size="sm" />
                        <div className="min-w-0">
                          <div className="font-semibold text-sm text-[#111426] dark:text-[#F4F5FA] truncate flex items-center gap-1.5">
                            <span>{u.displayName}</span>
                            {u.isVerified && <BadgeCheck className="w-4 h-4 text-[#29D3C2] shrink-0" />}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            @{u.username} · {u.email}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`text-xs font-semibold shrink-0 ${
                          u.isSuspended
                            ? 'text-rose-500'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {u.isSuspended
                          ? lang === 'ar'
                            ? 'موقوف'
                            : 'Suspended'
                          : lang === 'ar'
                          ? 'نشط'
                          : 'Active'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#111426]/[0.06] dark:border-[#F4F5FA]/[0.06]">
                      <select
                        value={u.role}
                        disabled={u.id === currentUser?.id}
                        onChange={(e) =>
                          runMutation(() =>
                            apiFetch(`/api/admin/users/${u.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ role: e.target.value }),
                            })
                          )
                        }
                        className="min-h-[40px] bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-[#F4F5FA]/[0.1] rounded-xl px-3 text-xs font-medium text-[#111426] dark:text-[#F4F5FA]"
                      >
                        <option value="user">user</option>
                        <option value="moderator">moderator</option>
                        <option value="admin">admin</option>
                      </select>

                      <ActionButton
                        size="sm"
                        variant={u.isVerified ? 'turquoise' : 'secondary'}
                        onClick={() =>
                          runMutation(() =>
                            apiFetch(`/api/admin/users/${u.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ isVerified: !u.isVerified }),
                            })
                          )
                        }
                      >
                        <BadgeCheck className="w-3.5 h-3.5" />
                        {u.isVerified
                          ? lang === 'ar'
                            ? 'موثق'
                            : 'Verified'
                          : lang === 'ar'
                          ? 'توثيق'
                          : 'Verify'}
                      </ActionButton>

                      {u.id !== currentUser?.id && (
                        <ActionButton
                          size="sm"
                          variant={u.isSuspended ? 'secondary' : 'danger'}
                          onClick={() =>
                            runMutation(() =>
                              apiFetch(`/api/admin/users/${u.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ isSuspended: !u.isSuspended }),
                              })
                            )
                          }
                        >
                          {u.isSuspended
                            ? lang === 'ar'
                              ? 'استعادة'
                              : 'Restore'
                            : lang === 'ar'
                            ? 'إيقاف'
                            : 'Suspend'}
                        </ActionButton>
                      )}
                    </div>
                  </SurfaceCard>
                ))}
              </div>

              {/* Desktop Table */}
              <SurfaceCard className="hidden md:block overflow-x-auto">
                <table className="w-full text-start text-xs">
                  <thead className="border-b border-[#111426]/[0.07] dark:border-[#F4F5FA]/[0.08] text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="py-3.5 px-4 font-semibold text-start">
                        {lang === 'ar' ? 'الحساب' : 'Account'}
                      </th>
                      <th className="py-3.5 px-4 font-semibold text-start">
                        {lang === 'ar' ? 'الدور' : 'Role'}
                      </th>
                      <th className="py-3.5 px-4 font-semibold text-start">
                        {lang === 'ar' ? 'التوثيق' : 'Verification'}
                      </th>
                      <th className="py-3.5 px-4 font-semibold text-start">
                        {lang === 'ar' ? 'الحالة' : 'Status'}
                      </th>
                      <th className="py-3.5 px-4 font-semibold text-end">
                        {lang === 'ar' ? 'الإجراءات' : 'Actions'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#111426]/[0.05] dark:divide-[#F4F5FA]/[0.06]">
                    {filteredUsers.map((u) => (
                      <tr
                        key={u.id}
                        className="hover:bg-[#F4F5FA]/60 dark:hover:bg-white/[0.03] transition-colors"
                      >
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <MediaAvatar src={u.avatarUrl} name={u.displayName} size="xs" />
                            <div>
                              <div className="font-semibold text-[#111426] dark:text-[#F4F5FA]">
                                {u.displayName}
                              </div>
                              <div className="text-slate-500 dark:text-slate-400">
                                @{u.username} · {u.email}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <select
                            value={u.role}
                            disabled={u.id === currentUser?.id}
                            onChange={(e) =>
                              runMutation(() =>
                                apiFetch(`/api/admin/users/${u.id}`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({ role: e.target.value }),
                                })
                              )
                            }
                            className="bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-[#F4F5FA]/[0.1] rounded-lg px-2.5 py-1.5 font-medium"
                          >
                            <option value="user">user</option>
                            <option value="moderator">moderator</option>
                            <option value="admin">admin</option>
                          </select>
                        </td>
                        <td className="py-3.5 px-4">
                          <button
                            type="button"
                            onClick={() =>
                              runMutation(() =>
                                apiFetch(`/api/admin/users/${u.id}`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({ isVerified: !u.isVerified }),
                                })
                              )
                            }
                            className={`inline-flex items-center gap-1.5 font-semibold px-2.5 py-1.5 rounded-lg transition-colors ${
                              u.isVerified
                                ? 'text-[#29D3C2] bg-[#29D3C2]/10'
                                : 'text-slate-400 hover:text-[#111426] dark:hover:text-white'
                            }`}
                          >
                            <BadgeCheck className="w-4 h-4" />
                            {u.isVerified
                              ? lang === 'ar'
                                ? 'موثق'
                                : 'Verified'
                              : lang === 'ar'
                              ? 'قياسي'
                              : 'Standard'}
                          </button>
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={
                              u.isSuspended
                                ? 'text-rose-500 font-semibold'
                                : 'text-emerald-600 dark:text-emerald-400 font-medium'
                            }
                          >
                            {u.isSuspended
                              ? lang === 'ar'
                                ? 'موقوف'
                                : 'Suspended'
                              : lang === 'ar'
                              ? 'نشط'
                              : 'Active'}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-end">
                          {u.id !== currentUser?.id && (
                            <ActionButton
                              size="sm"
                              variant={u.isSuspended ? 'secondary' : 'danger'}
                              onClick={() =>
                                runMutation(() =>
                                  apiFetch(`/api/admin/users/${u.id}`, {
                                    method: 'PATCH',
                                    body: JSON.stringify({ isSuspended: !u.isSuspended }),
                                  })
                                )
                              }
                            >
                              {u.isSuspended
                                ? lang === 'ar'
                                  ? 'استعادة'
                                  : 'Restore'
                                : lang === 'ar'
                                ? 'إيقاف'
                                : 'Suspend'}
                            </ActionButton>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </SurfaceCard>
            </>
          )}
        </>
      )}

      {/* REPORTS QUEUE */}
      {tab === 'reports' && (
        <>
          {filteredReports.length === 0 ? (
            <EmptyState
              icon={Flag}
              title={
                lang === 'ar'
                  ? 'لا توجد بلاغات في قائمة المراجعة'
                  : 'No reports in the moderation queue'
              }
            />
          ) : (
            <SurfaceCard className="divide-y divide-[#111426]/[0.06] dark:divide-[#F4F5FA]/[0.06]">
              {filteredReports.map((r) => (
                <div
                  key={r.id}
                  className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      #{r.id} · {r.targetType} #{r.targetId} ·{' '}
                      <span className="font-semibold text-[#725CFF]">{r.status}</span>
                    </div>
                    <div className="text-sm font-semibold text-[#111426] dark:text-[#F4F5FA]">
                      {r.reason}
                    </div>
                    <div className="text-xs text-slate-400">
                      {lang === 'ar' ? 'بلاغ من' : 'Submitted by'} @{r.reporter.username} ·{' '}
                      {new Date(r.createdAt).toLocaleDateString()}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <ActionButton
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        runMutation(() =>
                          apiFetch(`/api/admin/reports/${r.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: 'dismissed' }),
                          })
                        )
                      }
                    >
                      {lang === 'ar' ? 'رفض' : 'Dismiss'}
                    </ActionButton>
                    <ActionButton
                      size="sm"
                      variant="danger"
                      onClick={() =>
                        runMutation(() =>
                          apiFetch(`/api/admin/reports/${r.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({
                              status: 'resolved',
                              removeContent: true,
                            }),
                          })
                        )
                      }
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {lang === 'ar' ? 'إزالة وحل' : 'Resolve & Remove'}
                    </ActionButton>
                  </div>
                </div>
              ))}
            </SurfaceCard>
          )}
        </>
      )}

      {/* AUDIT LOGS */}
      {tab === 'logs' && (
        <>
          {filteredLogs.length === 0 ? (
            <EmptyState
              icon={ShieldCheck}
              title={
                lang === 'ar'
                  ? 'لا توجد سجلات تدقيق إدارية بعد'
                  : 'No administrative actions logged yet'
              }
            />
          ) : (
            <SurfaceCard className="divide-y divide-[#111426]/[0.06] dark:divide-[#F4F5FA]/[0.06]">
              {filteredLogs.map((log) => (
                <div
                  key={log.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-semibold text-[#725CFF]">
                        {log.action}
                      </span>
                      <span className="text-slate-400 tabular-nums">
                        {log.targetType} #{log.targetId ?? '—'}
                      </span>
                    </div>
                    <div className="text-slate-600 dark:text-slate-300 mt-1">
                      {log.details}
                    </div>
                  </div>
                  <div className="sm:text-end text-slate-400 tabular-nums shrink-0">
                    <div>@{log.actor?.username || 'system'}</div>
                    <div>{new Date(log.createdAt).toLocaleString()}</div>
                  </div>
                </div>
              ))}
            </SurfaceCard>
          )}
        </>
      )}

      {/* CONTENT CURATION (X, Instagram, HATK) */}
      {tab === 'curation' && (
        <div className="space-y-6">
          {/* Curation Connection Diagnostic Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <SurfaceCard className="p-3.5 space-y-1">
              <div className="text-[11px] text-slate-500">{lang === 'ar' ? 'حالة X API v2' : 'X API v2 Status'}</div>
              <div className="text-xs font-bold flex items-center gap-1.5">
                <span className={`w-2 h-2 rounded-full ${(curationData as any)?.stats?.hasXToken ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                <span className={(curationData as any)?.stats?.hasXToken ? 'text-emerald-500' : 'text-rose-500'}>
                  {(curationData as any)?.stats?.hasXToken ? (lang === 'ar' ? 'متصل' : 'Connected') : (lang === 'ar' ? 'غير متصل (التوكن غير مهيأ)' : 'Disconnected (No Token)')}
                </span>
              </div>
            </SurfaceCard>
            <SurfaceCard className="p-3.5 space-y-1">
              <div className="text-[11px] text-slate-500">{lang === 'ar' ? 'حالة Instagram oEmbed' : 'IG oEmbed Status'}</div>
              <div className="text-xs font-bold flex items-center gap-1.5">
                <span className={`w-2 h-2 rounded-full ${(curationData as any)?.stats?.hasIgToken ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                <span className={(curationData as any)?.stats?.hasIgToken ? 'text-emerald-500' : 'text-amber-500'}>
                  {(curationData as any)?.stats?.hasIgToken ? (lang === 'ar' ? 'مفعل' : 'Ready') : (lang === 'ar' ? 'وضع تحريري (يتطلب Meta Token)' : 'Editorial Mode')}
                </span>
              </div>
            </SurfaceCard>
            <SurfaceCard className="p-3.5 space-y-1">
              <div className="text-[11px] text-slate-500">{lang === 'ar' ? 'منشورات حية متصلة' : 'Live Fetched Posts'}</div>
              <div className="text-base font-bold tabular-nums text-[#111426] dark:text-[#F4F5FA]">
                {((curationData as any)?.stats?.livePostsX || 0) + ((curationData as any)?.stats?.livePostsInstagram || 0)}
              </div>
            </SurfaceCard>
            <SurfaceCard className="p-3.5 space-y-1">
              <div className="text-[11px] text-slate-500">{lang === 'ar' ? 'محتوى تحريري HATK' : 'Editorial Content'}</div>
              <div className="text-base font-bold tabular-nums text-[#111426] dark:text-[#F4F5FA]">
                {(curationData as any)?.stats?.editorialPosts || 0}
              </div>
            </SurfaceCard>
          </div>

          <SurfaceCard className="p-5 space-y-4">
            <h2 className="font-display font-bold text-base text-[#111426] dark:text-[#F4F5FA]">
              {lang === 'ar' ? 'إضافة منشور Instagram رسمي (عبر oEmbed)' : 'Add Instagram Public Post'}
            </h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!igUrl.trim()) return;
                setCurationLoading(true);
                try {
                  const res = await apiFetch<any>('/api/admin/curation/instagram', {
                    method: 'POST',
                    body: JSON.stringify({ url: igUrl, category: igCategory }),
                  });
                  setIgUrl('');
                  await loadAdmin();
                  if (res?.notice) {
                    setActionError(res.notice);
                  }
                } catch (err: any) {
                  setActionError(err?.message || 'Failed to add Instagram post');
                } finally {
                  setCurationLoading(false);
                }
              }}
              className="grid sm:grid-cols-12 gap-3"
            >
              <input
                type="url"
                value={igUrl}
                onChange={(e) => setIgUrl(e.target.value)}
                placeholder="https://www.instagram.com/p/..."
                className="sm:col-span-7 min-h-[44px] bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl px-3.5 py-2 text-xs focus:outline-none focus:border-[#E11D48]"
              />
              <select
                value={igCategory}
                onChange={(e) => setIgCategory(e.target.value)}
                className="sm:col-span-3 min-h-[44px] bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl px-3 py-2 text-xs"
              >
                <option value="entertainment">{lang === 'ar' ? 'ترفيه' : 'Entertainment'}</option>
                <option value="news">{lang === 'ar' ? 'أخبار' : 'News'}</option>
                <option value="tech">{lang === 'ar' ? 'تقنية' : 'Tech'}</option>
                <option value="sports">{lang === 'ar' ? 'رياضة' : 'Sports'}</option>
                <option value="general">{lang === 'ar' ? 'عام' : 'General'}</option>
              </select>
              <ActionButton type="submit" disabled={curationLoading} className="sm:col-span-2">
                {curationLoading ? (lang === 'ar' ? 'جاري التحميل...' : 'Loading...') : (lang === 'ar' ? 'إضافة' : 'Add')}
              </ActionButton>
            </form>
          </SurfaceCard>

          <SurfaceCard className="p-5 space-y-4">
            <h2 className="font-display font-bold text-base text-[#111426] dark:text-[#F4F5FA]">
              {lang === 'ar' ? 'إعدادات جلب X / Twitter API' : 'X / Twitter API Sync Configuration'}
            </h2>
            <div className="text-xs text-slate-500 dark:text-slate-400 p-3 rounded-xl bg-slate-900/[0.04] dark:bg-white/[0.04]">
              <div className="font-semibold mb-0.5">{lang === 'ar' ? 'حالة الاتصال بـ X API:' : 'X API Connection Status:'}</div>
              <div>{curationData?.config?.fetchStatus || 'Disconnected'}</div>
              <div className="text-[11px] text-slate-400 mt-1">
                {lang === 'ar'
                  ? `آخر محاولة جلب: ${curationData?.config?.lastFetchedAt ? new Date(curationData.config.lastFetchedAt).toLocaleString() : 'لم يتم الجلب بعد'}`
                  : `Last Fetch Attempt: ${curationData?.config?.lastFetchedAt ? new Date(curationData.config.lastFetchedAt).toLocaleString() : 'None'}`}
              </div>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setCurationLoading(true);
                try {
                  const keywords = xKeywordsInput.split(',').map((s) => s.trim()).filter(Boolean);
                  const hashtags = xHashtagsInput.split(',').map((s) => s.trim()).filter(Boolean);
                  const res = await apiFetch<any>('/api/admin/curation/x-config', {
                    method: 'POST',
                    body: JSON.stringify({ xKeywords: keywords, xHashtags: hashtags }),
                  });
                  await loadAdmin();
                  if (res?.status) {
                    setActionError(res.status);
                  }
                } catch (err: any) {
                  setActionError(err?.message || 'Failed to update X config');
                } finally {
                  setCurationLoading(false);
                }
              }}
              className="space-y-3"
            >
              <div>
                <label className="block text-xs font-semibold mb-1 text-slate-600 dark:text-slate-300">
                  {lang === 'ar' ? 'كلمات البحث (مفصولة بفاصلة)' : 'Search Keywords (Comma separated)'}
                </label>
                <input
                  type="text"
                  value={xKeywordsInput}
                  onChange={(e) => setXKeywordsInput(e.target.value)}
                  placeholder="#Iraq, #Baghdad, #Tech"
                  className="w-full min-h-[42px] bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl px-3.5 py-2 text-xs focus:outline-none focus:border-[#E11D48]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1 text-slate-600 dark:text-slate-300">
                  {lang === 'ar' ? 'الهاشتاغات المستهدفة (مفصولة بفاصلة)' : 'Target Hashtags (Comma separated)'}
                </label>
                <input
                  type="text"
                  value={xHashtagsInput}
                  onChange={(e) => setXHashtagsInput(e.target.value)}
                  placeholder="tech, news, sports"
                  className="w-full min-h-[42px] bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl px-3.5 py-2 text-xs focus:outline-none focus:border-[#E11D48]"
                />
              </div>
              <ActionButton type="submit" disabled={curationLoading}>
                {curationLoading ? (lang === 'ar' ? 'جاري التحميل...' : 'Loading...') : (lang === 'ar' ? 'حفظ ومزامنة X API' : 'Save & Sync X API')}
              </ActionButton>
            </form>
          </SurfaceCard>

          <SurfaceCard className="p-5 space-y-4">
            <h2 className="font-display font-bold text-base text-[#111426] dark:text-[#F4F5FA]">
              {lang === 'ar' ? 'إدارة العناصر المنشورة والمصادر' : 'Curated Items List'}
            </h2>
            <div className="divide-y divide-[#111426]/[0.06] dark:divide-white/[0.06]">
              {curationData?.items?.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  {lang === 'ar' ? 'لا توجد عناصر منشورة حالياً.' : 'No curated items found.'}
                </div>
              ) : (
                curationData?.items?.map((item) => (
                  <div key={item.id} className="py-3.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold px-2 py-0.5 rounded-md bg-[#E11D48]/15 text-[#E11D48] uppercase text-[10px]">
                          {item.source}
                        </span>
                        {item.isLiveFetched ? (
                          <span className="text-[10px] font-semibold text-emerald-500 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-1.5 py-0.5 rounded">
                            {lang === 'ar' ? 'جلب حي' : 'Live Verified'}
                          </span>
                        ) : (
                          <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20 px-1.5 py-0.5 rounded">
                            {lang === 'ar' ? 'تحريري' : 'Editorial'}
                          </span>
                        )}
                        <span className="font-semibold truncate text-[#111426] dark:text-[#F4F5FA]">
                          {item.title}
                        </span>
                        {item.isPinned && (
                          <span className="text-[10px] font-semibold text-[#29D3C2] bg-[#29D3C2]/15 px-1.5 py-0.5 rounded">
                            {lang === 'ar' ? 'مثبت' : 'Pinned'}
                          </span>
                        )}
                        {item.isHidden && (
                          <span className="text-[10px] font-semibold text-slate-400 bg-slate-500/10 px-1.5 py-0.5 rounded">
                            {lang === 'ar' ? 'مخفي' : 'Hidden'}
                          </span>
                        )}
                      </div>
                      <div className="text-slate-500 truncate mt-1">
                        {item.authorName} ({item.authorHandle}) · {new Date(item.createdAt).toLocaleDateString()}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/admin/curation/items/${item.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ isPinned: !item.isPinned }),
                          });
                          loadAdmin();
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#111216] border border-slate-900/[0.08] font-semibold hover:border-[#E11D48]"
                      >
                        {item.isPinned ? (lang === 'ar' ? 'إلغاء التثبيت' : 'Unpin') : (lang === 'ar' ? 'تثبيت' : 'Pin')}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/admin/curation/items/${item.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ isHidden: !item.isHidden }),
                          });
                          loadAdmin();
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#111216] border border-slate-900/[0.08] font-semibold hover:border-[#E11D48]"
                      >
                        {item.isHidden ? (lang === 'ar' ? 'إظهار' : 'Unhide') : (lang === 'ar' ? 'إخفاء' : 'Hide')}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/admin/curation/items/${item.id}`, { method: 'DELETE' });
                          loadAdmin();
                        }}
                        className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10"
                        title="Delete"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </SurfaceCard>
        </div>
      )}
    </div>
  );
};

