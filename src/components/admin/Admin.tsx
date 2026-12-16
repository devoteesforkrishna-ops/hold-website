// Volunteer admin area, ported from the old portal (hold-foundation-volunteer).
// Every read and write goes through the database's admin_api / admin_volunteer_photo functions,
// which check the signed-in user's row in admin_profiles. The browser only holds the public key.
import { createClient } from '@supabase/supabase-js';
import { useCallback, useEffect, useRef, useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from 'react';
import { portalConfig } from '../../config/portal';
import {
  assignments, boardRoles, csvCell, hours, modes, questionTypes, skills, statuses,
  type Department, type Question, type Settings,
} from '../../../supabase/functions/_shared/model';

// Session lives in sessionStorage: closing the browser signs the admin out (shared computers).
const supabase = createClient(portalConfig.supabaseUrl, portalConfig.publishableKey, {
  auth: { persistSession: true, storageKey: 'hold-admin-auth', storage: typeof window === 'undefined' ? undefined : window.sessionStorage },
});

type Role = 'super_admin' | 'application_admin' | 'department_lead';
type Profile = { user_id: string; role: Role; department_id: number | null };
type Placement = { id: number; department_id: number; name: string; preference: string; assignment: string };
type Row = {
  id: string; reference: string; first_name: string; last_name: string; email: string; phone: string; status: string;
  created_at: string; leadership: boolean; hours: string; mode: string; board_role?: string; departments: Placement[];
};
type Results = { rows: Row[]; total: number };
type Config = { departments: Department[]; questions: (Question & { active: boolean })[]; settings: Settings; admins: Profile[] };
type ChartPoint = { chart: string; label: string; count: number; department_id?: number | null };
type Metrics = { summary: Record<string, number>; charts: ChartPoint[] };
type Details = {
  volunteer: Record<string, unknown>;
  departments: Placement[];
  answers: { department_id: number; question_id: number; question_label: string; question_version: number; answer_value: { value: unknown; other?: string } }[];
  availability: Record<string, unknown>;
  skills: Record<string, unknown>;
  agreements: Record<string, unknown> | null;
  notes: { id: number; author_id: string; body: string; created_at: string }[];
};

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message, { cause: error.code });
  return data as T;
}
const api = <T,>(op: string, args: Record<string, unknown> = {}) => rpc<T>('admin_api', { op, args });

const PAGE = 20;
const failure = 'The request could not be completed. Check your access and try again.';
const roleNames: Record<Role, string> = { super_admin: 'Super admin', application_admin: 'Application admin', department_lead: 'Department lead' };
const format = (x: unknown): string =>
  x == null ? '' : Array.isArray(x) ? x.map(format).join(', ') : typeof x === 'boolean' ? (x ? 'Yes' : 'No') : typeof x === 'object' ? JSON.stringify(x) : String(x);
const date = (x: string) => new Date(x).toLocaleDateString();
const label = (x: string) => x.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase());
const opt = (items: readonly string[]) => items.map((x) => <option key={x}>{x}</option>);
const codeOf = (e: unknown) => (e instanceof Error && typeof e.cause === 'string' && /^[A-Z0-9]{5,8}$/.test(e.cause) ? e.cause : undefined);

