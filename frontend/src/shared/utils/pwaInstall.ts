/**
 * Shared PWA install-prompt state.
 *
 * `beforeinstallprompt` is a one-shot event: Chrome (Android/desktop) fires it
 * once per page load, as soon as it decides the app is installable. That can
 * happen while the auth session is still being restored and the login screen
 * is showing its skeleton — long before the "Download AERIS App" button mounts.
 *
 * This module is imported by `main.tsx` before React renders, so the event is
 * captured at startup and can be replayed later from a user gesture. The
 * previous implementation listened inside the LoginPage component, which is
 * why Android often missed the event and only showed the manual instructions.
 *
 * iOS never fires `beforeinstallprompt`; there the Add-to-Home-Screen guide is
 * still driven by the login page.
 */

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

export interface PwaInstallState {
  /** Captured native install event, or null when the browser has not offered one. */
  promptEvent: BeforeInstallPromptEvent | null;
  /** True when the app is already running as an installed/standalone window. */
  installed: boolean;
}

type Listener = (state: PwaInstallState) => void;

const isBrowser = typeof window !== 'undefined';

function detectStandalone(): boolean {
  if (!isBrowser) return false;

  const displayModeStandalone =
    typeof window.matchMedia === 'function' &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches);

  // iOS Safari (including iPadOS's desktop-class Safari) does not support the
  // display-mode media query consistently, but exposes navigator.standalone.
  const iosStandalone =
    (navigator as Navigator & { standalone?: boolean }).standalone === true;

  return Boolean(displayModeStandalone || iosStandalone);
}

let state: PwaInstallState = {
  promptEvent: null,
  installed: detectStandalone(),
};

const listeners = new Set<Listener>();

function emit(next: Partial<PwaInstallState>) {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener(state));
}

if (isBrowser) {
  window.addEventListener('beforeinstallprompt', (event) => {
    // Suppress Chrome's own mini-infobar so the app can present its own
    // "Download AERIS App" entry point and call prompt() on user tap.
    event.preventDefault();
    emit({ promptEvent: event as BeforeInstallPromptEvent });
  });

  window.addEventListener('appinstalled', () => {
    emit({ promptEvent: null, installed: true });
  });

  if (typeof window.matchMedia === 'function') {
    const standaloneQuery = window.matchMedia('(display-mode: standalone)');
    const syncInstalled = () => emit({ installed: detectStandalone() });
    standaloneQuery.addEventListener?.('change', syncInstalled);
    // Safari < 14 only supports the deprecated addListener API.
    standaloneQuery.addListener?.(syncInstalled);
  }
}

export function getPwaInstallState(): PwaInstallState {
  return state;
}

export function subscribePwaInstall(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Open the browser's native install dialog.
 * Must be called synchronously from a user gesture (a click/tap handler).
 */
export async function promptPwaInstall(): Promise<
  'accepted' | 'dismissed' | 'unavailable'
> {
  const event = state.promptEvent;
  if (!event) return 'unavailable';

  // A BeforeInstallPromptEvent can only be prompted once. Clear it before
  // awaiting so a double tap cannot try to reuse the consumed event.
  emit({ promptEvent: null });

  await event.prompt();
  const choice = await event.userChoice;

  if (choice.outcome === 'accepted') {
    emit({ installed: true });
  }

  return choice.outcome;
}
