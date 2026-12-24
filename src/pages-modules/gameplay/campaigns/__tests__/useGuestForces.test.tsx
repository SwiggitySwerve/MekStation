/**
 * When a guest's page reads the saved campaign again because of a snapshot:
 * once for forces that differ from the host's, never for ones that agree.
 */
import { renderHook } from '@testing-library/react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignAuthoritativeState } from '@/types/campaign/CampaignSync';
import type { IForce } from '@/types/campaign/Force';

import { createGuestCoopSession } from '@/types/campaign/CoopSession';
import { ForceRole, FormationLevel } from '@/types/campaign/enums';

import { useGuestForces } from '../useGuestForces';

let mockHear: (state: Partial<ICampaignAuthoritativeState>) => void;
const mockLoad = jest.fn();

jest.mock('@/lib/campaign/coop/campaignSyncTransport', () => ({
  campaignSnapshotFromMessage: (message: unknown) => message,
}));
jest.mock('@/lib/campaign/coop/campaignSyncTransportSeat', () => ({
  followCampaignSyncSeat: (
    _seat: unknown,
    attach: (transport: unknown) => () => void,
  ) =>
    attach({
      onFrame: (listener: (message: unknown) => void) => {
        mockHear = (state) =>
          listener({
            payload: { state: { campaignId: 'camp', ...state } },
          });
        return () => undefined;
      },
    }),
}));
jest.mock('@/lib/campaign/coop/coopCampaignAuthTokenStore', () => ({
  readCoopCampaignToken: () => ({ playerId: 'guest' }),
}));
jest.mock('@/lib/campaign/coop/coopRuntimeSession', () => ({
  getCoopMatchId: () => 'match',
}));
jest.mock('@/stores/campaign/useCampaignPersistenceStore', () => ({
  useCampaignPersistenceStore: {
    getState: () => ({ loadCampaign: mockLoad }),
  },
}));

function force(id: string, patch: Partial<IForce> = {}): IForce {
  return {
    id,
    name: id,
    parentForceId: 'root',
    subForceIds: [],
    unitIds: [],
    forceType: ForceRole.STANDARD,
    formationLevel: FormationLevel.LANCE,
    createdAt: '3025-01-01T00:00:00Z',
    updatedAt: '3025-01-01T00:00:00Z',
    ...patch,
  };
}

const ROOT = force('root', {
  parentForceId: undefined,
  formationLevel: FormationLevel.BATTALION,
});
const COMPANY = force('company', { formationLevel: FormationLevel.COMPANY });
const forces = (lance: Partial<IForce> = {}): ICampaign['forces'] =>
  new Map(
    [ROOT, COMPANY, force('lance', { unitIds: ['u1'], ...lance })].map(
      (entry) => [entry.id, entry],
    ),
  );
const FORCE_UNITS = { root: [], company: [], lance: ['u1'] };

function guest(held: ICampaign['forces']) {
  const campaign = (of: ICampaign['forces']) =>
    ({
      id: 'camp',
      coopSession: createGuestCoopSession('s', 'ROOM'),
      forces: of,
    }) as unknown as ICampaign;
  const view = renderHook(({ of }) => useGuestForces(campaign(of)), {
    initialProps: { of: held },
  });
  return (next: ICampaign['forces']) => view.rerender({ of: next });
}

beforeEach(() => mockLoad.mockReset());

describe('a guest following the host forces', () => {
  it.each([
    ['names a commander', {}, { commanderId: 'ari' }],
    ['moves a lance into a company', {}, { parentForceId: 'company' }],
    ['changes the commander', { commanderId: 'bo' }, { commanderId: 'ari' }],
  ])('reads once when the host %s', (_name, before, after) => {
    const show = guest(forces(before));
    const told = {
      forceUnits: FORCE_UNITS,
      forceCommand: { lance: after },
    };
    mockHear(told);
    expect(mockLoad).toHaveBeenCalledTimes(1);
    expect(mockLoad).toHaveBeenCalledWith('camp');
    show(forces(after));
    mockHear(told);
    expect(mockLoad).toHaveBeenCalledTimes(1);
  });

  it('reads once when the host clears the last one', () => {
    const show = guest(forces({ commanderId: 'ari' }));
    const told = { forceUnits: FORCE_UNITS, forceCommand: {} };
    mockHear(told);
    show(forces());
    mockHear(told);
    expect(mockLoad).toHaveBeenCalledTimes(1);
  });

  it('does not read for a snapshot equal to what it holds', () => {
    guest(forces({ commanderId: 'ari', parentForceId: 'company' }));
    mockHear({
      forceUnits: FORCE_UNITS,
      forceCommand: {
        lance: { commanderId: 'ari', parentForceId: 'company' },
      },
    });
    expect(mockLoad).not.toHaveBeenCalled();
  });

  it('takes nothing from a snapshot that says nothing about command', () => {
    guest(forces({ commanderId: 'ari', parentForceId: 'company' }));
    mockHear({ forceUnits: FORCE_UNITS });
    expect(mockLoad).not.toHaveBeenCalled();
  });
});
