import { useLayoutEffect, useRef } from "react";

interface AutoFitTextProps {
  text: string;
  maxPx?: number;
  minPx?: number;
  className?: string;
}

export function AutoFitText({
  text,
  maxPx = 15,
  minPx = 8,
  className = "",
}: AutoFitTextProps) {
  const ref = useRef<HTMLSpanElement | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;

    let lastWidth = -1;

    const fit = (force = false) => {
      const available = el.clientWidth;
      if (available <= 0 || (!force && available === lastWidth)) return;
      lastWidth = available;

      el.style.fontSize = `${maxPx}px`;
      const needed = el.scrollWidth;
      if (needed <= available) return;

      let size = Math.max(
        minPx,
        Math.floor(((maxPx * available) / needed) * 2) / 2
      );
      el.style.fontSize = `${size}px`;

      while (el.scrollWidth > el.clientWidth && size > minPx) {
        size = Math.max(minPx, size - 0.5);
        el.style.fontSize = `${size}px`;
      }
    };

    fit(true);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => fit(false));
      observer.observe(el);
    }

    let cancelled = false;
    if (document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) fit(true);
      });
    }

    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [text, maxPx, minPx]);

  return (
    <span
      ref={ref}
      style={{ fontSize: `${maxPx}px` }}
      className={`block w-full whitespace-nowrap overflow-hidden text-ellipsis ${className}`}
    >
      {text}
    </span>
  );
}
