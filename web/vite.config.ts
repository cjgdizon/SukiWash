import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Safely resolves ONLY the two public Supabase keys (URL + anon key).
 * Reads web/.env* first, then falls back to the repo root .env.local so devs
 * do not have to duplicate keys. Never exposes SUPABASE_SERVICE_ROLE_KEY or
 * any other server secret to the browser bundle.
 */
function resolvePublicSupabaseEnv(mode: string) {
  const webEnv = loadEnv(mode, __dirname, 'VITE_');
  let url = webEnv.VITE_SUPABASE_URL ?? '';
  let anonKey = webEnv.VITE_SUPABASE_ANON_KEY ?? '';
  let turnstileSiteKey = webEnv.VITE_TURNSTILE_SITE_KEY ?? '';

  if (!url || !anonKey || !turnstileSiteKey) {
    const rootEnvLocal = path.resolve(__dirname, '..', '.env.local');
    if (fs.existsSync(rootEnvLocal)) {
      const content = fs.readFileSync(rootEnvLocal, 'utf8');
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIdx = line.indexOf('=');
        if (eqIdx === -1) continue;
        const key = line.slice(0, eqIdx).trim();
        const val = line.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
        if (!url && (key === 'VITE_SUPABASE_URL' || key === 'SUPABASE_URL')) {
          url = val;
        }
        if (!anonKey && (key === 'VITE_SUPABASE_ANON_KEY' || key === 'SUPABASE_ANON_KEY')) {
          anonKey = val;
        }
        if (
          !turnstileSiteKey &&
          (key === 'VITE_TURNSTILE_SITE_KEY' || key === 'TURNSTILE_SITE_KEY')
        ) {
          turnstileSiteKey = val;
        }
      }
    }
  }

  return { url, anonKey, turnstileSiteKey };
}

export default defineConfig(({ mode }) => {
  const pub = resolvePublicSupabaseEnv(mode);

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(pub.url),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(pub.anonKey),
      'import.meta.env.VITE_TURNSTILE_SITE_KEY': JSON.stringify(pub.turnstileSiteKey),
    },
    server: {
      port: 5173,
      strictPort: false,
      open: !process.env.CI,
    },
  };
});
