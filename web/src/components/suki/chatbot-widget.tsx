import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Loader2, MessageCircle, Send, X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useCatalog } from '@/hooks/use-catalog';
import { queryChatbotEdge, requireSupabase } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { matchOfflineFaq } from '@/lib/chatbot-faq';
import type { JobTrackerRow } from '@/lib/types';
import { cn } from '@/lib/utils';

interface ChatMessage {
  id: string;
  sender: 'bot' | 'user';
  text: string;
  source?: 'offline' | 'live' | 'fallback';
  links?: Array<{ label: string; to: string }>;
}

const QUICK_REPLIES = [
  'Prices for my car',
  'Opening hours',
  'How booking works',
  'Cancel or reschedule',
  "Where's my car?",
];

const WELCOME_MESSAGE: ChatMessage = {
  id: 'welcome',
  sender: 'bot',
  text: 'Ask about wash packages, prices by vehicle type, shop hours, booking rules, or your current wash.',
  source: 'offline',
};

export function ChatbotWidget() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME_MESSAGE]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const { data: catalog } = useCatalog();
  const { user, role } = useAuth();

  useEffect(() => {
    setMessages([WELCOME_MESSAGE]);
    setInput('');
    setOpen(false);
  }, [user?.id]);

  const { data: trackerRows } = useQuery({
    queryKey: ['chatbot-tracker', user?.id],
    enabled: open && role === 'customer',
    queryFn: async () => {
      const client = requireSupabase();
      const { data } = await client.rpc('get_my_job_tracker');
      return (data ?? []) as JobTrackerRow[];
    },
    staleTime: 15_000,
  });

  const activeTracker =
    trackerRows?.find((row) => row.status !== 'completed') ?? trackerRows?.[0] ?? null;

  useEffect(() => {
    if (!open) return;
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, open, sending]);

  const askQuestion = async (raw: string) => {
    const question = raw.trim();
    if (!question || sending) return;

    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      sender: 'user',
      text: question,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');

    // 1. Instant offline FAQ check first
    const offline = matchOfflineFaq({
      question,
      catalog,
      isSignedIn: Boolean(user),
      activeTracker,
    });

    if (offline) {
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          sender: 'bot',
          text: offline.reply,
          source: 'offline',
          links: offline.links,
        },
      ]);
      return;
    }

    // 2. Fallback to live chatbot-query Edge Function
    setSending(true);
    try {
      const res = await queryChatbotEdge(question);
      const links: Array<{ label: string; to: string }> = [];
      if (res.links?.catalog) links.push({ label: 'Service catalog', to: res.links.catalog });
      if (res.links?.bookings) links.push({ label: 'My bookings', to: res.links.bookings });

      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          sender: 'bot',
          text: res.reply,
          source: res.fallback ? 'fallback' : 'live',
          links,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          sender: 'bot',
          text: 'Could not reach the live assistant right now. Try one of the quick topics above or open the catalog for live prices.',
          source: 'fallback',
          links: [
            { label: 'Service catalog', to: '/catalog' },
            { label: 'My bookings', to: '/bookings' },
          ],
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void askQuestion(input);
  };

  return (
    <>
      {open && (
        <section
          aria-label="SukiWash helper"
          className={cn(
            'fixed z-50 flex flex-col bg-surface border border-hairline shadow-[var(--shadow-float)]',
            'inset-0 pt-[env(safe-area-inset-top)] sm:pt-0 sm:inset-auto sm:bottom-20 sm:right-5 sm:h-[520px] sm:w-[380px] sm:rounded-[20px] overflow-hidden',
          )}
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-3 border-b border-hairline px-4 py-3.5 bg-surface">
            <div>
              <h2 className="font-display text-[16px] font-semibold text-ink leading-tight">
                SukiWash helper
              </h2>
              <p className="text-[12px] text-ink-muted">
                Instant FAQ and read-only shop guide
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close helper"
              className="inline-flex size-10 sm:size-8 items-center justify-center rounded-full text-ink-muted hover:bg-raised hover:text-ink transition-colors duration-150 cursor-pointer"
            >
              <X className="size-5 sm:size-4 stroke-[1.75]" />
            </button>
          </div>

          {/* Messages */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-3 bg-page/55">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={cn(
                  'flex flex-col max-w-[88%]',
                  msg.sender === 'user' ? 'ml-auto items-end' : 'mr-auto items-start',
                )}
              >
                <div
                  className={cn(
                    'rounded-[12px] px-3.5 py-2.5 text-[14px] leading-relaxed whitespace-pre-line',
                    msg.sender === 'user'
                      ? 'bg-accent text-accent-foreground'
                      : 'bg-surface border border-hairline text-ink',
                  )}
                >
                  {msg.text}
                </div>

                {msg.links && msg.links.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {msg.links.map((link) => (
                      <Link
                        key={link.to + link.label}
                        to={link.to}
                        onClick={() => setOpen(false)}
                        className="inline-flex items-center gap-1 rounded-[7px] border border-hairline bg-surface px-2.5 py-1 text-[12px] font-medium text-accent hover:bg-raised transition-colors duration-150"
                      >
                        <span>{link.label}</span>
                        <ArrowUpRight className="size-3.5 stroke-[1.5]" />
                      </Link>
                    ))}
                  </div>
                )}

                {msg.sender === 'bot' && msg.source === 'live' && (
                  <span className="mt-1 text-[11px] text-ink-muted">
                    Answered from live shop data
                  </span>
                )}
              </div>
            ))}

            {sending && (
              <div className="mr-auto inline-flex items-center gap-2 rounded-[12px] border border-hairline bg-surface px-3.5 py-2 text-[13px] text-ink-muted">
                <Loader2 className="size-3.5 animate-spin stroke-[1.5]" />
                <span>Checking live shop data</span>
              </div>
            )}
          </div>

          {/* Quick-reply chips */}
          <div className="border-t border-hairline bg-surface px-3.5 pt-2.5 pb-2">
            <div className="flex flex-nowrap overflow-x-auto sm:flex-wrap gap-1.5 pb-0.5">
              {QUICK_REPLIES.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => void askQuestion(chip)}
                  disabled={sending}
                  className="shrink-0 rounded-full border border-hairline bg-raised/70 px-3 py-1.5 text-[12.5px] text-ink-secondary hover:bg-raised hover:text-ink transition-colors duration-150 cursor-pointer disabled:opacity-50"
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>

          {/* Composer */}
          <form
            onSubmit={handleSubmit}
            className="flex items-center gap-2 border-t border-hairline bg-surface p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-3"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about services, prices, or hours"
              maxLength={500}
              className="h-11 sm:h-9 flex-1 rounded-full sm:rounded-[10px] border border-hairline bg-page px-4 sm:px-3 text-[16px] sm:text-[14px] text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
            />
            <button
              type="submit"
              disabled={!input.trim() || sending}
              aria-label="Send question"
              className="inline-flex size-11 sm:size-9 shrink-0 items-center justify-center rounded-full sm:rounded-[10px] bg-accent text-accent-foreground hover:bg-accent-hover disabled:opacity-45 transition-[background-color,transform] duration-150 active:scale-[0.97] cursor-pointer"
            >
              <Send className="size-4 stroke-[1.75]" />
            </button>
          </form>
        </section>
      )}

      {/* Floating helper trigger lifted cleanly above mobile bottom navigation & booking bars */}
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={open ? 'Close SukiWash helper' : 'Open SukiWash helper'}
        aria-expanded={open}
        className={cn(
          'fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] right-4 md:bottom-5 md:right-5 z-40 flex size-12 md:size-13 items-center justify-center rounded-full',
          'bg-accent text-accent-foreground shadow-[var(--shadow-float)]',
          'hover:bg-accent-hover active:scale-[0.96] transition-[background-color,transform] duration-150 ease-[var(--ease-suki)] cursor-pointer',
          open && 'hidden sm:flex',
        )}
      >
        {open ? (
          <X className="size-5 stroke-[1.75]" />
        ) : (
          <MessageCircle className="size-5 stroke-[1.75]" />
        )}
      </button>
    </>
  );
}
