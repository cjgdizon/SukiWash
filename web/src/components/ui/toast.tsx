import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { cn } from '@/lib/utils';

type ToastTone = 'default' | 'positive' | 'negative';

interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
}

interface ToastContextValue {
  pushToast: (opts: { title: string; description?: string; tone?: ToastTone }) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    ({ title, description, tone = 'default' }: { title: string; description?: string; tone?: ToastTone }) => {
      const id = crypto.randomUUID();
      setItems((prev) => [...prev.slice(-3), { id, title, description, tone }]);
      window.setTimeout(() => {
        setItems((prev) => prev.filter((item) => item.id !== id));
      }, 4500);
    },
    [],
  );

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      {/* Positioned bottom-left so it never overlaps the bottom-right chatbot trigger */}
      <div
        aria-live="polite"
        className="pointer-events-none fixed bottom-5 left-5 z-50 flex w-[min(360px,calc(100vw-40px))] flex-col gap-2"
      >
        {items.map((item) => {
          const Icon =
            item.tone === 'positive'
              ? CheckCircle2
              : item.tone === 'negative'
                ? AlertCircle
                : Info;
          const iconTone =
            item.tone === 'positive'
              ? 'text-positive'
              : item.tone === 'negative'
                ? 'text-negative'
                : 'text-accent';

          return (
            <div
              key={item.id}
              role="status"
              className={cn(
                'pointer-events-auto flex items-start gap-3 rounded-[12px] border border-hairline bg-surface p-3.5',
                'shadow-[var(--shadow-float)] text-ink',
              )}
            >
              <Icon className={cn('mt-0.5 size-4 shrink-0 stroke-[1.5]', iconTone)} />
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-medium leading-snug">{item.title}</p>
                {item.description && (
                  <p className="mt-0.5 text-[13px] text-ink-secondary">{item.description}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismiss(item.id)}
                className="rounded-[6px] p-1 text-ink-muted hover:bg-raised hover:text-ink transition-colors duration-150"
                aria-label="Dismiss notification"
              >
                <X className="size-4 stroke-[1.5]" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
