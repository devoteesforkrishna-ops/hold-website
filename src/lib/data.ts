// Single source of truth: every number on the site comes from src/data/impact.json.
import data from '../data/impact.json';

export const site = data;
export const {
  org,
  totals,
  categories,
  projects,
  testimonials,
  givingImpact,
  images,
  fiscalYear,
  inspiration,
  values,
  departments,
  boardRoles,
  whyVolunteer,
  gallery,
} = data;

export const portal = (path = '') => org.volunteerPortal + path;

export type Project = (typeof projects)[number];
export type Category = (typeof categories)[number];

export const totalSpent = categories.reduce((sum, c) => sum + c.amount, 0);
export const programSpent = categories.filter((c) => c.program).reduce((sum, c) => sum + c.amount, 0);
/** Share of spending that goes directly to programs, 0–100, one decimal. */
export const programPercent = Math.round((programSpent / totalSpent) * 1000) / 10;

export const categoryById = Object.fromEntries(categories.map((c) => [c.id, c])) as Record<string, Category>;
export const featuredProjects = projects.filter((p) => p.featured);

export const usd = (n: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n);

export const usdCompact = (n: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(n);

export const num = (n: number) => new Intl.NumberFormat('en-US').format(n);

/** Fallback image if a stock photo URL ever fails to load. */
export const fallbackImage = (seed: string, w = 1200, h = 800) => `https://picsum.photos/seed/${seed}/${w}/${h}`;

/** The page's clean path: "/about.html" or "/about/" → "/about", "/index.html" → "/". */
export const cleanPath = (pathname: string) => pathname.replace(/\.html$/, '').replace(/\/index$/, '/').replace(/(.)\/$/, '$1') || '/';
