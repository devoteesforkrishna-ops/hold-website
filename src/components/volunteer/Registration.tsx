// Volunteer & board officer application, ported from the original HOLD portal.
// Validation rules are shared with the server: supabase/functions/_shared/model.ts.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useForm, type FieldPath } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  applicationSchema,
  activeAnswers,
  answerError,
  agreements,
  boardRoles,
  skills,
  hours,
  days,
  schedules,
  modes,
  commitments,
  responsibilities,
  choices,
  type Application,
  type Question,
} from '../../../supabase/functions/_shared/model';
import { portalConfig } from '../../config/portal';
import { fallbackCatalog, loadCatalog, submitApplication, type Catalog } from './backend';
import { preparePhoto } from './photo';

const titles = [
  'Personal information',
  'Select departments',
  'Department questions',
  'Availability and commitment',
  'Skills and resources',
  'Volunteer agreement',
  'Review and submit',
];

const personal = [
  ['first_name', 'First name'],
  ['last_name', 'Last name'],
  ['email', 'Email address', 'email'],
  ['phone', 'Phone number', 'tel'],
  ['city', 'City'],
  ['state', 'State'],
  ['country', 'Country'],
  ['profession', 'Profession'],
  ['education', 'Educational background', 'long'],
  ['contact', 'Preferred contact method', 'select'],
  ['experience', 'Previous volunteer experience', 'long'],
  ['motivation', 'Motivation for joining HOLD Foundation', 'long'],
] as const;
const requiredPersonal = ['first_name', 'last_name', 'email', 'phone', 'city', 'country', 'contact'];

const availability = [
  ['hours', 'Available hours per month', hours],
  ['schedule', 'Weekday or weekend availability', schedules],
  ['mode', 'Volunteering preference', modes],
  ['commitment', 'Commitment', commitments],
  ['meetings', 'Attend team meetings', choices],
  ['orientation', 'Participate in volunteer orientation', choices],
  ['collaboration', 'Collaborate with other departments', choices],
  ['responsibility', 'Preferred responsibility level', responsibilities],
] as const;

const skillsText = [
  ['additional', 'Additional skills'],
  ['resources', 'Professional connections or resources'],
  ['projects', 'Proposed new projects'],
  ['comments', 'Additional comments'],
] as const;

const defaults: Application = {
  personal: { first_name: '', last_name: '', email: '', phone: '', city: '', state: '', country: '', profession: '', education: '', contact: '', experience: '', motivation: '' },
  selection: { departments: [], primary: 0, secondary: null, flexible: false, leadership: false },
  answers: {},
  availability: { hours: '', days: [], schedule: '', mode: '', commitment: '', start_date: '', meetings: '', orientation: '', collaboration: '', responsibility: '' },
  skills: { selected: [], additional: '', resources: '', projects: '', comments: '' },
  agreements: agreements.map(() => false),
  privacy_version: 0,
};

const toggle = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

// ---------- small presentational pieces ----------

const checkboxClass = 'mt-1 size-5 shrink-0 accent-[#04477f]';
const subcard = 'rounded-2xl border border-line bg-canvas p-5 sm:p-6';

function Check({ children, ...input }: React.InputHTMLAttributes<HTMLInputElement> & { children: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl px-1 py-1.5 text-base text-ink">
      <input className={checkboxClass} {...input} />
      <span>{children}</span>
    </label>
  );
}

function Options({ items, value, change, label }: { items: readonly string[]; value: string[]; change: (x: string[]) => void; label: string }) {
  return (
    <fieldset className="sm:col-span-2">
      <legend className="field-label">{label}</legend>
      <div className="grid gap-x-6 sm:grid-cols-2">
        {items.map((item) => (
          <Check key={item} type="checkbox" checked={value.includes(item)} onChange={() => change(toggle(value, item))}>
            {item}
          </Check>
        ))}
      </div>
    </fieldset>
  );
}

