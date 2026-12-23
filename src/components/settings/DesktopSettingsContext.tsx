/**
 * Desktop Settings Context
 *
 * Provides context for managing the desktop settings dialog state
 * and handling menu commands from the Electron main process.
 *
 * Usage:
 * 1. Wrap your app with <DesktopSettingsProvider>
 * 2. Use useDesktopSettingsDialog() to get open/close functions
 * 3. The provider automatically handles menu commands
 */

import dynamic from 'next/dynamic';
import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  ReactNode,
} from 'react';

// Loaded only inside the desktop app.
const DesktopBridge = dynamic(
  () =>
    import('@/components/desktop/DesktopBridge').then(
      (module) => module.DesktopBridge,
    ),
  { ssr: false },
);

import { DesktopSettingsDialog } from './DesktopSettingsDialog';
import { useElectron, isElectron } from './useElectron';

// Context types
interface DesktopSettingsContextType {
  /** Whether the settings dialog is currently open */
  isSettingsOpen: boolean;
  /** Open the settings dialog */
  openSettings: () => void;
  /** Close the settings dialog */
  closeSettings: () => void;
  /** Whether we're running in Electron */
  isDesktop: boolean;
}

// Context
const DesktopSettingsContext = createContext<DesktopSettingsContextType | null>(
  null,
);

// Provider props
interface DesktopSettingsProviderProps {
  children: ReactNode;
}

/**
 * Desktop Settings Provider
 *
 * Provides desktop settings context and renders the settings dialog.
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

  const contextValue: DesktopSettingsContextType = {
    isSettingsOpen,
    openSettings,
    closeSettings,
    isDesktop: isElectron(),
  };

  return (
    <DesktopSettingsContext.Provider value={contextValue}>
      {children}
      {api && bridgeReady && <DesktopBridge api={api} />}
      {/* Render the settings dialog */}
      <DesktopSettingsDialog isOpen={isSettingsOpen} onClose={closeSettings} />
    </DesktopSettingsContext.Provider>
  );
}

/**
 * Hook to access desktop settings dialog controls
 */
export function useDesktopSettingsDialog(): DesktopSettingsContextType {
  const context = useContext(DesktopSettingsContext);

  if (!context) {
    // Return a safe fallback for non-provider usage
    return {
      isSettingsOpen: false,
      openSettings: () => {},
      closeSettings: () => {},
      isDesktop: false,
    };
  }

  return context;
}
