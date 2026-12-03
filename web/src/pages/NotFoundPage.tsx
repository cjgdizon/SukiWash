import { Link } from 'react-router-dom';
import { PublicShell } from '@/components/suki/public-shell';
import { Button } from '@/components/ui/button';

export function NotFoundPage() {
  return (
    <PublicShell>
      <main className="mx-auto flex max-w-[520px] flex-col items-start justify-center px-5 py-24 space-y-4">
        <p className="font-mono text-[13px] text-ink-muted">404</p>
        <h1 className="font-display text-[32px] font-medium leading-tight tracking-[-0.02em]">
          Page not found
        </h1>
        <p className="text-[15px] text-ink-secondary">
          That link does not match a SukiWash page. Head back to the home page or check our active
          wash packages.
        </p>
        <div className="flex items-center gap-3 pt-2">
          <Link to="/">
            <Button variant="primary">Back to home</Button>
          </Link>
          <Link to="/catalog">
            <Button variant="secondary">View packages</Button>
          </Link>
        </div>
      </main>
    </PublicShell>
  );
}
