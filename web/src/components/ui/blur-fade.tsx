import { useRef, type ReactNode } from 'react';
import { motion, useInView, type MotionProps } from 'motion/react';
import { cn } from '@/lib/utils';

interface BlurFadeProps extends MotionProps {
  children: ReactNode;
  className?: string;
  duration?: number;
  delay?: number;
  offset?: number;
  blur?: string;
  inView?: boolean;
}

/**
 * Magic UI BlurFade tuned to SukiWash's easing curve.
 * Used once for the home page entrance; keeps movement calm (8px rise).
 */
export function BlurFade({
  children,
  className,
  duration = 0.42,
  delay = 0,
  offset = 8,
  blur = '4px',
  inView = true,
  ...props
}: BlurFadeProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const inViewResult = useInView(ref, { once: true, margin: '-40px' });
  const isVisible = !inView || inViewResult;

  return (
    <motion.div
      ref={ref}
      initial={{ y: offset, opacity: 0, filter: `blur(${blur})` }}
      animate={
        isVisible
          ? { y: 0, opacity: 1, filter: 'blur(0px)' }
          : { y: offset, opacity: 0, filter: `blur(${blur})` }
      }
      transition={{
        delay,
        duration,
        ease: [0.22, 1, 0.36, 1],
      }}
      className={cn(className)}
      {...props}
    >
      {children}
    </motion.div>
  );
}
