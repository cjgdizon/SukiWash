import { useEffect, useId, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { cn } from '@/lib/utils';

interface AnimatedGridPatternProps {
  width?: number;
  height?: number;
  numSquares?: number;
  maxOpacity?: number;
  duration?: number;
  className?: string;
}

interface GridSquare {
  id: number;
  col: number;
  row: number;
}

function makeInitialSquares(count: number, cols: number, rows: number): GridSquare[] {
  return Array.from({ length: count }, (_, id) => ({
    id,
    col: (id * 5 + 2) % cols,
    row: (id * 3 + 1) % rows,
  }));
}

/**
 * Magic UI AnimatedGridPattern — subtle pulsing architectural wash-bay tile grid
 * harmonized with the Color Hunt sky-blue palette (#769FCD / #B9D7EA).
 */
export function AnimatedGridPattern({
  width = 48,
  height = 48,
  numSquares = 22,
  maxOpacity = 0.22,
  duration = 4,
  className,
}: AnimatedGridPatternProps) {
  const patternId = useId();
  const cols = 28;
  const rows = 14;
  const initialSquares = useMemo(
    () => makeInitialSquares(numSquares, cols, rows),
    [numSquares],
  );
  const [squares, setSquares] = useState<GridSquare[]>(initialSquares);

  useEffect(() => {
    setSquares(initialSquares);
  }, [initialSquares]);

  const shuffleSquare = (id: number) => {
    setSquares((prev) =>
      prev.map((sq) =>
        sq.id === id
          ? {
              ...sq,
              col: Math.floor(Math.random() * cols),
              row: Math.floor(Math.random() * rows),
            }
          : sq,
      ),
    );
  };

  return (
    <svg
      aria-hidden="true"
      className={cn(
        'pointer-events-none absolute inset-0 h-full w-full fill-accent/20 stroke-accent/15',
        className,
      )}
    >
      <defs>
        <pattern
          id={patternId}
          width={width}
          height={height}
          patternUnits="userSpaceOnUse"
          x={-1}
          y={-1}
        >
          <path d={`M.5 ${height}V.5H${width}`} fill="none" strokeDasharray="0" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${patternId})`} />
      <svg x={-1} y={-1} className="overflow-visible">
        {squares.map(({ id, col, row }, index) => (
          <motion.rect
            key={`${id}-${col}-${row}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: maxOpacity }}
            transition={{
              duration,
              repeat: 1,
              delay: (index % 8) * 0.28,
              repeatType: 'reverse',
              ease: 'easeInOut',
            }}
            onAnimationComplete={() => shuffleSquare(id)}
            width={width - 1}
            height={height - 1}
            x={col * width + 1}
            y={row * height + 1}
            fill="currentColor"
            strokeWidth="0"
            className="text-accent"
          />
        ))}
      </svg>
    </svg>
  );
}
