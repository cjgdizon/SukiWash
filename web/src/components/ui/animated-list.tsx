import type { ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { cn } from '@/lib/utils';

interface AnimatedListProps {
  children: ReactNode;
  className?: string;
}

export function AnimatedList({ children, className }: AnimatedListProps) {
  return (
    <div className={cn('space-y-3', className)}>
      <AnimatePresence initial={false}>{children}</AnimatePresence>
    </div>
  );
}

export function AnimatedListItem({
  itemKey,
  children,
}: {
  itemKey: string;
  children: ReactNode;
}) {
  return (
    <motion.div
      key={itemKey}
      layout="position"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}
