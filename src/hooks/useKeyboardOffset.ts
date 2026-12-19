import { useEffect } from 'react';

/**
 * Tracks the mobile soft-keyboard height via VisualViewport API and sets
 * --kb-offset on :root so fixed bottom bars and bottom sheets stay above the keyboard.
 */
export function useKeyboardOffset(): void {
  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;

    const update = () => {
      const overlap = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      document.documentElement.style.setProperty('--kb-offset', `${overlap}px`);
    };

    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
      document.documentElement.style.setProperty('--kb-offset', '0px');
    };
  }, []);
}