// ---------- tiny hash router (the site is static: /admin#/volunteers/<id>) ----------
function useRoute() {
  const read = () => window.location.hash.replace(/^#\/?/, '');
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const change = () => { setRoute(read()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);
  return route;
}
const go = (path: string) => { window.location.hash = '/' + path; };

// ---------- shared bits ----------
const input = 'field-input min-h-11 py-2 text-base';
const btn = 'btn min-h-11 bg-accent-700 px-5 py-2 text-white hover:bg-accent-800 disabled:opacity-50';
const btnOutline = 'btn btn-outline min-h-11 px-5 py-2 disabled:opacity-50';
const link = 'font-semibold text-accent-700 underline-offset-4 hover:underline';

function Field({ name, children, className = '' }: { name: string; children: ReactNode; className?: string }) {
  return (
    <label className={'block ' + className}>
      <span className="mb-1.5 block text-sm font-semibold text-ink">{name}</span>
      {children}
    </label>
  );
}
function Check({ children, ...props }: { children: ReactNode } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="flex items-center gap-3 text-base">
      <input type="checkbox" className="size-5 accent-accent-700" {...props} />
      {children}
    </label>
  );
}
function Alert({ children }: { children: ReactNode }) {
  return <p role="alert" className="rounded-2xl bg-red-50 px-4 py-3 text-red-800 ring-1 ring-red-200">{children}</p>;
}
function Data({ data }: { data: Record<string, unknown> }) {
  return (
    <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
      {Object.entries(data).map(([name, value]) => (
        <div key={name} className="border-b border-line pb-3">
          <dt className="text-sm font-semibold text-muted">{label(name)}</dt>
          <dd className="mt-1 break-words">{format(value) || '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A form that calls one admin_api operation with its fields (plus `extra`). */
function ActionForm({ children, op, extra, done, caption = 'Save', tone = 'primary' }: {
  children?: ReactNode; op: string; extra?: Record<string, unknown>; done: () => void; caption?: string; tone?: 'primary' | 'danger';
}) {
  const [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [failed, setFailed] = useState(false);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true); setMessage('');
    const args: Record<string, unknown> = { ...Object.fromEntries(new FormData(form)), ...extra };
    for (const name of ['active', 'required', 'privacy_approved']) if (form.elements.namedItem(name)) args[name] = args[name] === 'on';
    for (const name of ['activities', 'options']) if (typeof args[name] === 'string') args[name] = String(args[name]).split('\n').map((x) => x.trim()).filter(Boolean);
    const stop = (text: string) => { setFailed(true); setBusy(false); setMessage(text); };
    if (op === 'settings' && args.privacy_approved) {
      const email = String(args.contact_email ?? '').trim(), notice = String(args.privacy_notice ?? '').trim();
      if (!notice) return stop('Enter a privacy notice before approving registration.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return stop('Enter a valid contact email before approving registration.');
    }
    if (typeof args.social === 'string') {
      try {
        const value: unknown = JSON.parse(args.social.trim() || '{}');
        if (!value || Array.isArray(value) || typeof value !== 'object' || Object.values(value).some((x) => typeof x !== 'string' || !/^https:\/\//i.test(x))) throw new Error();
        args.social = value;
      } catch {
        return stop('Enter social links as a JSON object with HTTPS URLs, or leave the field blank.');
      }
    }
    try {
      await api(op, args);
      setFailed(false); setMessage('Saved.'); done();
    } catch (error) {
      const code = codeOf(error);
      stop(op === 'delete' ? 'Deletion requires an archived record past its retention period.' : code ? `${failure} Error code ${code}.` : failure);
      return;
    }
    setBusy(false);
  }
  return (
    <form className="space-y-4 rounded-2xl bg-canvas p-5 ring-1 ring-line" onSubmit={save}>
      {children}
      <button className={tone === 'danger' ? 'btn min-h-11 bg-red-700 px-5 py-2 text-white hover:bg-red-800 disabled:opacity-50' : btn} disabled={busy}>
        {busy ? 'Saving…' : caption}
      </button>
      {message && (failed ? <Alert>{message}</Alert> : <p role="status" className="text-teal-brand">{message}</p>)}
    </form>
  );
}

// ---------- login ----------
function Login({ onLogin }: { onLogin: (p: Profile) => void }) {
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true); setError('');
    const fields = new FormData(e.currentTarget);
    try {
      const result = await supabase.auth.signInWithPassword({ email: String(fields.get('email')), password: String(fields.get('password')) });
      if (result.error) throw result.error;
      onLogin(await api<Profile>('profile'));
    } catch {
      await supabase.auth.signOut({ scope: 'local' });
      setError('Sign-in failed. Check your email and password, or ask a super admin for access.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mx-auto max-w-md py-8">
      <p className="eyebrow">HOLD Foundation</p>
      <h1 className="mt-2 text-4xl font-semibold">Admin sign-in</h1>
      <p className="mt-3 text-muted">For HOLD volunteer coordinators only.</p>
      <form className="card mt-8 space-y-5 p-7" onSubmit={login}>
        <Field name="Email address"><input className={input} type="email" name="email" required autoComplete="username" /></Field>
        <Field name="Password"><input className={input} type="password" name="password" required autoComplete="current-password" /></Field>
        {error && <Alert>{error}</Alert>}
        <button className={btn + ' w-full'} disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </div>
  );
}

// ---------- dashboard ----------
const baseFilters = { search: '', department: '', status: '', from: '', to: '', leadership: '', skill: '', hours: '', mode: '', archive: '', board_role: '' };
type Filters = typeof baseFilters;
const filterNames: Record<keyof Filters, string> = {
  search: 'Search (name, email, reference)', department: 'Department', status: 'Status', from: 'Registered from', to: 'Registered through',
  leadership: 'Leadership interest', skill: 'Skill', hours: 'Hours per month', mode: 'Volunteering preference', archive: 'Records', board_role: 'Board officer role',
};
const chartOptions = ['All selected departments', 'Primary department', 'Registration trends', 'Application status', 'Monthly availability', 'Skills'];

function Charts({ charts, departments }: { charts: ChartPoint[]; departments: Department[] }) {
  const [chart, setChart] = useState(chartOptions[0]);
  const [selected, setSelected] = useState<ChartPoint>(), [page, setPage] = useState(0);
  const [results, setResults] = useState<Results>(), [error, setError] = useState(false);
  const isDept = chart === 'All selected departments' || chart === 'Primary department';
  const reported = charts.filter((p) => p.chart === chart);
  const points = isDept
    ? [...reported, ...departments.filter((d) => d.active && !reported.some((p) => p.department_id === d.id)).map((d) => ({ chart, label: d.name, count: 0, department_id: d.id }))]
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    : reported;
  const max = Math.max(1, ...points.map((p) => p.count));

  useEffect(() => {
    if (!selected?.department_id) return;
    let current = true;
    api<Results>('list', { department: selected.department_id, department_match: chart === 'Primary department' ? 'primary' : 'selected', offset: page * PAGE, sort: 'name' })
      .then((v) => current && setResults(v))
      .catch(() => current && setError(true));
    return () => { current = false; };
  }, [selected, chart, page]);

  function choose(p: ChartPoint) {
    setResults(undefined); setError(false); setPage(0); setSelected({ ...p });
  }
  return (
    <section id="charts" className="card mt-10 p-6 sm:p-8" aria-labelledby="charts-title">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2 id="charts-title" className="text-2xl font-semibold">Charts</h2>
        <Field name="Show" className="w-full sm:w-72">
          <select className={input} value={chart} onChange={(e) => { setSelected(undefined); setResults(undefined); setPage(0); setChart(e.target.value); }}>
            {opt(chartOptions)}
          </select>
        </Field>
      </div>
      <div className={'mt-6 grid gap-8 ' + (isDept ? 'lg:grid-cols-[3fr_2fr]' : '')}>
        <div className="space-y-1">
          {points.length ? points.map((p) => {
            const bar = (
              <>
                <span className="text-left text-sm sm:text-base">{p.label}</span>
                <span className="h-3 rounded-full bg-line/50" aria-hidden="true">
                  <span className="block h-3 rounded-full bg-teal-brand" style={{ width: `${(p.count / max) * 100}%` }} />
                </span>
                <strong className="text-right tabular-nums">{p.count}</strong>
              </>
            );
            const grid = 'grid w-full grid-cols-[minmax(0,10rem)_1fr_2.5rem] items-center gap-3 rounded-xl px-3 py-2 sm:grid-cols-[minmax(0,14rem)_1fr_3rem]';
            return p.department_id ? (
              <button type="button" key={p.department_id} aria-pressed={selected?.department_id === p.department_id} onClick={() => choose(p)}
                className={grid + ' hover:bg-accent-50 aria-pressed:bg-accent-50 aria-pressed:ring-2 aria-pressed:ring-accent-200'}>
                {bar}
              </button>
            ) : <div key={p.label} className={grid}>{bar}</div>;
          }) : <p className="text-muted">No data yet.</p>}
        </div>
        {isDept && (
          <div className="rounded-2xl bg-canvas p-5 ring-1 ring-line" aria-live="polite">
            {selected ? (
              <>
                <h3 className="text-xl font-semibold">{selected.label}</h3>
                <p className="text-muted">{results ? results.total : selected.count} {(results?.total ?? selected.count) === 1 ? 'applicant' : 'applicants'}</p>
                {error ? <Alert>{failure}</Alert> : !results ? <p className="mt-3">Loading…</p> : results.rows.length ? (
                  <ul className="mt-3 space-y-1">
                    {results.rows.map((r) => <li key={r.id}><a className={link} href={'#/volunteers/' + r.id}>{r.first_name} {r.last_name}</a></li>)}
                  </ul>
                ) : <p className="mt-3">No applicants chose this department.</p>}
                {(page > 0 || (results?.total ?? 0) > PAGE) && (
                  <div className="mt-4 flex gap-2">
                    <button type="button" className={btnOutline} disabled={!page} onClick={() => { setResults(undefined); setPage(page - 1); }}>Previous</button>
                    <button type="button" className={btnOutline} disabled={!results || (page + 1) * PAGE >= results.total} onClick={() => { setResults(undefined); setPage(page + 1); }}>Next</button>
                  </div>
                )}
              </>
            ) : <p className="text-muted">Select a department to see who applied.</p>}
          </div>
        )}
      </div>
    </section>
  );
}

function Dashboard({ superAdmin, canReview, canExport, departments }: { superAdmin: boolean; canReview: boolean; canExport: boolean; departments: Department[] }) {
  const [filters, setFilters] = useState(baseFilters), [applied, setApplied] = useState(baseFilters);
  const [sort, setSort] = useState('newest'), [page, setPage] = useState(0);
  const [results, setResults] = useState<Results>(), [metrics, setMetrics] = useState<Metrics>();
  const [error, setError] = useState(''), [exporting, setExporting] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let current = true;
    setResults(undefined); setError('');
    api<Results>('list', { ...applied, sort, offset: page * PAGE }).then((x) => current && setResults(x)).catch(() => current && setError(failure));
    return () => { current = false; };
  }, [applied, sort, page]);
  useEffect(() => {
    let current = true;
    api<Metrics>('metrics').then((x) => current && setMetrics(x)).catch(() => current && setError(failure));
    return () => { current = false; };
  }, []);

  function show(status: string) {
    const next = { ...baseFilters, status };
    setFilters(next); setApplied(next); setPage(0);
    requestAnimationFrame(() => heading.current?.focus());
  }
  const rowValues = (r: Row) => [
    r.reference, `${r.first_name} ${r.last_name}`, r.email, r.phone,
    r.departments.find((d) => d.preference === 'Primary')?.name ?? '',
    r.departments.filter((d) => d.preference !== 'Primary').map((d) => d.name).join(', '),
    r.hours, r.mode, format(r.leadership), date(r.created_at), r.status, ...(canReview ? [r.board_role ?? ''] : []),
  ];

  async function download() {
    setExporting(true); setError('');
    try {
      const { rows, total } = await api<Results>('export', { ...applied, sort });
      if (total > 1000) { setError('Narrow your filters to export 1,000 or fewer applications per file.'); return; }
      const columns = new Map(departments.map((d) => [d.id, d.name]));
      for (const row of rows) for (const d of row.departments) if (!columns.has(d.id)) columns.set(d.id, d.name);
      const lines = [
        ['Application ID', 'Name', 'Email', 'Phone', 'Primary department', ...columns.values(), 'Hours per month', 'Volunteering preference', 'Leadership', 'Registration date', 'Status', ...(canReview ? ['Board officer role'] : [])],
        ...rows.map((row) => {
          const values = rowValues(row);
          const chosen = new Set(row.departments.filter((d) => d.preference !== 'Assigned only').map((d) => d.id));
          return [...values.slice(0, 5), ...Array.from(columns, ([id, name]) => (chosen.has(id) ? name : '')), ...values.slice(6)];
        }),
      ];
      const file = URL.createObjectURL(new Blob(['﻿' + lines.map((r) => r.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = file; a.download = 'hold-volunteer-applications.csv'; a.click();
      setTimeout(() => URL.revokeObjectURL(file), 1000);
    } catch {
      setError(failure);
    } finally {
      setExporting(false);
    }
  }

  const controls: Partial<Record<keyof Filters, ReactNode>> = {
    department: departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>),
    status: opt(statuses),
    leadership: <><option value="true">Yes</option><option value="false">No</option></>,
    skill: opt(skills), hours: opt(hours), mode: opt(modes),
    archive: <option value="archived">Archived</option>,
    board_role: <><option value="any">Any board role</option>{opt(boardRoles)}</>,
  };
  const keys = (Object.keys(filters) as (keyof Filters)[]).filter((k) => (k === 'archive' ? superAdmin : k === 'board_role' ? canReview : true));
  const approvedView = applied.status === 'Approved';
  const active = keys.filter((k) => applied[k]).length;

  return (
    <>
      <h1 className="text-4xl font-semibold">Volunteer dashboard</h1>
      {metrics && (
        <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7">
          {Object.entries(metrics.summary).map(([name, count]) => {
            const body = <><strong className="block text-3xl font-semibold text-accent-800 tabular-nums">{count}</strong><span className="mt-1 block text-sm text-muted">{name}</span></>;
            return name === 'Approved volunteers' ? (
              <button type="button" key={name} aria-pressed={approvedView} onClick={() => show(approvedView ? '' : 'Approved')}
                className="card p-5 text-left transition hover:ring-accent-200 aria-pressed:ring-2 aria-pressed:ring-accent-500">{body}</button>
            ) : <div key={name} className="card p-5">{body}</div>;
          })}
        </div>
      )}

      <div className="mt-12 flex flex-wrap items-center justify-between gap-4">
        <h2 ref={heading} tabIndex={-1} className="text-2xl font-semibold">{approvedView ? 'Approved applications' : 'Applications'}</h2>
        <div className="flex flex-wrap items-center gap-4">
          {approvedView && <button type="button" className={link} onClick={() => show('')}>Show all</button>}
          {metrics && <a className={link} href="#charts" onClick={(e) => { e.preventDefault(); document.getElementById('charts')?.scrollIntoView(); }}>Charts</a>}
        </div>
      </div>

      <details className="card mt-4 p-5" open={active > 0 || undefined}>
        <summary className="cursor-pointer font-semibold">Search and filter{active ? ` (${active} active)` : ''}</summary>
        <form className="mt-5" onSubmit={(e) => { e.preventDefault(); setPage(0); setApplied({ ...filters }); }}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {keys.map((k) => (
              <Field key={k} name={filterNames[k]} className={k === 'search' ? 'sm:col-span-2' : ''}>
                {controls[k] ? (
                  <select className={input} value={filters[k]} onChange={(e) => setFilters({ ...filters, [k]: e.target.value })}>
                    <option value="">{k === 'archive' ? 'Current' : 'Any'}</option>{controls[k]}
                  </select>
                ) : (
                  <input className={input} value={filters[k]} type={k === 'from' || k === 'to' ? 'date' : 'search'} onChange={(e) => setFilters({ ...filters, [k]: e.target.value })} />
                )}
              </Field>
            ))}
          </div>
          <div className="mt-5 flex flex-wrap gap-3">
            <button className={btn}>Apply filters</button>
            <button type="button" className={btnOutline} onClick={() => { setFilters(baseFilters); setApplied(baseFilters); setPage(0); }}>Clear</button>
          </div>
        </form>
      </details>

      <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <Field name="Sort by" className="w-56">
          <select className={input} value={sort} onChange={(e) => { setPage(0); setSort(e.target.value); }}>
            <option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="name">Last name</option><option value="status">Status</option>
          </select>
        </Field>
        {canExport && <button className={btnOutline} onClick={download} disabled={exporting}>{exporting ? 'Exporting…' : 'Export CSV'}</button>}
      </div>
      {error && <div className="mt-4"><Alert>{error}</Alert></div>}

      <div className="card mt-4 overflow-x-auto">
        <table className="w-full min-w-[60rem] text-left text-sm">
          <thead className="border-b border-line bg-canvas text-muted">
            <tr>{['Applicant', 'Status', 'Primary department', 'Other departments', 'Registered', 'Email', 'Phone', 'Hours', 'Preference', 'Leadership', ...(canReview ? ['Board role'] : [])].map((x) => <th key={x} scope="col" className="px-4 py-3 font-semibold">{x}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-line">
            {results?.rows.map((r) => {
              const [reference, name, email, phone, primary, other, monthly, mode, leadership, registered, status, boardRole] = rowValues(r);
              return (
                <tr key={r.id} className="align-top hover:bg-canvas">
                  <th scope="row" className="px-4 py-3 font-normal">
                    <a className={link + ' text-base'} href={'#/volunteers/' + r.id}>{name}</a>
                    <small className="block text-xs text-muted">{reference}</small>
                  </th>
                  <td className="px-4 py-3"><span className="rounded-full bg-accent-50 px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-accent-800">{status}</span></td>
                  {[primary, other, registered, email, phone, monthly, mode, leadership, ...(canReview ? [boardRole] : [])].map((v, i) => <td key={i} className="px-4 py-3">{v || '—'}</td>)}
                </tr>
              );
            })}
            {results?.rows.length === 0 && <tr><td colSpan={canReview ? 11 : 10} className="px-4 py-8 text-center text-muted">No applications match these filters.</td></tr>}
            {!results && !error && <tr><td colSpan={canReview ? 11 : 10} className="px-4 py-8 text-center text-muted">Loading applications…</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <button className={btnOutline} disabled={!page} onClick={() => setPage(page - 1)}>Previous page</button>
        <span role="status" className="text-muted">{results ? `${results.total} application${results.total === 1 ? '' : 's'} · page ${page + 1} of ${Math.max(1, Math.ceil(results.total / PAGE))}` : ''}</span>
        <button className={btnOutline} disabled={!results || (page + 1) * PAGE >= results.total} onClick={() => setPage(page + 1)}>Next page</button>
      </div>
      {metrics && <Charts charts={metrics.charts} departments={departments} />}
    </>
  );
}

// ---------- one application ----------
function Detail({ id, superAdmin, canReview, departments }: { id: string; superAdmin: boolean; canReview: boolean; departments: Department[] }) {
  const [data, setData] = useState<Details>(), [error, setError] = useState('');
  const [tab, setTab] = useState('profile');
  const [photo, setPhoto] = useState<string | null>(), [photoState, setPhotoState] = useState('');
  const tabHeading = useRef<HTMLHeadingElement>(null);

  const load = useCallback(() => {
    api<Details>('detail', { id }).then(setData).catch((e) => {
      const code = codeOf(e);
      setError('This application could not be opened.' + (code ? ` Error code ${code}.` : ''));
    });
  }, [id]);
  useEffect(load, [load]);

  async function loadPhoto() {
    setPhotoState('Loading photo…');
    try { setPhoto(await rpc<string | null>('admin_volunteer_photo', { target: id })); setPhotoState(''); }
    catch { setPhotoState('The photo could not be loaded.'); }
  }

  const back = <a className={link} href="#/">← Back to applications</a>;
  if (error) return <>{back}<div className="mt-6"><Alert>{error}</Alert></div></>;
  if (!data) return <>{back}<p role="status" className="mt-6 text-muted">Loading application…</p></>;

  const v = data.volunteer;
  const rank = (p: string) => (p === 'Primary' ? 0 : p === 'Secondary' ? 1 : 2);
  const placed = [...data.departments].sort((a, b) => rank(a.preference) - rank(b.preference) || a.name.localeCompare(b.name));
  const reviewStatuses = ['Under Review', 'Approved', 'Assigned'];

  const tabs: { id: string; title: string; content: ReactNode }[] = [
    {
      id: 'profile', title: 'Details', content: (
        <div className="space-y-8">
          <Data data={Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'id'))} />
          <div className="rounded-2xl bg-canvas p-5 ring-1 ring-line">
            <h3 className="font-semibold">Volunteer photo</h3>
            {photo === undefined && <button type="button" className={btnOutline + ' mt-3'} disabled={photoState === 'Loading photo…'} onClick={() => void loadPhoto()}>View photo</button>}
            {photoState && <p role="status" className="mt-2">{photoState}</p>}
            {photo === null && <p className="mt-2 text-muted">No photo was uploaded.</p>}
            {photo && <img className="mt-3 max-h-96 rounded-2xl" src={'data:image/jpeg;base64,' + photo} alt={`Photo of ${format(v.first_name)} ${format(v.last_name)}`} />}
          </div>
        </div>
      ),
    },
    { id: 'availability', title: 'Availability', content: <Data data={data.availability} /> },
    { id: 'skills', title: 'Skills', content: <Data data={data.skills} /> },
    ...placed.map((d) => {
      const answers = data.answers.filter((a) => a.department_id === d.department_id);
      return {
        id: 'dept-' + d.department_id, title: d.name, content: answers.length ? (
          <div className="space-y-4">
            {answers.map((a) => (
              <div key={a.question_id} className="border-b border-line pb-4">
                <h3 className="font-semibold">{a.question_label}</h3>
                <p className="mt-1">{format(a.answer_value.value) || '—'} {a.answer_value.other}</p>
                <small className="text-muted">Question version {a.question_version}</small>
              </div>
            ))}
          </div>
        ) : <p className="text-muted">No answers were submitted for this department.</p>,
      };
    }),
    ...(data.agreements ? [{ id: 'agreements', title: 'Agreements', content: <Data data={data.agreements} /> }] : []),
    {
      id: 'assignments', title: 'Assignments', content: (
        <div className="space-y-4">
          {!placed.length && <p className="text-muted">No departments selected or assigned.</p>}
          {placed.map((d) => (
            <ActionForm key={d.department_id} op="assignment" extra={{ id, department: d.department_id }} done={load} caption="Update">
              <Field name={`${d.name} · ${d.preference}`}><select name="value" className={input} defaultValue={d.assignment}>{opt(assignments)}</select></Field>
            </ActionForm>
          ))}
          {canReview && (
            <ActionForm op="assignment" extra={{ id, value: 'Assigned' }} done={load} caption="Assign department">
              <Field name="Assign to another department">
                <select required name="department" className={input}>
                  <option value="">Select department</option>
                  {departments.filter((d) => d.active && !data.departments.some((p) => p.department_id === d.id)).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </Field>
            </ActionForm>
          )}
        </div>
      ),
    },
    {
      id: 'notes', title: `Notes${data.notes.length ? ` (${data.notes.length})` : ''}`, content: (
        <div className="space-y-4">
          {data.notes.map((n) => (
            <article key={n.id} className="border-b border-line pb-4">
              <p className="whitespace-pre-wrap">{n.body}</p>
              <small className="text-muted">{date(n.created_at)} · {n.author_id}</small>
            </article>
          ))}
          <ActionForm op="note" extra={{ id }} done={load} caption="Add note">
            <Field name="Private note (admins only)"><textarea name="body" maxLength={3000} required rows={4} className={input} /></Field>
          </ActionForm>
        </div>
      ),
    },
    ...(superAdmin ? [{
      id: 'record', title: 'Archive / delete', content: (
        <div className="space-y-4">
          <ActionForm op={v.archived_at ? 'restore' : 'archive'} extra={{ id }} done={load} caption={v.archived_at ? 'Restore application' : 'Archive application'}>
            <p>{v.archived_at ? 'Return this record to the current applications list.' : 'Move this record out of current applications. It can be restored.'}</p>
          </ActionForm>
          {Boolean(v.archived_at) && (
            <ActionForm op="delete" extra={{ id }} done={() => go('')} caption="Permanently delete" tone="danger">
              <p>Permanent deletion is only allowed after the archive retention period.</p>
              <Check required>I confirm permanent deletion. This cannot be undone.</Check>
            </ActionForm>
          )}
        </div>
      ),
    }] : []),
  ];
  const current = tabs.find((t) => t.id === tab) ?? tabs[0];
  const select = (next: string) => { setTab(next); requestAnimationFrame(() => tabHeading.current?.focus()); };

  return (
    <>
      {back}
      <div className="mt-6 flex flex-wrap items-start justify-between gap-6">
        <div>
          <h1 className="text-4xl font-semibold">{format(v.first_name)} {format(v.last_name)}</h1>
          <p className="mt-2 text-muted">
            {format(v.reference)} · <span className="rounded-full bg-accent-50 px-2.5 py-1 text-sm font-semibold text-accent-800">{format(v.status)}</span>
            {Boolean(v.archived_at) && <span className="ml-2 rounded-full bg-gold-100 px-2.5 py-1 text-sm font-semibold text-gold-600">Archived</span>}
          </p>
        </div>
        {canReview && (
          <div className="w-full max-w-sm space-y-3">
            {v.status === 'New' && <ActionForm op="status" extra={{ id, value: 'Under Review' }} done={load} caption="Mark as under review" />}
            <ActionForm op="status" extra={{ id }} done={load} caption="Update status">
              <Field name="Application status">
                <select name="value" className={input} key={format(v.status)} defaultValue={format(v.status)}>
                  {!superAdmin && !reviewStatuses.includes(format(v.status)) && <option disabled>{format(v.status)}</option>}
                  {opt(superAdmin ? statuses : reviewStatuses)}
                </select>
              </Field>
            </ActionForm>
          </div>
        )}
      </div>

      <section className="card mt-8 p-6 sm:p-8" aria-labelledby="tab-heading">
        <nav aria-label="Application sections" className="-mx-2 flex gap-1 overflow-x-auto border-b border-line pb-3">
          {tabs.map((t) => (
            <button key={t.id} type="button" aria-current={t.id === current.id ? 'page' : undefined} onClick={() => select(t.id)}
              className="rounded-full px-4 py-2 text-sm font-semibold whitespace-nowrap text-muted hover:bg-canvas aria-[current=page]:bg-accent-700 aria-[current=page]:text-white">
              {t.title}
            </button>
          ))}
        </nav>
        <h2 id="tab-heading" ref={tabHeading} tabIndex={-1} className="mt-6 mb-5 text-2xl font-semibold">{current.title}</h2>
        <div key={current.id}>{current.content}</div>
      </section>
    </>
  );
}

// ---------- settings (super admin) ----------
function Configuration({ initial, reload }: { initial: Config; reload: () => void }) {
  const [tab, setTab] = useState('Departments');
  const s = initial.settings;
  const department = (d?: Department) => (
    <ActionForm op="department" extra={{ id: d?.id }} done={reload}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field name="Department name"><input className={input} name="name" defaultValue={d?.name} required /></Field>
        <Field name="Department lead"><input className={input} name="lead" defaultValue={d?.lead} required /></Field>
        <Field name="Description" className="sm:col-span-2"><textarea className={input} rows={3} name="description" defaultValue={d?.description} required /></Field>
        <Field name="Activities, one per line" className="sm:col-span-2"><textarea className={input} rows={4} name="activities" defaultValue={d?.activities.join('\n')} required /></Field>
        <Field name="Display order"><input className={input} name="display_order" type="number" defaultValue={d?.display_order ?? initial.departments.length + 1} required /></Field>
      </div>
      <Check name="active" defaultChecked={d?.active ?? true}>Active (shown on the application form)</Check>
    </ActionForm>
  );
  const question = (dept: number, q?: Config['questions'][number]) => (
    <ActionForm op="question" extra={{ id: q?.id, department_id: dept }} done={reload}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field name="Question" className="sm:col-span-2"><input className={input} name="label" defaultValue={q?.label} required /></Field>
        <Field name="Answer type"><select className={input} name="type" defaultValue={q?.type ?? 'short'}>{opt(questionTypes)}</select></Field>
        <Field name="Question order"><input className={input} name="position" type="number" defaultValue={q?.position ?? initial.questions.filter((x) => x.department_id === dept).length + 1} required /></Field>
        <Field name="Options, one per line" className="sm:col-span-2"><textarea className={input} rows={3} name="options" defaultValue={q?.options.join('\n')} /></Field>
      </div>
      <Check name="required" defaultChecked={q?.required}>Required</Check>
      <Check name="active" defaultChecked={q?.active ?? true}>Active</Check>
    </ActionForm>
  );
  const summary = 'cursor-pointer text-lg font-semibold';
  return (
    <>
      <h1 className="text-4xl font-semibold">Portal settings</h1>
      <nav aria-label="Settings sections" className="mt-6 flex flex-wrap gap-2">
        {['Departments', 'Form and privacy', 'Admin access'].map((t) => (
          <button key={t} type="button" aria-current={t === tab ? 'page' : undefined} onClick={() => setTab(t)}
            className="rounded-full px-4 py-2 text-sm font-semibold text-muted ring-1 ring-line hover:bg-white aria-[current=page]:bg-accent-700 aria-[current=page]:text-white aria-[current=page]:ring-accent-700">{t}</button>
        ))}
      </nav>
      <div className="mt-6 space-y-4">
        {tab === 'Departments' && (
          <>
            <details className="card p-5"><summary className={summary}>+ Add a department</summary><div className="mt-4">{department()}</div></details>
            {initial.departments.map((d) => (
              <details key={d.id} className="card p-5">
                <summary className={summary}>{d.name}{!d.active && <span className="ml-2 text-sm text-muted">(inactive)</span>}</summary>
                <div className="mt-4 space-y-4">
                  {department(d)}
                  <h3 className="pt-2 text-lg font-semibold">Application questions</h3>
                  <details className="rounded-2xl p-4 ring-1 ring-line"><summary className="cursor-pointer font-semibold">+ Add a question</summary><div className="mt-3">{question(d.id)}</div></details>
                  {initial.questions.filter((q) => q.department_id === d.id).map((q) => (
                    <details key={q.id} className="rounded-2xl p-4 ring-1 ring-line">
                      <summary className="cursor-pointer">{q.label} <span className="text-sm text-muted">· v{q.version}{!q.active && ' · inactive'}</span></summary>
                      <div className="mt-3">{question(d.id, q)}</div>
                    </details>
                  ))}
                </div>
              </details>
            ))}
          </>
        )}
        {tab === 'Form and privacy' && (
          <div className="card p-6">
            <p className="mb-4 text-muted">These values come from the old portal. The website's own pages read their text from the site's data file, not from here; the application form uses the privacy notice and the approval box.</p>
            <ActionForm op="settings" done={reload}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field name="Contact email"><input className={input} name="contact_email" type="email" defaultValue={s.contact_email} /></Field>
                <Field name="Contact phone"><input className={input} name="contact_phone" defaultValue={s.contact_phone} /></Field>
                <Field name="Address" className="sm:col-span-2"><textarea className={input} rows={2} name="address" defaultValue={s.address} /></Field>
                <Field name="Social links as a JSON object" className="sm:col-span-2"><textarea className={input + ' font-mono text-sm'} rows={3} name="social" defaultValue={JSON.stringify(s.social, null, 2)} /></Field>
                <Field name="About" className="sm:col-span-2"><textarea className={input} rows={3} name="about" defaultValue={s.about} /></Field>
                <Field name="Registration number"><input className={input} name="registration_number" defaultValue={s.registration_number} /></Field>
                <Field name="Archive retention days"><input className={input} name="retention_days" type="number" min="1" max="3650" defaultValue={s.retention_days} required /></Field>
                <Field name="Achievements" className="sm:col-span-2"><textarea className={input} rows={3} name="achievements" defaultValue={s.achievements} /></Field>
                <Field name="Impact statistics" className="sm:col-span-2"><textarea className={input} rows={3} name="impact" defaultValue={s.impact} /></Field>
                <Field name="Privacy notice" className="sm:col-span-2"><textarea className={input} rows={6} name="privacy_notice" defaultValue={s.privacy_notice} required /></Field>
              </div>
              <Check name="privacy_approved" defaultChecked={s.privacy_approved}>I approve this privacy notice for public registration</Check>
            </ActionForm>
          </div>
        )}
        {tab === 'Admin access' && (
          <div className="card space-y-6 p-6">
            <div>
              <h2 className="text-xl font-semibold">Current admins</h2>
              <ul className="mt-3 divide-y divide-line">
                {initial.admins.map((p) => (
                  <li key={p.user_id} className="py-2 text-sm">
                    <code className="break-all">{p.user_id}</code> · <strong>{roleNames[p.role] ?? p.role}</strong>
                    {p.department_id ? ` · ${initial.departments.find((d) => d.id === p.department_id)?.name ?? ''}` : ''}
                  </li>
                ))}
              </ul>
            </div>
            <ActionForm op="permissions" done={reload} caption="Save access">
              <p className="text-sm text-muted">First create the person's login in Supabase → Authentication → Users, then paste their user ID here.</p>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field name="Supabase user ID"><input className={input} name="user_id" required /></Field>
                <Field name="Permission">
                  <select className={input} name="role">
                    <option value="department_lead">Department lead</option><option value="application_admin">Application admin</option>
                    <option value="super_admin">Super admin</option><option value="remove">Remove access</option>
                  </select>
                </Field>
                <Field name="Department (for department leads)">
                  <select className={input} name="department_id"><option value="">None</option>{initial.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
                </Field>
              </div>
            </ActionForm>
          </div>
        )}
      </div>
    </>
  );
}

function Audit() {
  const [logs, setLogs] = useState<Record<string, unknown>[]>(), [error, setError] = useState(false);
  useEffect(() => { api<Record<string, unknown>[]>('audit').then(setLogs).catch(() => setError(true)); }, []);
  return (
    <>
      <h1 className="text-4xl font-semibold">Audit log</h1>
      <div className="mt-6 space-y-4">
        {error ? <Alert>{failure}</Alert> : logs?.length ? logs.map((l) => <article key={format(l.id)} className="card p-6"><Data data={l} /></article>)
          : <p className="text-muted">{logs ? 'No audit events yet.' : 'Loading audit events…'}</p>}
      </div>
    </>
  );
}

// ---------- shell ----------
export default function Admin() {
  const route = useRoute();
  const [checking, setChecking] = useState(true);
  const [profile, setProfile] = useState<Profile>(), [config, setConfig] = useState<Config>();
  const [departments, setDepartments] = useState<Department[]>([]), [configError, setConfigError] = useState(false);
  const superAdmin = profile?.role === 'super_admin';
  const canReview = superAdmin || profile?.role === 'application_admin';

  // Pick up a session from earlier in this browser tab.
  useEffect(() => {
    supabase.auth.getSession()
      .then(({ data }) => (data.session ? api<Profile>('profile').then(setProfile) : undefined))
      .catch(() => supabase.auth.signOut({ scope: 'local' }))
      .finally(() => setChecking(false));
  }, []);

  const reload = useCallback(() => {
    setConfigError(false);
    if (!profile) return;
    if (superAdmin) api<Config>('configuration').then((x) => { setConfig(x); setDepartments(x.departments); }).catch(() => setConfigError(true));
    else rpc<{ departments: Department[] }>('public_catalog').then((x) => setDepartments(x.departments.filter((d) => canReview || d.id === profile.department_id))).catch(() => setConfigError(true));
  }, [profile, superAdmin, canReview]);
  useEffect(reload, [reload]);

  async function logout() {
    setProfile(undefined); setConfig(undefined); setDepartments([]);
    await supabase.auth.signOut({ scope: 'local' });
    go('');
  }

  if (checking) return <p role="status" className="card p-10 text-center text-muted">Loading…</p>;
  if (!profile) return <Login onLogin={setProfile} />;

  const detail = route.match(/^volunteers\/([\w-]+)$/);
  const nav = 'rounded-full px-4 py-2 text-sm font-semibold hover:bg-white aria-[current=page]:bg-white aria-[current=page]:shadow-soft';
  const here = (r: string) => (route === r || (r === '' && detail) ? 'page' : undefined);

  let page: ReactNode;
  if (detail) page = <Detail key={detail[1]} id={detail[1]} superAdmin={superAdmin} canReview={canReview} departments={departments} />;
  else if (route === 'settings' && superAdmin) page = config ? <Configuration initial={config} reload={reload} /> : <p className="text-muted">Loading settings…</p>;
  else if (route === 'audit' && superAdmin) page = <Audit />;
  else page = <Dashboard superAdmin={superAdmin} canReview={canReview} canExport={profile.role !== 'application_admin'} departments={departments} />;

  return (
    <>
      <nav aria-label="Admin" className="mb-8 flex flex-wrap items-center gap-2 rounded-full bg-accent-50 p-1.5">
        <a className={nav} href="#/" aria-current={here('')}>Dashboard</a>
        {superAdmin && <a className={nav} href="#/settings" aria-current={here('settings')}>Settings</a>}
        {superAdmin && <a className={nav} href="#/audit" aria-current={here('audit')}>Audit log</a>}
        <span className="ml-auto hidden px-3 text-sm text-muted sm:inline">{roleNames[profile.role]}</span>
        <button type="button" className={nav} onClick={logout}>Sign out</button>
      </nav>
      {configError && <div className="mb-6"><Alert>{failure}</Alert></div>}
      {page}
    </>
  );
}
