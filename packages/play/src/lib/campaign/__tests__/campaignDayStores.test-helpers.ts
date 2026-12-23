/**
 * In-memory stores for the campaign day processors.
 *
 * They hold what `ICampaignDayStores` asks for and nothing else: no browser
 * storage, no requests. They carry the names of the app's stores, whose own
 * tests are in src/stores.
 */

import type {
  ICampaignDayStores,
  ICampaignRosterPort,
  IPilotVaultPort,
} from '@/lib/campaign/campaignDayStores';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot';

/** A state holder whose `setState` merges, as the app's stores do. */
function createTestStore<T extends object>(initial: (get: () => T) => T) {
  const getState = (): T => state;
  let state = initial(getState);
  return {
    getState,
    setState(update: Partial<T> | ((state: T) => Partial<T>)): void {
      state = {
        ...state,
        ...(typeof update === 'function' ? update(state) : update),
      };
    },
  };
}

interface IRosterState extends ReturnType<ICampaignRosterPort['getState']> {
  pilots: ICampaignRosterEntry[];
  // Tests seed these; no day processor reads them.
  campaignId: string | null;
  units: readonly unknown[];
  missions: readonly unknown[];
  activeMissionId: string | null;
  missionCount: number;
  removePilot: (pilotId: string) => void;
  reset: () => void;
}

const EMPTY_ROSTER = {
  campaignId: null,
  units: [],
  pilots: [],
  missions: [],
  activeMissionId: null,
  missionCount: 0,
};

export const useCampaignRosterStore = createTestStore<IRosterState>((get) => ({
  ...EMPTY_ROSTER,
  applyPilotPatches: (patches) =>
    useCampaignRosterStore.setState({
      pilots: get().pilots.map((pilot) => ({
        ...pilot,
        ...patches.get(pilot.pilotId),
      })),
    }),
  removePilot: (pilotId) =>
    useCampaignRosterStore.setState({
      pilots: get().pilots.filter((pilot) => pilot.pilotId !== pilotId),
    }),
  reset: () => useCampaignRosterStore.setState(EMPTY_ROSTER),
}));

interface IVaultState extends ReturnType<IPilotVaultPort['getState']> {
  pilots: IPilot[];
}

export const usePilotStore = createTestStore<IVaultState>(() => ({
  pilots: [],
  vaultLoaded: false,
  loadPilots: async () => {},
  savePilotAwards: async () => true,
}));

export const campaignDayStores = {
  roster: useCampaignRosterStore,
  vault: usePilotStore,
  markUnsavedPilotAwards: () => {},
  quarantineUnappliedDeltas: jest.fn<
    void,
    Parameters<ICampaignDayStores['quarantineUnappliedDeltas']>
  >(),
} satisfies ICampaignDayStores;
