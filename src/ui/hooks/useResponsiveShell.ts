import { useEffect, useState } from 'react';

export type ShellKind = 'desktop' | 'tablet' | 'mobile';

export interface ResponsiveShellInfo {
  shell: ShellKind;
  width: number;
  height: number;
  isTouch: boolean;
  isVeryNarrow: boolean;
  isLandscapeCompact: boolean;
}

function measureShell(): ResponsiveShellInfo {
  if (typeof window === 'undefined') {
    return {
      shell: 'desktop',
      width: 1440,
      height: 900,
      isTouch: false,
      isVeryNarrow: false,
      isLandscapeCompact: false,
    };
  }
  const width = window.innerWidth;
  const height = window.innerHeight;
  const coarse =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const hasTouch = coarse || ('ontouchstart' in window && navigator.maxTouchPoints > 0 && width < 1024);

  let shell: ShellKind = 'desktop';
  if (width < 768 || (width < 1024 && coarse)) {
    shell = 'mobile';
  } else if (width >= 768 && width < 1024) {
    shell = 'tablet';
  }

  return {
    shell,
    width,
    height,
    isTouch: shell === 'mobile' || coarse || hasTouch,
    isVeryNarrow: width < 360,
    isLandscapeCompact: shell === 'mobile' && height < 640 && width > height,
  };
}

export function useResponsiveShell(): ResponsiveShellInfo {
  const [info, setInfo] = useState<ResponsiveShellInfo>(measureShell);

  useEffect(() => {
    const update = () => {
      const next = measureShell();
      setInfo(next);
      document.documentElement.dataset.inputMode = next.isTouch ? 'touch' : 'fine';
    };
    update();
    window.addEventListener('resize', update);
    const mq = window.matchMedia('(pointer: coarse)');
    mq.addEventListener?.('change', update);
    return () => {
      window.removeEventListener('resize', update);
      mq.removeEventListener?.('change', update);
    };
  }, []);

  return info;
}
