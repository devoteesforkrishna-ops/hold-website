# HOLD — Home of Love and Devotion website

A nonprofit site built with [Astro](https://astro.build) and [Tailwind CSS v4](https://tailwindcss.com).

## Run it

Requires Node.js 18.20+ (20 or 22 LTS recommended).

```bash
npm install
npm run dev      # http://localhost:4321
npm run build    # static site in dist/
npm run preview  # serve the built site
```

## Pages

| Route | File |
|---|---|
| `/` | `src/pages/index.astro`: hero, impact stats, featured projects, testimonial |
| `/about` | `src/pages/about.astro` |
| `/donate` | `src/pages/donate.astro` |
| `/where-your-money-goes` | `src/pages/where-your-money-goes.astro`: animated totals, donut chart, project cards |
| `/contact` | `src/pages/contact.astro` |

## Editing content and numbers

**Every number on the site comes from `src/data/impact.json`**: totals, spending categories (donut chart), projects (amounts, goals, photos), testimonials, giving tiers, and organization details. Derived figures such as "% to programs" are calculated in `src/lib/data.ts`. Change the JSON and the whole site updates.

- Categories with `"program": false` count as overhead in the "% to programs" figure.
- Projects with `"featured": true` appear on the home page.
- Category colors use a colorblind-checked palette. Keep them in that order when you add categories.

## Design

- Accent color and fonts are set in `src/styles/global.css` under `@theme` (`--color-accent-*`). Change it in one place.
- Fonts are Inter (body) and Fraunces (headings), self-hosted through Fontsource.
- Photos: real event photos live in `public/images/events/`. Two projects still use Unsplash stock images (with a Picsum fallback in `Photo.astro`); replace them with your own.
- Logo masters are in `brand/`. Never keep files you want to save in `dist/`: every build deletes it.

## Before going live

- [ ] Replace every value marked PLACEHOLDER in `src/data/impact.json` (totals, spending split, project amounts, testimonial, giving examples), or hide those sections.
- [ ] Confirm the name Zelle shows for holdfoundation.dnd@gmail.com and set `org.zelle.recipientName` to match.
- [ ] Add `org.ein` once HOLD has IRS 501(c)(3) status. Until then the site does not call donations tax-deductible.
- [x] Live at https://holdfoundation.org (Cloudflare Worker `hold-website`, auto-deploys on every push to `main`).
- [ ] Connect the contact form to a form backend (Formspree, Netlify Forms, …). See the `TODO` in `src/pages/contact.astro`.
- [ ] Link the real annual report on the Where Your Money Goes page.

## Related project

The volunteer sign-up portal is a separate app: https://github.com/devoteesforkrishna-ops/hold-foundation-volunteer. This site links to it for "Join this team" and board applications (`org.volunteerPortal` in the data file).
