import React, { useCallback, useEffect, useRef, useState } from 'react';

interface VirtualListProps<T> {
  items: T[];
  rowHeight: number;
  maxHeight?: number;
  overscan?: number;
  /** Virtualization activates only when items.length strictly exceeds this threshold. */
  threshold?: number;
  className?: string;
  getKey: (item: T, index: number) => string;
  renderItem: (item: T, index: number) => React.ReactNode;
}

/**
 * Lightweight zero-dependency windowed list.
 * Renders a plain list when items.length <= threshold (default 200) so small
 * lists stay crisp, printable, and free of nested scroll containers.
 * Activates windowing when items.length > threshold for 500–2,000+ rows.
 */
export function VirtualList<T>({
  items,
  rowHeight,
  maxHeight = 520,
  overscan = 6,
  threshold = 200,
  className = '',
  getKey,
  renderItem,
}: VirtualListProps<T>): React.ReactElement {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const [scrollTop, setScrollTop] = useState(0);

  const shouldVirtualize = items.length > threshold;

  useEffect(() => {
    if (!shouldVirtualize) {
      setScrollTop(0);
    }
  }, [shouldVirtualize]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const nextTop = e.currentTarget.scrollTop;
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      setScrollTop(nextTop);
    });
  }, []);

  if (!shouldVirtualize) {
    return (
      <div className={className}>
        {items.map((item, idx) => (
          <React.Fragment key={getKey(item, idx)}>{renderItem(item, idx)}</React.Fragment>
        ))}
      </div>
    );
  }

  const totalHeight = items.length * rowHeight;
  const visibleCount = Math.ceil(maxHeight / rowHeight);
  const startIndex = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
  const endIndex = Math.min(items.length, startIndex + visibleCount + overscan * 2);
  const offsetY = startIndex * rowHeight;
  const slice = items.slice(startIndex, endIndex);

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
      style={{ maxHeight, overflowY: 'auto' }}
      className="relative w-full"
    >
      <div style={{ height: totalHeight, position: 'relative' }}>
        <div
          style={{ transform: `translateY(${offsetY}px)` }}
          className={className}
        >
          {slice.map((item, localIdx) => {
            const index = startIndex + localIdx;
            return (
              <div key={getKey(item, index)} style={{ minHeight: rowHeight }}>
                {renderItem(item, index)}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
