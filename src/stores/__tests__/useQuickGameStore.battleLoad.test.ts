import {
  createQuickGameInstance,
  createQuickGameUnit,
  QuickGameStep,
} from '@/types/quickgame';

import { useQuickGameStore } from '../useQuickGameStore';

let mockOffline = true;
const mockPrepare = jest.fn(async () => {
  throw new Error('prepared');
});

jest.mock('../useQuickGameStore.battle', () => {
  if (mockOffline) throw new Error('Failed to load chunk /_next/x.js');
  return { prepareQuickGameBattle: mockPrepare };
});

const unit = createQuickGameUnit({
  sourceUnitId: 'atlas-as7-d',
  name: 'Atlas AS7-D',
  chassis: 'Atlas',
  variant: 'AS7-D',
  bv: 1897,
  tonnage: 100,
  gunnery: 4,
  piloting: 5,
  maxArmor: { head: 9 },
  maxStructure: { head: 3 },
});

it.each([
  'startBattle',
  'startSpectatorMode',
  'startInteractiveSkirmish',
] as const)(
  '%s keeps the setup when the battle cannot be loaded, and works on the next try',
  async (action) => {
    mockOffline = true;
    jest.resetModules();
    mockPrepare.mockClear();
    const force = {
      name: 'Force',
      units: [unit],
      totalBV: 1897,
      totalTonnage: 100,
    };
    const game = {
      ...createQuickGameInstance(),
      step: QuickGameStep.Review,
      playerForce: force,
      opponentForce: force,
    };
    useQuickGameStore.setState({ game, isLoading: false, error: null });

    const started = useQuickGameStore.getState()[action]();
    // Without this the battle screen would report a missing session meanwhile.
    expect(useQuickGameStore.getState().isLoading).toBe(true);
    await started;
    expect(useQuickGameStore.getState()).toMatchObject({
      game,
      isLoading: false,
      error:
        'The battle could not be loaded. Check the connection to MekStation and try again.',
    });

    mockOffline = false;
    jest.resetModules();
    await useQuickGameStore.getState()[action]();
    expect(mockPrepare).toHaveBeenCalledWith(game);
  },
);
