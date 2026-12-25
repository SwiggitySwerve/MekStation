/**
 * PilotAbilitiesPanel — integration tests (Phase 5 Wave 2a).
 *
 * Verifies the happy path (open modal, select SPA, confirm purchase) and
 * the creation-flow removal flow. The pilot store + toast + modal
 * overlay are mocked so the panel renders headlessly.
 */

import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';
import '@testing-library/jest-dom';
import type { IPilot, IPilotAbilityRef } from '@/types/pilot';

import { getAllSPAs, isOfferedSPA } from '@/lib/spa';
import { PilotStatus, PilotType } from '@/types/pilot';

// =============================================================================
// Store + toast mocks
// =============================================================================

const mockPurchaseSPA = jest.fn().mockResolvedValue(true);
const mockRemoveSPA = jest.fn().mockResolvedValue(true);
const mockShowToast = jest.fn();
let mockStoreError: string | null = null;

jest.mock('@/stores/usePilotStore', () => ({
  usePilotStore: Object.assign(
    () => ({
      purchaseSPA: mockPurchaseSPA,
      removeSPA: mockRemoveSPA,
      error: null,
    }),
    { getState: () => ({ error: mockStoreError }) },
  ),
  usePilotSelector: (
    selector: (state: {
      purchaseSPA: typeof mockPurchaseSPA;
      removeSPA: typeof mockRemoveSPA;
      error: string | null;
    }) => unknown,
  ) =>
    selector({
      purchaseSPA: mockPurchaseSPA,
      removeSPA: mockRemoveSPA,
      error: null,
    }),
}));

jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));

// Pass-through ModalOverlay so children render unconditionally when open.
jest.mock('@/components/ui/ModalOverlay', () => ({
  ModalOverlay: ({
    isOpen,
    children,
  }: {
    isOpen: boolean;
    onClose: () => void;
    children: React.ReactNode;
  }) => (isOpen ? <div data-testid="modal-overlay">{children}</div> : null),
}));

// Import after mocks so the component binds the mocked store.
import { PilotAbilitiesPanel } from '../PilotAbilitiesPanel';

// =============================================================================
// Helpers
// =============================================================================

/** Build a minimal pilot fixture with a configurable XP pool + abilities. */
function makePilot(args?: {
  xp?: number;
  abilities?: readonly IPilotAbilityRef[];
}): IPilot {
  const now = new Date().toISOString();
  return {
    id: 'pilot-test',
    name: 'Test Pilot',
    type: PilotType.Persistent,
    status: PilotStatus.Active,
    skills: { gunnery: 4, piloting: 5 },
    wounds: 0,
    abilities: args?.abilities ?? [],
    career: {
      missionsCompleted: 0,
      victories: 0,
      defeats: 0,
      draws: 0,
      totalKills: 0,
      killRecords: [],
      missionHistory: [],
      xp: args?.xp ?? 0,
      totalXpEarned: args?.xp ?? 0,
      rank: 'MechWarrior',
    },
    createdAt: now,
    updatedAt: now,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
});

// =============================================================================
// Tests
// =============================================================================

