import { useCallback, useEffect, useState } from 'react';

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
};

const INSTALL_DISMISSED_KEY = 'internshipnodes:install-dismissed';
const INSTALL_DISMISS_DAYS = 14;

function dispatch(name: string, detail?: Record<string, unknown>) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(name, { detail }));
}

export function isStandalone() {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(display-mode: standalone)').matches === true
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function isIosDevice() {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function registerServiceWorker() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !import.meta.env.PROD) return;
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js', { scope: '/' }).then((registration) => {
      const announce = () => dispatch('pwa:update-available');
      if (registration.waiting && navigator.serviceWorker.controller) announce();
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) announce();
        });
      });
      window.setInterval(() => { void registration.update(); }, 60 * 60 * 1000);
    }).catch(() => {
      // Installation remains available; offline support is simply unavailable.
    });
  });
}

export async function applyServiceWorkerUpdate() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    window.location.reload();
    return;
  }
  const registration = await navigator.serviceWorker.getRegistration();
  const waiting = registration?.waiting;
  if (!waiting) {
    window.location.reload();
    return;
  }
  let reloaded = false;
  const reload = () => {
    if (reloaded) return;
    reloaded = true;
    window.location.reload();
  };
  navigator.serviceWorker.addEventListener('controllerchange', reload, { once: true });
  waiting.postMessage({ type: 'SKIP_WAITING' });
  window.setTimeout(reload, 2000);
}

export function usePwaUpdate() {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  useEffect(() => {
    const available = () => setUpdateAvailable(true);
    window.addEventListener('pwa:update-available', available);
    return () => window.removeEventListener('pwa:update-available', available);
  }, []);
  return { updateAvailable, applyUpdate: applyServiceWorkerUpdate };
}

export function usePwaInstall() {
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(() => isStandalone());
  const [dismissed, setDismissed] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      const raw = window.localStorage.getItem(INSTALL_DISMISSED_KEY);
      if (!raw) return false;
      const at = Number(raw);
      return Number.isFinite(at) && Date.now() - at < INSTALL_DISMISS_DAYS * 86_400_000;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPromptEvent(null);
      dispatch('pwa:installed');
    };
    const media = window.matchMedia?.('(display-mode: standalone)');
    const onDisplayMode = () => setInstalled(isStandalone());
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    media?.addEventListener?.('change', onDisplayMode);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
      media?.removeEventListener?.('change', onDisplayMode);
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'instructions' | 'unavailable'> => {
    if (isIosDevice() && !isStandalone()) return 'instructions';
    if (!promptEvent) return 'unavailable';
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    setPromptEvent(null);
    if (choice.outcome === 'accepted') setInstalled(true);
    return choice.outcome;
  }, [promptEvent]);

  const dismissInstall = useCallback(() => {
    setDismissed(true);
    try { window.localStorage.setItem(INSTALL_DISMISSED_KEY, String(Date.now())); } catch { /* Dismissal is best-effort. */ }
  }, []);

  return {
    canInstall: !installed && !dismissed && (Boolean(promptEvent) || isIosDevice()),
    canPrompt: Boolean(promptEvent),
    installed,
    dismissed,
    promptInstall,
    dismissInstall,
  };
}
