/**
 * When a guest's page reads the saved campaign again because of a snapshot:
 * once for forces that differ from the host's, never for ones that agree.
 * The page opens the campaign's connection when there is none, so it hears the
 * host, and closes only a connection it opened.
 */
import { renderHook } from '@testing-library/react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignAuthoritativeState } from '@/types/campaign/CampaignSync';
import type { IForce } from '@/types/campaign/Force';

import {
  createGuestCoopSession,
  createHostCoopSession,
} from '@/types/campaign/CoopSession';
import { ForceRole, FormationLevel } from '@/types/campaign/enums';

import { useGuestForces } from '../useGuestForces';

let mockHear: (state: Partial<ICampaignAuthoritativeState>) => void;
let mockFrame: (message: unknown) => void;
let mockReconnecting: (reconnecting: boolean) => void;
const mockLoad = jest.fn();
const mockClose = jest.fn();
const mockConnect = jest.fn();
let mockSignedIn: boolean;
/** Whether a connection is in the registry for the hook to follow. */
let mockLive: boolean;

jest.mock('@/lib/campaign/coop/campaignSyncTransport', () => ({
  campaignSnapshotFromMessage: (message: { payload?: unknown }) =>
    message.payload ? message : null,
  getActiveCampaignSyncTransport: () => (mockLive ? {} : null),
  connectStoredCampaignSyncTransport: (options: unknown) => {
    mockConnect(options);
    mockLive = true;
    return { close: mockClose };
  },
}));
jest.mock('@/lib/campaign/coop/campaignSyncTransportSeat', () => ({
  followCampaignSyncSeat: (
    _seat: unknown,
    attach: (transport: unknown) => () => void,
  ) => {
    if (!mockLive) return () => undefined;
    return attach({
      onFrame: (listener: (message: unknown) => void) => {
        mockFrame = listener;
        mockHear = (state) =>
          listener({
            payload: { state: { campaignId: 'camp', ...state } },
          });
        return () => undefined;
      },
      onReconnecting: (listener: (reconnecting: boolean) => void) => {
        mockReconnecting = listener;
        return () => undefined;
      },
    });
  },
}));
jest.mock('@/lib/campaign/coop/coopCampaignAuthTokenStore', () => ({
  readCoopCampaignToken: () => (mockSignedIn ? { playerId: 'guest' } : null),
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

beforeEach(() => {
  mockLoad.mockReset();
  mockClose.mockReset();
  mockConnect.mockReset();
  mockSignedIn = true;
  mockLive = false;
});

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
    expect(mockLoad).toHaveBeenCalledWith('camp', expect.any(AbortSignal));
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

  it('reads when the host only says that the forces changed', () => {
    guest(forces());
    mockFrame({ kind: 'CampaignForcesChanged', matchId: 'match', ts: 'now' });
    expect(mockLoad).toHaveBeenCalledWith('camp', expect.any(AbortSignal));
    mockFrame({ kind: 'GameMasterActed', matchId: 'match', ts: 'now' });
    expect(mockLoad).toHaveBeenCalledTimes(1);
  });

  it('reads when a dropped connection is back', () => {
    guest(forces());
    mockReconnecting(true);
    expect(mockLoad).not.toHaveBeenCalled();
    mockReconnecting(false);
    expect(mockLoad).toHaveBeenCalledTimes(1);
  });

  it('takes nothing from a snapshot that says nothing about command', () => {
    guest(forces({ commanderId: 'ari', parentForceId: 'company' }));
    mockHear({ forceUnits: FORCE_UNITS });
    expect(mockLoad).not.toHaveBeenCalled();
  });
});

describe('a guest page with no connection yet', () => {
  const page = (coopSession: ICampaign['coopSession']) =>
    renderHook(() =>
      useGuestForces({
        id: 'camp',
        coopSession,
        forces: forces(),
      } as unknown as ICampaign),
    );

  it('opens the stored one and closes it with the page', () => {
    const view = page(createGuestCoopSession('s', 'ROOM'));
    expect(mockConnect).toHaveBeenCalledTimes(1);
    expect(mockConnect).toHaveBeenCalledWith({
      expectedCampaignId: 'camp',
      matchId: 'match',
      role: 'guest',
      roomCode: 'ROOM',
    });
    view.unmount();
    expect(mockClose).toHaveBeenCalledTimes(1);
  });

  it('leaves a connection open that another part of the page opened', () => {
    mockLive = true;
    page(createGuestCoopSession('s', 'ROOM')).unmount();
    expect(mockClose).not.toHaveBeenCalled();
  });

  it('opens none for the host', () => {
    page(createHostCoopSession('s', 'ROOM'));
    expect(mockConnect).not.toHaveBeenCalled();
  });

  it('opens none without a sign-in', () => {
    mockSignedIn = false;
    page(createGuestCoopSession('s', 'ROOM'));
    expect(mockConnect).not.toHaveBeenCalled();
  });
});