describe('PilotAbilitiesPanel', () => {
  it.each([true, false])(
    'disables an owned SPA with ample remaining XP (creation flow: %s)',
    (isCreationFlow) => {
      const owned: IPilotAbilityRef = {
        abilityId: 'maneuvering_ace',
        acquiredDate: new Date().toISOString(),
        xpSpent: 15,
      };
      render(
        <PilotAbilitiesPanel
          pilot={makePilot({ xp: 1000, abilities: [owned] })}
          isCreationFlow={isCreationFlow}
        />,
      );
      fireEvent.click(screen.getByTestId('add-ability-btn'));

      const ownedRow = screen.getByTestId('spa-item-maneuvering_ace');
      expect(ownedRow).toBeVisible();
      const ownedAction = within(ownedRow).getByRole('button', {
        name: 'Already owned',
      });
      expect(ownedAction).toBeVisible();
      expect(ownedAction).toBeDisabled();
      expect(ownedRow.querySelector('button:enabled')).toBeNull();

      fireEvent.click(ownedAction);
      expect(mockPurchaseSPA).not.toHaveBeenCalled();
    },
  );

  it('offers an origin-only implant during creation and submits it through the pilot store', async () => {
    render(<PilotAbilitiesPanel pilot={makePilot()} isCreationFlow />);
    fireEvent.click(screen.getByTestId('add-ability-btn'));

    const row = screen.getByTestId('spa-item-vdni');
    fireEvent.click(within(row).getByRole('button', { name: 'Select' }));

    await waitFor(() => {
      expect(mockPurchaseSPA).toHaveBeenCalledWith('pilot-test', 'vdni', {
        designation: undefined,
      });
    });
  });

  it('keeps origin-only implants out of the purchase picker after creation', () => {
    render(<PilotAbilitiesPanel pilot={makePilot({ xp: 1000 })} />);
    fireEvent.click(screen.getByTestId('add-ability-btn'));

    expect(screen.queryByTestId('spa-item-vdni')).not.toBeInTheDocument();
  });

  it('offers flaws and origin-only abilities only while the pilot is being created', () => {
    const creationOnly = getAllSPAs().filter(
      (s) => (s.isFlaw || s.isOriginOnly) && isOfferedSPA(s),
    );
    const offered = () =>
      creationOnly.filter((s) => screen.queryByTestId(`spa-item-${s.id}`));
    const pilot = makePilot({ xp: 1000 });
    const { unmount } = render(<PilotAbilitiesPanel pilot={pilot} />);
    fireEvent.click(screen.getByTestId('add-ability-btn'));
    expect(offered().map((s) => s.id)).toEqual([]);
    unmount();

    render(<PilotAbilitiesPanel pilot={pilot} isCreationFlow />);
    fireEvent.click(screen.getByTestId('add-ability-btn'));
    expect(offered()).toHaveLength(creationOnly.length);
  });

  it('retains the XP guard for paid abilities in the creation picker', () => {
    render(<PilotAbilitiesPanel pilot={makePilot()} isCreationFlow />);
    fireEvent.click(screen.getByTestId('add-ability-btn'));
    const row = screen.getByTestId('spa-item-aptitude_gunnery');
    fireEvent.click(within(row).getByRole('button', { name: 'Select' }));

    expect(mockPurchaseSPA).not.toHaveBeenCalled();
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({
        variant: 'error',
        message: expect.stringContaining('Insufficient XP'),
      }),
    );
  });

  it('opens the picker modal when the Add Ability button is clicked', () => {
    render(<PilotAbilitiesPanel pilot={makePilot({ xp: 1000 })} />);

    expect(screen.queryByTestId('modal-overlay')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('add-ability-btn'));
    expect(screen.getByTestId('modal-overlay')).toBeInTheDocument();
    // The picker mounts inside the modal — its testid signals the wiring.
    expect(screen.getByTestId('spa-picker')).toBeInTheDocument();
  });

  it('dispatches purchaseSPA with the selected catalog row', async () => {
    // Pick a row with no designation so a single click confirms.
    const allSpas = getAllSPAs();
    const target = allSpas.find(
      (s) =>
        !s.requiresDesignation &&
        !s.isOriginOnly &&
        !s.isFlaw &&
        s.xpCost !== null &&
        s.xpCost > 0,
    );
    expect(target).toBeDefined();

    render(
      <PilotAbilitiesPanel
        pilot={makePilot({ xp: (target!.xpCost ?? 0) + 200 })}
      />,
    );
    fireEvent.click(screen.getByTestId('add-ability-btn'));

    const row = await screen.findByTestId(`spa-item-${target!.id}`);
    const selectBtn = row.querySelector('button');
    expect(selectBtn).toBeTruthy();
    fireEvent.click(selectBtn!);

    await waitFor(() => {
      expect(mockPurchaseSPA).toHaveBeenCalledWith('pilot-test', target!.id, {
        designation: undefined,
      });
    });
  });

  it.each([
    [
      'hvy_lifter',
      'Heavy Lifter',
      'No effect in battle yet: the game has no lifting or carrying of objects.',
    ],
    [
      'marksman',
      'Marksman',
      'No effect in battle: this ability was removed from the game.',
    ],
  ])(
    'tells the owner of %s that it does nothing and still removes it',
    async (abilityId, name, note) => {
      render(
        <PilotAbilitiesPanel
          pilot={makePilot({
            abilities: [{ abilityId, acquiredDate: '2026-01-01' }],
          })}
          isCreationFlow
        />,
      );

      expect(screen.getByRole('heading', { name })).toBeInTheDocument();
      expect(screen.getByText(note)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /remove/i }));
      await waitFor(() => {
        expect(mockRemoveSPA).toHaveBeenCalledWith('pilot-test', abilityId);
      });
    },
  );

  it('renders Remove disabled outside the creation flow', () => {
    const owned: IPilotAbilityRef = {
      abilityId: getAllSPAs()[0].id,
      acquiredDate: new Date().toISOString(),
      xpSpent: getAllSPAs()[0].xpCost ?? 0,
    };
    render(
      <PilotAbilitiesPanel pilot={makePilot({ xp: 0, abilities: [owned] })} />,
    );

    const removeBtn = screen.getByRole('button', { name: /remove/i });
    expect(removeBtn).toBeDisabled();
    expect(mockRemoveSPA).not.toHaveBeenCalled();
  });

  it('calls removeSPA when removing during creation', async () => {
    const ability = getAllSPAs()[0];
    const owned: IPilotAbilityRef = {
      abilityId: ability.id,
      acquiredDate: new Date().toISOString(),
      xpSpent: ability.xpCost ?? 0,
    };
    render(
      <PilotAbilitiesPanel
        pilot={makePilot({ xp: 0, abilities: [owned] })}
        isCreationFlow={true}
      />,
    );

    const removeBtn = screen.getByRole('button', { name: /remove/i });
    expect(removeBtn).not.toBeDisabled();
    fireEvent.click(removeBtn);

    await waitFor(() => {
      expect(mockRemoveSPA).toHaveBeenCalledWith('pilot-test', ability.id);
    });
  });
});

describe('PilotAbilitiesPanel refusals', () => {
  it('shows the reason the store gave for this attempt', async () => {
    mockPurchaseSPA.mockImplementationOnce(async () => {
      mockStoreError = 'Pilot already has this ability';
      return false;
    });
    render(<PilotAbilitiesPanel pilot={makePilot()} isCreationFlow />);
    fireEvent.click(screen.getByTestId('add-ability-btn'));
    const row = screen.getByTestId('spa-item-vdni');
    fireEvent.click(within(row).getByRole('button', { name: 'Select' }));

    await waitFor(() =>
      expect(mockShowToast).toHaveBeenCalledWith({
        message: 'Pilot already has this ability',
        variant: 'error',
      }),
    );
  });
});
