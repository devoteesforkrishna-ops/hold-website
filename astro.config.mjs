// @ts-check
import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  // The site's public address, used for canonical links and share previews.
  // Change this to the real domain once it's connected.
  site: 'https://hold-website.holdfoundation-dnd.workers.dev',
  // Build /about as about.html so Cloudflare serves /about directly, without a redirect to /about/.
  trailingSlash: 'never',
  build: {
    format: 'file',
  },
  vite: {
    plugins: [tailwindcss()],
  },
});
