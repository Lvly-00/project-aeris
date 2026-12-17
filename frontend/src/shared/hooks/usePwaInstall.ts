import { useSyncExternalStore } from 'react';
import {
  getPwaInstallState,
  promptPwaInstall,
  subscribePwaInstall,
} from '../utils/pwaInstall';

/**
 * Subscribe to the browser's PWA install state.
 *
 * `installed` is true when the app is running from its home-screen/standalone
 * window. `promptEvent` is the captured `beforeinstallprompt` event (Android
 * Chrome and desktop Chromium); iOS never provides one.
 */
export function usePwaInstall() {
  const state = useSyncExternalStore(
    subscribePwaInstall,
    getPwaInstallState,
    getPwaInstallState
  );

  return {
    ...state,
    canPrompt: state.promptEvent !== null,
    promptInstall: promptPwaInstall,
  };
}
