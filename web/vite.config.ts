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

  if (!url || !anonKey) {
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
      }
    }
  }

  return { url, anonKey };
}

function resolveBraveBinary(): string | null {
  const candidates =
    process.platform === 'win32'
      ? [
          process.env.ProgramFiles &&
            path.join(process.env.ProgramFiles, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
          process.env['ProgramFiles(x86)'] &&
            path.join(process.env['ProgramFiles(x86)'], 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
          process.env.LocalAppData &&
            path.join(process.env.LocalAppData, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
        ]
      : process.platform === 'darwin'
        ? ['/Applications/Brave Browser.app/Contents/MacOS/Brave Browser']
        : ['/usr/bin/brave-browser', '/usr/bin/brave'];

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }
  return null;
}

export default defineConfig(({ command, mode }) => {
  const pub = resolvePublicSupabaseEnv(mode);

  if (command === 'serve' && !process.env.BROWSER) {
    const brave = resolveBraveBinary();
    if (brave) {
      process.env.BROWSER = brave;
    }
  }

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
    },
    server: {
      port: 5173,
      strictPort: false,
      open: !process.env.CI,
    },
  };
});
