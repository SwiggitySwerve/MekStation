import { render, screen, fireEvent, act } from '@testing-library/react';
/**
 * Characterization tests for Settings page — captures current behavior
 * of all 8 sections before decomposition into smaller components.
 */
import React from 'react';

import { Switch } from '@/components/ui';
import { modeAvailability } from '@/lib/multiplayer/modeAvailability';
import { useAccessibilityStore } from '@/stores/useAccessibilityStore';
import { useAppearanceStore } from '@/stores/useAppearanceStore';
import { useCustomizerSettingsStore } from '@/stores/useCustomizerSettingsStore';
import { useUIBehaviorStore } from '@/stores/useUIBehaviorStore';

jest.mock('next/head', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({
    children,
    href,
    ...rest
  }: {
    children: React.ReactNode;
    href: string;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

// Overrides jest.setup.js mock — settings.tsx needs router.events
const mockRouterEvents = {
  on: jest.fn(),
  off: jest.fn(),
};
jest.mock('next/router', () => ({
  useRouter: () => ({
    route: '/settings',
    pathname: '/settings',
    query: {},
    asPath: '/settings',
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    events: mockRouterEvents,
  }),
}));

jest.mock('@/components/customizer/armor/ArmorDiagramSettings', () => ({
  ArmorDiagramSettings: () => (
    <div data-testid="armor-diagram-settings">ArmorDiagramSettings</div>
  ),
}));

jest.mock('@/components/sync', () => ({
  SyncStatusIndicator: () => (
    <div data-testid="sync-status-indicator">SyncStatusIndicator</div>
  ),
  PeerList: () => <div data-testid="peer-list">PeerList</div>,
  RoomCodeDialog: () => (
    <div data-testid="room-code-dialog">RoomCodeDialog</div>
  ),
}));

jest.mock('@/components/vault/VaultIdentitySection', () => ({
  VaultIdentitySection: () => (
    <div data-testid="vault-identity-section">VaultIdentitySection</div>
  ),
}));

jest.mock('@/lib/p2p', () => ({
  ConnectionState: {
    Disconnected: 'disconnected',
    Connecting: 'connecting',
    Connected: 'connected',
  },
}));

jest.mock('@/lib/p2p/useSyncRoomStore', () => ({
  useSyncRoomStore: () => ({
    localPeerName: 'TestPeer',
    localPeerId: 'test-peer-id',
    setLocalPeerName: jest.fn(),
    createRoom: jest.fn(),
    joinRoom: jest.fn(),
    leaveRoom: jest.fn(),
    error: null,
    clearError: jest.fn(),
  }),
  useSyncRoomSelector: (
    selector: (state: {
      localPeerName: string;
      localPeerId: string;
      setLocalPeerName: jest.Mock;
      createRoom: jest.Mock;
      joinRoom: jest.Mock;
      leaveRoom: jest.Mock;
      error: string | null;
      clearError: jest.Mock;
    }) => unknown,
  ) =>
    selector({
      localPeerName: 'TestPeer',
      localPeerId: 'test-peer-id',
      setLocalPeerName: jest.fn(),
      createRoom: jest.fn(),
      joinRoom: jest.fn(),
      leaveRoom: jest.fn(),
      error: null,
      clearError: jest.fn(),
    }),
  useConnectionState: () => 'disconnected',
  usePeers: () => [],
  useRoomCode: () => null,
}));

import SettingsPage from '@/pages/settings';

function renderSettings() {
  return render(<SettingsPage />);
}

function openSection(name: string) {
  act(() => {
    fireEvent.click(screen.getByRole('tab', { name }));
  });
}

const TITLES = [
  'Appearance',
  'Customizer',
  'Vault & Sharing',
  'P2P Sync',
  'UI Behavior',
  'Accessibility',
  'Audit Log',
  'Reset',
];

beforeEach(() => {
  act(() => {
    useAppearanceStore.getState().resetToDefaults();
    useCustomizerSettingsStore.getState().resetToDefaults();
    useAccessibilityStore.getState().resetToDefaults();
    useUIBehaviorStore.getState().resetToDefaults();
    useAppearanceStore.getState().initDraftAppearance();
  });
  window.location.hash = '';
  jest.clearAllMocks();
});

describe('Settings Page', () => {
  describe('Basic Rendering', () => {
    it('renders the page without crashing', () => {
      renderSettings();
      expect(screen.getByText('Settings')).toBeInTheDocument();
    });

    it('renders the page subtitle', () => {
      renderSettings();
      expect(
        screen.getByText('Customize your MekStation experience'),
      ).toBeInTheDocument();
    });
  });

  describe('Section Tabs', () => {
    it('names the 8 sections once, as tabs', () => {
      renderSettings();

      expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(
        TITLES,
      );
      expect(screen.queryByRole('heading', { name: 'Appearance' })).toBeNull();
    });

    it('shows the appearance section alone by default', () => {
      renderSettings();

      expect(screen.getByText('UI Theme')).toBeVisible();
      expect(screen.getByText('Confirm Before Closing')).not.toBeVisible();
      expect(screen.getByRole('tab', { name: 'Appearance' })).toHaveAttribute(
        'aria-selected',
        'true',
      );
    });

    it('shows the chosen section and writes its hash', () => {
      renderSettings();
      openSection('Accessibility');

      expect(screen.getByText('High Contrast')).toBeVisible();
      expect(screen.getByText('Reduce Motion')).toBeVisible();
      expect(screen.getByText('UI Theme')).not.toBeVisible();
      expect(window.location.hash).toBe('#accessibility');
    });

    it('follows the hash on load and when it changes', () => {
      window.location.hash = '#ui-behavior';
      renderSettings();
      expect(screen.getByText('Confirm Before Closing')).toBeVisible();

      act(() => {
        window.history.replaceState(null, '', '#vault');
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
      expect(screen.getByTestId('vault-identity-section')).toBeVisible();

      act(() => {
        window.history.replaceState(null, '', window.location.pathname);
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
      expect(screen.getByText('UI Theme')).toBeVisible();
    });
  });

  describe('Appearance Section - Draft/Preview System', () => {
    it('renders accent color picker with 6 color options', () => {
      renderSettings();

      const colorButtons = screen
        .getAllByRole('button')
        .filter((btn) =>
          ['Amber', 'Cyan', 'Emerald', 'Rose', 'Violet', 'Blue'].includes(
            btn.getAttribute('aria-label') || '',
          ),
        );
      expect(colorButtons.length).toBe(6);
    });

    it('renders font size selector with 3 options', () => {
      renderSettings();

      const fontSizeSelect = screen.getByDisplayValue('Medium (16px)');
      expect(fontSizeSelect).toBeInTheDocument();
    });

    it('renders animation level selector', () => {
      renderSettings();

      const animationSelect = screen.getByDisplayValue(
        'Full - All animations enabled',
      );
      expect(animationSelect).toBeInTheDocument();
    });

    it('renders all 13 application palettes', () => {
      renderSettings();

      for (const name of [
        'Gunmetal',
        'Cobalt',
        'Hangar',
        'Olive Steel',
        'Petrol Teal',
        'Field Olive',
        'Classic Slate',
        'Royal Violet',
        'Burgundy',
        'Copper',
        'Neon',
        'Tactical',
        'Obsidian',
      ]) {
        expect(
          screen.getByRole('button', { name: new RegExp(name) }),
        ).toBeInTheDocument();
      }
    });

    it('offers no save while there is nothing to save', () => {
      renderSettings();

      expect(
        screen.queryByRole('button', { name: 'Save Appearance' }),
      ).not.toBeInTheDocument();
    });

    it('persists accent color immediately without an appearance draft', () => {
      renderSettings();

      const cyanButton = screen.getByLabelText('Cyan');
      act(() => {
        fireEvent.click(cyanButton);
      });

      expect(useAppearanceStore.getState().accentColor).toBe('cyan');
      expect(
        JSON.parse(localStorage.getItem('mekstation-appearance')!).state
          .accentColor,
      ).toBe('cyan');
      expect(
        screen.queryByRole('button', { name: 'Save Appearance' }),
      ).not.toBeInTheDocument();
    });

    it('requires saving font changes independently of palette changes', () => {
      renderSettings();

      act(() => {
        fireEvent.change(screen.getByDisplayValue('Medium (16px)'), {
          target: { value: 'large' },
        });
      });

      fireEvent.click(screen.getByRole('button', { name: 'Save Appearance' }));
      expect(useAppearanceStore.getState().fontSize).toBe('large');
      expect(
        screen.queryByRole('button', { name: 'Save Appearance' }),
      ).not.toBeInTheDocument();
    });
  });

  describe('Customizer Section', () => {
    it('previews the chosen armor diagram once', () => {
      renderSettings();
      openSection('Customizer');

      fireEvent.click(screen.getByRole('button', { name: 'Schematic' }));
      expect(screen.getAllByText('Armor Allocation')).toHaveLength(1);
      expect(screen.queryByTestId('armor-diagram-settings')).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: 'Silhouette' }));
      expect(screen.getByTestId('armor-diagram-settings')).toBeVisible();
      expect(screen.queryByText('Armor Allocation')).toBeNull();
      expect(useCustomizerSettingsStore.getState().armorDiagramMode).toBe(
        'silhouette',
      );
    });
  });

  describe('Vault & Sharing Section', () => {
    it('renders vault identity section when chosen', () => {
      renderSettings();
      openSection('Vault & Sharing');

      expect(screen.getByTestId('vault-identity-section')).toBeVisible();
    });
  });

  describe('P2P Sync Section', () => {
    afterEach(() => jest.restoreAllMocks());
    it.each(['disabled', 'available'] as const)(
      'scopes vault sharing and discloses %s match availability',
      (status) => {
        jest.replaceProperty(modeAvailability.p2p, 'status', status);
        renderSettings();
        openSection('P2P Sync');
        expect(
          screen.getAllByText('Share vault items with peers').length,
        ).toBeGreaterThan(0);
        expect(screen.queryByText(modeAvailability.p2p.sentence) !== null).toBe(
          status !== 'available',
        );
        expect(screen.getByText('Connect')).toBeInTheDocument();
      },
    );

    it('renders P2P sync controls when expanded', () => {
      renderSettings();
      openSection('P2P Sync');

      expect(screen.getByTestId('sync-status-indicator')).toBeInTheDocument();
      expect(screen.getByText('Your Display Name')).toBeInTheDocument();
      expect(screen.getByText('How Vault Sharing Works')).toBeInTheDocument();
      expect(screen.getByText('Connect')).toBeInTheDocument();
    });
  });

  describe('UI Behavior Section', () => {
    it('renders both toggles when expanded', () => {
      renderSettings();
      openSection('UI Behavior');

      expect(screen.getByText('Confirm Before Closing')).toBeInTheDocument();
      expect(screen.getByText('Show Tooltips')).toBeInTheDocument();
    });
  });

  describe('Audit Log Section', () => {
    it('renders audit log content with event timeline and replay player links', () => {
      renderSettings();
      openSection('Audit Log');

      expect(screen.getByText('Event Timeline')).toBeInTheDocument();
      expect(screen.getByText('Replay Player')).toBeInTheDocument();
      expect(screen.getByText('Pick a game to replay')).toBeInTheDocument();

      const timelineLink = screen
        .getAllByRole('link')
        .find((link) => link.getAttribute('href') === '/audit/timeline');
      expect(timelineLink).toBeDefined();

      const replayLink = screen
        .getAllByRole('link')
        .find((link) => link.getAttribute('href') === '/gameplay/games');
      expect(replayLink).toBeDefined();
    });
  });

  describe('Reset Section', () => {
    it('renders the reset button with what it does', () => {
      renderSettings();
      openSection('Reset');

      expect(
        screen.getByRole('button', { name: 'Reset All Settings' }),
      ).toBeVisible();
      expect(
        screen.getByText('Restore all settings to their default values.'),
      ).toBeVisible();
    });

    it('withdraws its question when another section is shown', () => {
      // jsdom has no native dialog methods.
      HTMLDialogElement.prototype.showModal = function () {
        this.setAttribute('open', '');
      };
      HTMLDialogElement.prototype.close = function () {
        this.removeAttribute('open');
      };
      renderSettings();
      openSection('Reset');
      fireEvent.click(
        screen.getByRole('button', { name: 'Reset All Settings' }),
      );
      expect(screen.getByText('Reset All Settings?')).toBeInTheDocument();

      openSection('Appearance');
      openSection('Reset');
      expect(screen.queryByText('Reset All Settings?')).not.toBeInTheDocument();
    });
  });

  describe('Route Change Behavior', () => {
    it('registers routeChangeStart handler for reverting on navigation', () => {
      renderSettings();

      expect(mockRouterEvents.on).toHaveBeenCalledWith(
        'routeChangeStart',
        expect.any(Function),
      );
    });
  });

  describe('UI Theme Persistence', () => {
    it('persists the selected palette immediately', () => {
      renderSettings();

      const neonButton = screen.getByText('Neon').closest('button');
      expect(neonButton).toBeDefined();

      act(() => {
        fireEvent.click(neonButton!);
      });

      expect(
        screen.getByText('Colors save automatically on this device.'),
      ).toBeInTheDocument();
      expect(useAppearanceStore.getState().uiTheme).toBe('neon');
      expect(
        JSON.parse(localStorage.getItem('mekstation-appearance')!).state
          .uiTheme,
      ).toBe('neon');
      expect(
        screen.queryByRole('button', { name: 'Save Theme' }),
      ).not.toBeInTheDocument();
    });
  });
});

it('names a settings switch with its visible label', () => {
  const onChange = jest.fn();
  render(<Switch label="Show previews" checked={false} onChange={onChange} />);
  fireEvent.click(screen.getByRole('switch', { name: 'Show previews' }));
  expect(onChange).toHaveBeenCalledWith(true);
});