function Review({ entries }: { entries: [string, unknown][] }) {
  const show = (x: unknown) => (Array.isArray(x) ? x.join(', ') : typeof x === 'boolean' ? (x ? 'Yes' : 'No') : String(x ?? ''));
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {entries.map(([label, x]) => (
        <div key={label}>
          <dt className="text-sm font-semibold text-muted">{label}</dt>
          <dd className="text-base whitespace-pre-line text-ink">{show(x) || '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

type TurnstileApi = { render: (el: HTMLElement, options: Record<string, unknown>) => string; remove: (id: string) => void };
let turnstileScript: Promise<void> | undefined;

function Turnstile({ onToken, attempt }: { onToken: (token: string) => void; attempt: number }) {
  const root = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    let widget: string | undefined;
    const host = window as Window & { turnstile?: TurnstileApi };
    turnstileScript ??= new Promise<void>((resolve, reject) => {
      const el = document.createElement('script');
      el.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      el.async = true;
      el.onload = () => resolve();
      el.onerror = () => {
        turnstileScript = undefined;
        el.remove();
        reject();
      };
      document.head.append(el);
    });
    turnstileScript
      .then(() => {
        if (live && root.current && host.turnstile)
          widget = host.turnstile.render(root.current, {
            sitekey: portalConfig.turnstileSiteKey,
            action: 'volunteer_apply',
            callback: onToken,
            'expired-callback': () => onToken(''),
            'error-callback': () => onToken(''),
          });
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
      if (widget !== undefined) host.turnstile?.remove(widget);
    };
  }, [onToken, attempt]);
  return (
    <div className="mt-6">
      <div ref={root} />
      {failed && (
        <p role="alert" className="mt-2 text-base text-red-800">
          Verification could not load. Reload the page or check your network connection.
        </p>
      )}
    </div>
  );
}

// ---------- the form ----------

export default function Registration() {
  const params = useRef(new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search)).current;
  const isBoardTrack = params.get('track') === 'board';

  const [data, setData] = useState<Catalog>(fallbackCatalog);
  const [loading, setLoading] = useState(true);
  const [step, setStep] = useState(0);
  const [error, setError] = useState('');
  const [reference, setReference] = useState('');
  const [token, setToken] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [boardInterest, setBoardInterest] = useState(isBoardTrack);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const request = useRef(crypto.randomUUID());
  const inflight = useRef(false);
  const initial = useRef(false);

  const form = useForm<Application>({ resolver: zodResolver(applicationSchema), defaultValues: defaults });
  const value = form.watch();

  useEffect(() => {
    loadCatalog()
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const settings = data.settings;
  const configured = Boolean(data.live && settings?.privacy_approved && settings.contact_email && settings.privacy_notice);
  const onLiveSite = typeof window !== 'undefined' && window.location.origin === portalConfig.liveOrigin;
  const canSubmit = configured && portalConfig.live && onLiveSite;

  const selected = data.departments.filter((d) => value.selection.departments.includes(d.id));
  const qs = data.questions.filter((q) => value.selection.departments.includes(q.department_id));

  useEffect(() => {
    if (settings) form.setValue('privacy_version', settings.privacy_version);
  }, [settings, form]);

  useEffect(() => {
    const id = Number(params.get('department'));
    if (!initial.current && data.departments.some((d) => d.id === id)) {
      initial.current = true;
      form.setValue('selection.departments', [id]);
      form.setValue('selection.primary', id);
    }
  }, [params, data.departments, form]);

  const onToken = useCallback((t: string) => setToken(t), []);

  function go(next: number) {
    setError('');
    setToken('');
    setStep(next);
    requestAnimationFrame(() => {
      heading.current?.focus();
      heading.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  async function choosePhoto(file: File) {
    setPhotoBusy(true);
    setPhotoError('');
    try {
      form.setValue('photo', await preparePhoto(file));
    } catch (e) {
      setPhotoError(e instanceof Error ? e.message : 'Choose another photo or continue without one.');
    } finally {
      setPhotoBusy(false);
    }
  }

  async function advance() {
    setError('');
    const paths: Partial<Record<number, FieldPath<Application>>> = { 0: 'personal', 1: 'selection', 3: 'availability', 4: 'skills', 5: 'agreements' };
    if (step === 1 && boardInterest && !value.selection.board_role) {
      setError('Choose the board officer role you are applying for.');
      return;
    }
    const path = paths[step];
    if (path && !(await form.trigger(path, { shouldFocus: true }))) {
      setError(
        step === 5
          ? 'Acknowledge each agreement to continue.'
          : step === 1
            ? 'Select a board officer role or choose at least one department and a primary preference.'
            : 'Check the required fields and try again.',
      );
      return;
    }
    const invalid = step === 2 ? qs.find((q) => answerError(q, value.answers[q.id])) : undefined;
    if (invalid) {
      setError(`${invalid.label} ${answerError(invalid, value.answers[invalid.id])}`);
      return;
    }
    go(step + 1);
  }

  async function submit() {
    if (inflight.current || !canSubmit || !token) return;
    const all = form.getValues();
    const payload = applicationSchema.safeParse({ ...all, answers: activeAnswers(all.answers, data.questions, all.selection.departments) });
    if (!payload.success) {
      setError('Check the application details before submitting.');
      return;
    }
    inflight.current = true;
    setBusy(true);
    setError('');
    try {
      setReference(await submitApplication({ application: payload.data, token, request_id: request.current }));
      form.reset();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      setError(e instanceof Error && e.name === 'Error' ? e.message : 'We could not confirm your application. Please check your connection and try again.');
      setToken('');
      setAttempt((x) => x + 1);
    } finally {
      inflight.current = false;
      setBusy(false);
    }
  }

  function field(name: FieldPath<Application>, label: string, type = 'text', options?: readonly string[], required = false) {
    const state = form.getFieldState(name, form.formState);
    const id = `f-${name.replaceAll('.', '-')}`;
    const wide = type === 'long';
    return (
      <div key={name} className={wide ? 'sm:col-span-2' : ''}>
        <label htmlFor={id} className="field-label">
          {label}
          {required && <span className="text-accent-700"> *</span>}
        </label>
        {options ? (
          <select id={id} className="field-input" {...form.register(name)} aria-invalid={state.invalid} aria-required={required}>
            <option value="">Select an option</option>
            {options.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        ) : wide ? (
          <textarea id={id} rows={3} maxLength={2000} className="field-input" {...form.register(name)} aria-invalid={state.invalid} />
        ) : (
          <input id={id} type={type} className="field-input" {...form.register(name)} aria-invalid={state.invalid} aria-required={required} />
        )}
        {state.error && (
          <p className="mt-1.5 text-sm font-medium text-red-800">{typeof state.error.message === 'string' ? state.error.message : 'Check this field.'}</p>
        )}
      </div>
    );
  }

  function question(q: Question) {
    const answer = value.answers[q.id];
    const v = answer?.value;
    const update = (next: string | string[], other?: string) => form.setValue(`answers.${q.id}`, { version: q.version, value: next, other });
    const opts = q.type === 'choice' ? choices : q.options;
    const label = (
      <>
        {q.label}
        {q.required && <span className="text-accent-700"> *</span>}
      </>
    );
    const id = `q-${q.id}`;
    const hasOther = v === 'Other' || (Array.isArray(v) && v.includes('Other'));
    return (
      <div key={q.id} className="py-3">
        {q.type === 'multi' ? (
          <Options label={q.label + (q.required ? ' *' : '')} items={opts} value={Array.isArray(v) ? v : []} change={(next) => update(next, next.includes('Other') ? answer?.other : undefined)} />
        ) : ['radio', 'choice'].includes(q.type) ? (
          <fieldset>
            <legend className="field-label">{label}</legend>
            <div className={q.type === 'choice' ? 'flex flex-wrap gap-x-6' : 'grid gap-x-6 sm:grid-cols-2'}>
              {opts.map((o) => (
                <Check key={o} type="radio" name={id} checked={v === o} onChange={() => update(o, o === 'Other' ? answer?.other : undefined)}>
                  {o}
                </Check>
              ))}
            </div>
          </fieldset>
        ) : (
          <>
            <label htmlFor={id} className="field-label">
              {label}
            </label>
            {q.type === 'select' ? (
              <select id={id} className="field-input" value={String(v ?? '')} onChange={(e) => update(e.target.value)}>
                <option value="">Select an option</option>
                {opts.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            ) : q.type === 'long' ? (
              <textarea id={id} rows={3} maxLength={2000} className="field-input" value={String(v ?? '')} onChange={(e) => update(e.target.value)} />
            ) : (
              <input
                id={id}
                className="field-input"
                type={q.type === 'phone' ? 'tel' : q.type === 'short' ? 'text' : q.type}
                maxLength={q.type === 'short' ? 120 : 500}
                value={String(v ?? '')}
                onChange={(e) => update(e.target.value)}
              />
            )}
          </>
        )}
        {hasOther && (
          <div className="mt-3">
            <label htmlFor={`${id}-other`} className="field-label">
              Other details (optional)
            </label>
            <input id={`${id}-other`} className="field-input" maxLength={500} value={answer?.other ?? ''} onChange={(e) => update(v as string | string[], e.target.value)} />
          </div>
        )}
      </div>
    );
  }

  const photoPreview = value.photo ? (
    <img className="mt-4 size-32 rounded-2xl object-cover shadow-soft" src={`data:image/jpeg;base64,${value.photo}`} alt="Your selected volunteer photo" />
  ) : null;

  // ---------- success ----------
  if (reference) {
    return (
      <div className="card p-8 sm:p-12" role="status">
        <p className="eyebrow">Application received</p>
        <h2 className="mt-3 text-4xl font-semibold">Thank you for offering your seva</h2>
        <p className="mt-6 text-lg">
          Your application reference is <strong className="text-accent-800">{reference}</strong>. Please keep it for your records.
        </p>
        <p className="mt-4 text-muted">
          Thank you for your interest in serving with HOLD Foundation! We sincerely appreciate your willingness to contribute your time, skills and passion.
          Our team will review your application and contact you regarding suitable volunteer opportunities. Together, through Love, Devotion and Service, we can
          create a meaningful impact.
        </p>
        <a href="/" className="btn btn-donate mt-8">
          Return home
        </a>
      </div>
    );
  }

  // ---------- the steps ----------
  return (
    <div>
      {!canSubmit && !loading && (
        <div className="mb-6 rounded-2xl border-2 border-dashed border-gold-600 bg-gold-100 px-5 py-4 text-base text-ink" role="status">
          {!portalConfig.live || !onLiveSite ? (
            <>
              <strong>Preview.</strong> You can try every step, but this form isn&rsquo;t accepting applications yet.{' '}
              <a className="font-semibold text-accent-700 underline underline-offset-4" href={`${portalConfig.oldPortal}/register${window.location.search}`}>
                Apply on our current volunteer portal
              </a>
              .
            </>
          ) : (
            <>
              Online applications are paused right now. Please email{' '}
              <a className="font-semibold text-accent-700 underline underline-offset-4" href="mailto:holdfoundation.dnd@gmail.com">
                holdfoundation.dnd@gmail.com
              </a>{' '}
              to volunteer.
            </>
          )}
        </div>
      )}

      <form
        className="card p-6 sm:p-10"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void (step === 6 ? submit() : advance());
        }}
      >
        <div className="flex items-center justify-between gap-4 text-sm font-semibold text-muted">
          <span>
            Step {step + 1} of {titles.length}
          </span>
          {loading && <span role="status">Loading the latest questions…</span>}
        </div>
        <div
          className="mt-3 h-2 overflow-hidden rounded-full bg-stone-100"
          role="progressbar"
          aria-label="Application progress"
          aria-valuemin={1}
          aria-valuemax={titles.length}
          aria-valuenow={step + 1}
        >
          <div className="h-full rounded-full bg-teal-brand transition-[width] duration-300" style={{ width: `${((step + 1) / titles.length) * 100}%` }} />
        </div>

        <h2 ref={heading} tabIndex={-1} className="mt-8 scroll-mt-28 text-3xl font-semibold focus:outline-none">
          {titles[step]}
        </h2>

        <div className="mt-6">
          {step === 0 && (
            <>
              <p className="mb-6 text-base text-muted">
                Fields marked <span className="text-accent-700">*</span> are required.
              </p>
              <div className="grid gap-5 sm:grid-cols-2">
                {personal.map(([name, label, type]) =>
                  field(`personal.${name}`, label, type ?? 'text', type === 'select' ? ['Email', 'Phone'] : undefined, requiredPersonal.includes(name)),
                )}
              </div>
              <div className={`${subcard} mt-8`}>
                <label htmlFor="photo" className="field-label">
                  Upload volunteer photo (optional)
                </label>
                <input
                  id="photo"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  aria-describedby="photo-help"
                  disabled={photoBusy}
                  className="block w-full text-base file:mr-4 file:rounded-full file:border-0 file:bg-accent-50 file:px-5 file:py-2.5 file:font-semibold file:text-accent-800 hover:file:bg-accent-100"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) void choosePhoto(file);
                  }}
                />
                <p id="photo-help" className="mt-2 text-sm text-muted">
                  JPEG, PNG or WebP up to 12 MB. We resize it before upload. Authorized administrators can view it when reviewing your application.
                </p>
                {photoBusy && <p role="status">Preparing photo…</p>}
                {photoError && (
                  <p role="alert" className="mt-2 text-base text-red-800">
                    {photoError}
                  </p>
                )}
                {photoPreview}
                {value.photo && (
                  <button
                    className="mt-3 font-semibold text-accent-700 underline-offset-4 hover:underline"
                    type="button"
                    disabled={photoBusy}
                    onClick={() => {
                      form.setValue('photo', undefined);
                      setPhotoError('');
                    }}
                  >
                    Remove photo
                  </button>
                )}
              </div>
            </>
          )}

          {step === 1 && (
            <div className="space-y-8">
              <div className={subcard}>
                <Check
                  type="checkbox"
                  checked={boardInterest}
                  onChange={(e) => {
                    setBoardInterest(e.target.checked);
                    if (!e.target.checked) form.setValue('selection.board_role', undefined);
                  }}
                >
                  <strong>I’m applying for a board officer role</strong>
                </Check>
                {boardInterest && (
                  <div className="mt-4">
                    <label htmlFor="board-role" className="field-label">
                      Board officer role <span className="text-accent-700">*</span>
                    </label>
                    <select
                      id="board-role"
                      className="field-input"
                      value={value.selection.board_role ?? ''}
                      onChange={(e) => form.setValue('selection.board_role', boardRoles.find((role) => role === e.target.value))}
                    >
                      <option value="">Choose a role</option>
                      {boardRoles.map((role) => (
                        <option key={role}>{role}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <fieldset>
                <legend className="field-label">Departments you’d like to serve in{!boardInterest && <span className="text-accent-700"> *</span>}</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  {data.departments.map((d) => {
                    const on = value.selection.departments.includes(d.id);
                    return (
                      <label
                        key={d.id}
                        className={`flex cursor-pointer items-start gap-3 rounded-2xl border-2 p-4 transition-colors ${on ? 'border-accent-700 bg-accent-50' : 'border-line bg-white hover:border-accent-200'}`}
                      >
                        <input
                          type="checkbox"
                          className={checkboxClass}
                          checked={on}
                          onChange={() => {
                            const picked = toggle(value.selection.departments, d.id);
                            form.setValue('selection.departments', picked);
                            if (!picked.includes(value.selection.primary)) form.setValue('selection.primary', picked[0] ?? 0);
                            const sec = value.selection.secondary;
                            if (sec !== null && (!picked.includes(sec) || sec === (picked.includes(value.selection.primary) ? value.selection.primary : (picked[0] ?? 0))))
                              form.setValue('selection.secondary', null);
                          }}
                        />
                        <span>
                          <span className="block font-semibold text-ink">{d.name}</span>
                          <span className="block text-sm text-muted">{d.description}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <div className="grid gap-5 sm:grid-cols-2">
                <div>
                  <label htmlFor="primary" className="field-label">
                    Primary department{selected.length > 0 && <span className="text-accent-700"> *</span>}
                  </label>
                  <select
                    id="primary"
                    className="field-input"
                    value={value.selection.primary}
                    disabled={!selected.length}
                    onChange={(e) => {
                      const id = +e.target.value;
                      form.setValue('selection.primary', id);
                      if (id === value.selection.secondary) form.setValue('selection.secondary', null);
                    }}
                  >
                    <option value={0}>Select primary department</option>
                    {selected.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="secondary" className="field-label">
                    Secondary preference
                  </label>
                  <select
                    id="secondary"
                    className="field-input"
                    value={value.selection.secondary ?? ''}
                    disabled={selected.length < 2}
                    onChange={(e) => form.setValue('selection.secondary', +e.target.value || null)}
                  >
                    <option value="">None</option>
                    {selected
                      .filter((d) => d.id !== value.selection.primary)
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div>
                <Check type="checkbox" {...form.register('selection.flexible')}>
                  I can serve wherever needed
                </Check>
                <Check type="checkbox" {...form.register('selection.leadership')}>
                  I am interested in leadership opportunities
                </Check>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              {selected.length === 0 && <p className="text-muted">There are no department questions for a board officer application. Continue to the next step.</p>}
              {selected.map((d) => (
                <section key={d.id} className={subcard} aria-labelledby={`dq-${d.id}`}>
                  <h3 id={`dq-${d.id}`} className="font-sans text-xl font-semibold text-accent-800">
                    {d.name}
                  </h3>
                  <div className="mt-2 divide-y divide-line">{qs.filter((q) => q.department_id === d.id).map(question)}</div>
                </section>
              ))}
            </div>
          )}

          {step === 3 && (
            <div className="grid gap-5 sm:grid-cols-2">
              {availability.map(([name, label, opts]) => field(`availability.${name}`, label, 'select', opts, true))}
              {field('availability.start_date', 'Preferred start date', 'date')}
              <Options label="Available days" items={days} value={value.availability.days} change={(x) => form.setValue('availability.days', x)} />
            </div>
          )}

          {step === 4 && (
            <div className="grid gap-5 sm:grid-cols-2">
              <Options label="Skills" items={skills} value={value.skills.selected} change={(x) => form.setValue('skills.selected', x)} />
              {skillsText.map(([name, label]) => field(`skills.${name}`, label, 'long'))}
            </div>
          )}

          {step === 5 && (
            <div className="space-y-6">
              <div className={subcard}>
                <h3 className="font-sans text-lg font-semibold">Privacy notice</h3>
                <p className="mt-2 text-base text-muted">{settings?.privacy_notice || 'An approved privacy notice will be published before applications open.'}</p>
                <p className="mt-2 text-base text-muted">
                  If you upload a photo, HOLD Foundation stores it with your application for authorized administrators to view during review.
                </p>
                {settings?.contact_email && (
                  <p className="mt-2 text-base text-muted">
                    For removal requests, email{' '}
                    <a className="font-semibold text-accent-700 underline-offset-4 hover:underline" href={`mailto:${settings.contact_email}`}>
                      {settings.contact_email}
                    </a>
                    .
                  </p>
                )}
              </div>
              <fieldset>
                <legend className="field-label">
                  Please confirm each statement <span className="text-accent-700">*</span>
                </legend>
                {agreements.map((a, i) => (
                  <Check key={a} type="checkbox" checked={value.agreements[i]} onChange={(e) => form.setValue(`agreements.${i}`, e.target.checked)}>
                    {a}
                  </Check>
                ))}
              </fieldset>
            </div>
          )}

          {step === 6 && (
            <div className="space-y-4">
              {[
                <>
                  <Review entries={personal.map(([n, label]) => [label, value.personal[n]])} />
                  {photoPreview}
                </>,
                <Review
                  entries={[
                    ['Board officer role', value.selection.board_role],
                    ['Selected departments', selected.map((d) => d.name)],
                    ['Primary department', selected.find((d) => d.id === value.selection.primary)?.name],
                    ['Secondary department', selected.find((d) => d.id === value.selection.secondary)?.name],
                    ['Can serve wherever needed', value.selection.flexible],
                    ['Interested in leadership', value.selection.leadership],
                  ]}
                />,
                <>
                  {selected.length === 0 && <p className="text-muted">None</p>}
                  {selected.map((d) => (
                    <div key={d.id} className="mb-4">
                      <h4 className="mb-2 font-sans font-semibold text-accent-800">{d.name}</h4>
                      <Review
                        entries={qs
                          .filter((q) => q.department_id === d.id)
                          .map((q) => {
                            const a = value.answers[q.id];
                            const shown = Array.isArray(a?.value) ? a.value.join(', ') : (a?.value ?? '');
                            return [q.label, [shown, a?.other].filter(Boolean).join(' — ')];
                          })}
                      />
                    </div>
                  ))}
                </>,
                <Review
                  entries={[
                    ...availability.map(([n, label]): [string, unknown] => [label, value.availability[n]]),
                    ['Available days', value.availability.days],
                    ['Preferred start date', value.availability.start_date],
                  ]}
                />,
                <Review entries={[['Skills', value.skills.selected], ...skillsText.map(([n, label]): [string, unknown] => [label, value.skills[n]])]} />,
                <Review entries={agreements.map((a, i) => [a, value.agreements[i]])} />,
              ].map((part, i) => (
                <details key={i} className={subcard} open>
                  <summary className="cursor-pointer text-lg font-semibold text-ink">{titles[i]}</summary>
                  <div className="mt-4">{part}</div>
                  <button type="button" className="mt-4 font-semibold text-accent-700 underline-offset-4 hover:underline" disabled={busy} onClick={() => go(i)}>
                    Edit {titles[i].toLowerCase()}
                  </button>
                </details>
              ))}
              {canSubmit && <Turnstile onToken={onToken} attempt={attempt} />}
            </div>
          )}
        </div>

        {error && (
          <div role="alert" className="mt-6 rounded-2xl bg-red-50 px-4 py-3 text-base text-red-800">
            {error}
          </div>
        )}

        <div className="mt-8 flex items-center justify-between gap-4 border-t border-line pt-6">
          {step > 0 ? (
            <button className="btn btn-outline" type="button" disabled={busy} onClick={() => go(step - 1)}>
              Back
            </button>
          ) : (
            <span />
          )}
          <button className="btn btn-donate disabled:cursor-not-allowed disabled:opacity-50" type="submit" disabled={photoBusy || (step === 6 && (!canSubmit || !token || busy))}>
            {step === 6 ? (busy ? 'Submitting…' : 'Submit application') : 'Next'}
          </button>
        </div>
      </form>
    </div>
  );
}
