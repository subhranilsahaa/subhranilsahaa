import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

declare global {
  interface Window {
    __frameInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

export function useInstallPrompt(): {
  canInstall: boolean;
  promptInstall: () => Promise<boolean>;
} {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => (typeof window !== 'undefined' ? window.__frameInstallPrompt ?? null : null)
  );

  useEffect(() => {
    const syncFromWindow = () => {
      if (window.__frameInstallPrompt) {
        setDeferredPrompt(window.__frameInstallPrompt);
      }
    };
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      window.__frameInstallPrompt = e as BeforeInstallPromptEvent;
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      window.__frameInstallPrompt = null;
      setDeferredPrompt(null);
    };

    window.addEventListener('frame:install-available', syncFromWindow);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('frame:install-available', syncFromWindow);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<boolean> => {
    if (!deferredPrompt) return false;
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        window.__frameInstallPrompt = null;
        setDeferredPrompt(null);
        return true;
      }
    } catch {
      // ignore if dismissed or blocked
    }
    return false;
  }, [deferredPrompt]);

  return {
    canInstall: Boolean(deferredPrompt),
    promptInstall,
  };
}
