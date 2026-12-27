import { useEffect, useState } from 'react';

export interface VisualViewportState {
  kbOffset: number;
  vvHeight: number;
  isKeyboardOpen: boolean;
}

/**
 * Tracks window.visualViewport resize & scroll events (critical for iOS Safari)
 * and publishes `--kb-offset` and `--vv-height` on :root so fixed bottom sheets
 * stay cleanly anchored above the on-screen keyboard.
 */
export function useVisualViewport(): VisualViewportState {
  const [state, setState] = useState<VisualViewportState>(() => {
    if (typeof window === 'undefined') {
      return { kbOffset: 0, vvHeight: 800, isKeyboardOpen: false };
    }
    const vv = window.visualViewport;
    const height = vv ? vv.height : window.innerHeight;
    const offsetTop = vv ? vv.offsetTop : 0;
    const kbOffset = Math.max(0, Math.round(window.innerHeight - height - offsetTop));
    return {
      kbOffset,
      vvHeight: Math.round(height),
      isKeyboardOpen: kbOffset > 100,
    };
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const root = document.documentElement;
    const vv = window.visualViewport;

    const update = () => {
      const innerH = window.innerHeight;
      const height = vv ? vv.height : innerH;
      const offsetTop = vv ? vv.offsetTop : 0;
      const rawOffset = innerH - height - offsetTop;
      const kbOffset = rawOffset > 0 ? Math.round(rawOffset) : 0;
      const vvHeight = Math.round(height);

      root.style.setProperty('--kb-offset', `${kbOffset}px`);
      root.style.setProperty('--vv-height', `${vvHeight}px`);

      setState((prev) =>
        prev.kbOffset === kbOffset && prev.vvHeight === vvHeight
          ? prev
          : {
              kbOffset,
              vvHeight,
              isKeyboardOpen: kbOffset > 100,
            }
      );
    };

    update();
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);

    return () => {
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      root.style.setProperty('--kb-offset', '0px');
      root.style.removeProperty('--vv-height');
    };
  }, []);

  return state;
}
