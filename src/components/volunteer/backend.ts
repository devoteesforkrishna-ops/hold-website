import { portalConfig } from '../../config/portal';
import type { Department, Question, Settings } from '../../../supabase/functions/_shared/model';
import fallbackDepartments from '../../data/portal/departments.json';
import fallbackQuestions from '../../data/portal/questions.json';

export type Catalog = { departments: Department[]; questions: Question[]; settings: Settings | null; live: boolean };

/** The copy bundled with the site, used if the database can't be reached. Submissions stay closed with it. */
export const fallbackCatalog: Catalog = {
  departments: fallbackDepartments as Department[],
  questions: fallbackQuestions as Question[],
  settings: null,
  live: false,
};

/** Load departments, questions and the privacy notice from the database (public, read-only). */
export async function loadCatalog(): Promise<Catalog> {
  const res = await fetch(`${portalConfig.supabaseUrl}/rest/v1/rpc/public_catalog`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: portalConfig.publishableKey },
    body: '{}',
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error('catalog unavailable');
  const data = await res.json();
  return { departments: data.departments, questions: data.questions, settings: data.settings, live: true };
}

/** Send a finished application to the `submit` Edge Function. Returns the application reference. */
export async function submitApplication(body: unknown): Promise<string> {
  const res = await fetch(`${portalConfig.supabaseUrl}/functions/v1/submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: portalConfig.publishableKey },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  const result = await res.json().catch(() => ({}));
  if (!res.ok || typeof result.reference !== 'string') {
    throw new Error(result.message || 'We could not confirm your application. Please try again.');
  }
  return result.reference;
}
