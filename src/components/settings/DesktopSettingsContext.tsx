/**
 * Renders the desktop settings dialog and answers the menu Preferences command.
 */

import dynamic from 'next/dynamic';
import React, { useState, useEffect, useCallback, ReactNode } from 'react';

// Both are loaded only inside the desktop app.
const DesktopBridge = dynamic(
  () =>
    import('@/components/desktop/DesktopBridge').then(
      (module) => module.DesktopBridge,
    ),
  { ssr: false },
);
const DesktopSettingsDialog = dynamic(
  () =>
    import('./DesktopSettingsDialog').then(
      (module) => module.DesktopSettingsDialog,
    ),
  { ssr: false },
);

import { useElectron } from './useElectron';

// Provider props
interface DesktopSettingsProviderProps {
  children: ReactNode;
}

/**
 * Desktop Settings Provider
 *
 * Renders the settings dialog.
 * Handles menu commands from the Electron main process.
 */
export function DesktopSettingsProvider({
  children,
}: DesktopSettingsProviderProps): React.ReactElement {
  const api = useElectron();
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  // Set after mount: the server renders the page without a desktop.
  const [bridgeReady, setBridgeReady] = useState(false);

  // Open/close settings dialog
  const openSettings = useCallback(() => {
    setIsSettingsOpen(true);
  }, []);

  const closeSettings = useCallback(() => {
    setIsSettingsOpen(false);
  }, []);

  // The desktop menu and tray ask for Preferences.
  useEffect(() => {
    if (!api) return;
    api.onOpenSettings(openSettings);
    setBridgeReady(true);
    return () => api.removeAllListeners('app:open-settings');
  }, [api, openSettings]);

  return (
    <>
      {children}
      {api && bridgeReady && (
        <>
          <DesktopBridge api={api} />
          <DesktopSettingsDialog
            isOpen={isSettingsOpen}
            onClose={closeSettings}
          />
        </>
      )}
    </>
  );
}
