import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type {
  IMatchMeta,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';

import {
  _resetActiveCoopHosts,
  getActiveCoopHost,
} from '@/lib/campaign/coop/coopHostRegistry';
import { CampaignLaunchView } from '@/lib/campaign/sync/campaignPublicAppliedView';
import {
  readCampaignSessionState,
  writeCampaignSessionState,
} from '@/services/campaignPersistence/CampaignSessionStateStore';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { ForceRole, FormationLevel } from '@/types/campaign/enums';

import type { ICampaignHostRegistryEntry } from '../CampaignHostRegistry';

import {
  _resetCampaignHostRegistry,
  CampaignHostRegistry,
  getCampaignHostRegistry,
} from '../CampaignHostRegistry';
import { DurableMatchStore } from '../DurableMatchStore';
import { InMemoryMatchStore } from '../InMemoryMatchStore';

function snapshot() {
  return {
    campaignId: 'campaign-registry',
    hostPlayerId: 'pid_host',
    roomCode: 'ABC234',
    state: {
      ...createEmptyCampaignState('campaign-registry'),
      balance: 1_000_000,
      rosterUnits: {
        'unit-1': {
          unitId: 'unit-1',
          designation: 'Atlas AS7-D',
          status: 'operational' as const,
          unitRef: 'atlas-as7-d',
          unitSource: 'canonical' as const,
        },
      },
      forceUnits: { 'force-alpha': ['unit-1'] },
    },
  };
}

/**
 * Store the campaign's saved row holding a personnel offer and two contract
 * offers (one declined), as the host's whole-envelope save leaves it.
 */
function seedMarketRow(): void {
  const body = {
    name: 'Registry Campaign',
    factionId: 'mercenary',
    currentDate: '3025-01-03T00:00:00.000Z',
    finances: { balance: 1_000_000, transactions: [] },
    missions: [],
    personnelMarket: [
      {
        id: 'offer-row',
        name: 'Row Recruit',
        role: 'Pilot',
        experienceLevel: 'regular',
        skills: {},
        hireCost: 90_000,
        expirationDate: '3025-01-31',
      },
    ],
    contractMarket: {
      offers: ['contract-row', 'contract-declined'].map((id) => ({
        id,
        name: `Stored ${id}`,
        status: 'Active',
        type: 'contract',
        systemId: 'galatea',
        scenarioIds: [],
        createdAt: '3025-01-01T00:00:00.000Z',
        updatedAt: '3025-01-01T00:00:00.000Z',
        employerId: 'house-davion',
        targetId: 'house-liao',
        paymentTerms: {
          basePayment: 1_000_000,
          successPayment: 0,
          partialPayment: 0,
          failurePayment: 0,
          transportPayment: 0,
          supportPayment: 0,
          salvagePercent: 30,
        },
        salvageRights: 'Integrated',
        commandRights: 'Independent',
      })),
      declinedOfferIds: ['contract-declined'],
    },
  };
  getSQLiteService()
    .getDatabase()
    .prepare(
      `INSERT OR REPLACE INTO campaigns
         (id, version, schema_version, name, faction_id, campaign_date,
          balance, saved_at, origin_device_id, payload)
       VALUES (?, 3, 1, ?, 'mercenary', ?, 1000000, ?, 'device-1', ?)`,
    )
    .run(
      'campaign-registry',
      body.name,
      body.currentDate,
      body.currentDate,
      JSON.stringify({
        campaignId: 'campaign-registry',
        version: 3,
        schemaVersion: 1,
        body,
        savedAt: body.currentDate,
        originDeviceId: 'device-1',
      }),
    );
}

function hostIntent(kind: 'HireOffer' | 'AcceptContract', id: string) {
  return kind === 'HireOffer'
    ? {
        kind,
        campaignId: 'campaign-registry',
        intentId: `intent-${id}`,
        payload: { offerId: id },
      }
    : {
        kind,
        campaignId: 'campaign-registry',
        intentId: `intent-${id}`,
        payload: {
          contract: {
            contractId: id,
            name: 'CALLER SUPPLIED NAME',
            employerFactionId: 'caller-supplied-employer',
          },
        },
      };
}

function matchMeta(): IMatchMeta {
  const now = '2026-07-06T00:00:00.000Z';
  const snap = snapshot();
  return {
    matchId: 'match-campaign',
    hostPlayerId: 'pid_host',
    playerIds: ['pid_host'],
    sideAssignments: [{ playerId: 'pid_host', side: 'player' }],
    status: 'lobby',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 8, turnLimit: 20, fogOfWar: false },
    layout: '1v1',
    roomCode: snap.roomCode,
    coopCampaign: {
      campaignId: snap.campaignId,
      state: snap.state,
      arbitrationMode: 'host-review',
    },
  };
}

describe('CampaignHostRegistry concurrent first joins', () => {
  const entries = new Set<ICampaignHostRegistryEntry>();
  let directory: string | null = null;
  let durableStore: DurableMatchStore | null = null;

  function trackedRegistry(store: IMatchStore) {
    const registry = new CampaignHostRegistry({ matchStore: store });
    const register = registry.register;
    const registration = jest
      .spyOn(registry, 'register')
      .mockImplementation(async (...args) => {
        const entry = await register(...args);
        entries.add(entry);
        return entry;
      });
    return { registry, registration };
  }

  afterEach(async () => {
    entries.forEach((entry) => entry.close());
    entries.clear();
    _resetCampaignHostRegistry();
    _resetActiveCoopHosts();
    durableStore?.close();
    durableStore = null;
    resetSQLiteService();
    if (directory !== null)
      await rm(directory, { recursive: true, force: true });
    directory = null;
    jest.restoreAllMocks();
  });

  it.each(['memory', 'durable'] as const)(
    'shares one pending creation and host for simultaneous first joins (%s)',
    async (storage) => {
      let store: IMatchStore;
      if (storage === 'durable') {
        directory = await mkdtemp(path.join(tmpdir(), 'campaign-dedupe-'));
        getSQLiteService({
          path: path.join(directory, 'campaign.db'),
        }).initialize();
        durableStore = new DurableMatchStore({
          path: path.join(directory, 'matches.db'),
        });
        store = durableStore;
      } else {
        store = new InMemoryMatchStore({ quiet: true });
      }
      await store.createMatch(matchMeta());
      const read = jest.spyOn(store, 'getMatchMeta');
      const { registry, registration } = trackedRegistry(store);

      // Same tick, with no await between joins: both enter a cold registry.
      const first = registry.getOrCreate('match-campaign');
      const second = registry.getOrCreate('match-campaign');
      const results = await Promise.allSettled([first, second]);

      expect(results.map((result) => result.status)).toEqual([
        'fulfilled',
        'fulfilled',
      ]);
      expect(entries.size).toBe(1);
      expect(registration).toHaveBeenCalledTimes(1);
      expect(read).toHaveBeenCalledTimes(1);
      expect(first).toBe(second);
      const [hostEntry, guestEntry] = await Promise.all([first, second]);
      expect(hostEntry).not.toBeNull();
      expect(hostEntry).toBe(guestEntry);
      expect(registry.get('match-campaign')).toBe(hostEntry);
      expect(getActiveCoopHost('campaign-registry')).toBe(hostEntry?.host);
      expect(hostEntry?.syncSession.isPaused()).toBe(true);
      hostEntry?.syncSession.noteGmConnected();
      const joined = await guestEntry!.syncSession.joinMember(() => undefined);
      expect(joined.ok).toBe(true);
      joined.disconnect();
      expect(hostEntry?.eventStoreDurability).toBe(
        storage === 'durable' ? 'journal' : 'ephemeral',
      );
    },
  );

  it('evicts a shared registration rejection and retries without caching it', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    await store.createMatch(matchMeta());
    const { registry, registration } = trackedRegistry(store);
    const failure = new Error('registration unavailable');
    registration.mockRejectedValueOnce(failure);
    const attempts = await Promise.allSettled([
      registry.getOrCreate('match-campaign'),
      registry.getOrCreate('match-campaign'),
    ]);
    expect(attempts).toEqual([
      { status: 'rejected', reason: failure },
      { status: 'rejected', reason: failure },
    ]);
    expect(registry.size()).toBe(0);
    const retry = await registry.getOrCreate('match-campaign');
    expect(retry?.host.isClosed()).toBe(false);
    expect(registration).toHaveBeenCalledTimes(2);
  });

  it('evicts a shared missing-metadata result and allows a later retry', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    await store.createMatch(matchMeta());
    const read = jest.spyOn(store, 'getMatchMeta');
    read.mockRejectedValueOnce(new Error('metadata unavailable'));
    const { registry, registration } = trackedRegistry(store);
    expect(
      await Promise.all([
        registry.getOrCreate('match-campaign'),
        registry.getOrCreate('match-campaign'),
      ]),
    ).toEqual([null, null]);
    expect(registration).not.toHaveBeenCalled();
    expect(await registry.getOrCreate('match-campaign')).not.toBeNull();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('keeps a pending key independent of another campaign session', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    await store.createMatch(matchMeta());
    const other = matchMeta();
    await store.createMatch({
      ...other,
      matchId: 'other-session',
      roomCode: 'DEF567',
      coopCampaign: {
        ...other.coopCampaign!,
        campaignId: 'other-campaign',
        state: createEmptyCampaignState('other-campaign'),
      },
    });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const getMeta = store.getMatchMeta.bind(store);
    const read = jest
      .spyOn(store, 'getMatchMeta')
      .mockImplementation(async (key) => {
        if (key === 'match-campaign') await gate;
        return getMeta(key);
      });
    const { registry } = trackedRegistry(store);
    const slow = registry.getOrCreate('match-campaign');
    const fast = registry.getOrCreate('other-session');
    try {
      expect(read).toHaveBeenCalledWith('other-session');
      const entry = await fast;
      expect(entry?.campaignId).toBe('other-campaign');
      expect(registry.get('match-campaign')).toBeNull();
    } finally {
      release();
      await Promise.allSettled([slow, fast]);
    }
    expect((await slow)?.host).not.toBe((await fast)?.host);
  });

  it('reuses the existing entry and ignores an absent key without another read', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    await store.createMatch(matchMeta());
    const { registry } = trackedRegistry(store);
    const read = jest.spyOn(store, 'getMatchMeta');
    const entry = await registry.getOrCreate('match-campaign');
    expect(await registry.getOrCreate('match-campaign')).toBe(entry);
    expect(await registry.getOrCreate(undefined)).toBeNull();
    expect(read).toHaveBeenCalledTimes(1);
    registry.dispose('match-campaign');
    const replacement = await registry.getOrCreate('match-campaign');
    expect(replacement).not.toBeNull();
    expect(replacement).not.toBe(entry);
    expect(entry?.host.isClosed()).toBe(true);
    expect(read).toHaveBeenCalledTimes(2);
  });
});

describe('CampaignHostRegistry', () => {
  afterEach(() => {
    _resetCampaignHostRegistry();
    _resetActiveCoopHosts();
  });

  it('registers a server-resident campaign host by match id', async () => {
    const registry = new CampaignHostRegistry();

    const entry = await registry.register('match-campaign', snapshot());

    expect(entry.matchId).toBe('match-campaign');
    expect(entry.campaignId).toBe('campaign-registry');
    expect(entry.revision).toBe(0);
    expect(entry.host.getState().rosterUnits['unit-1']?.unitSource).toBe(
      'canonical',
    );
    expect(entry.host.getState().forceUnits).toEqual({
      'force-alpha': ['unit-1'],
    });
    expect(entry.roomCode).toBe('ABC234');
    expect(entry.host.getState().balance).toBe(1_000_000);
    expect(registry.get('match-campaign')).toBe(entry);
    expect(getActiveCoopHost('campaign-registry')).toBe(entry.host);
    expect(registry.size()).toBe(1);
  });

  it('rejects a roster unit without a catalog reference before advertising', async () => {
    const registry = new CampaignHostRegistry();
    const snap = snapshot();
    await expect(
      registry.register('match-campaign', {
        ...snap,
        state: {
          ...snap.state,
          rosterUnits: {
            'unit-1': {
              unitId: 'unit-1',
              designation: 'Atlas AS7-D',
              status: 'operational',
              unitSource: 'canonical',
            },
          },
        },
      }),
    ).rejects.toThrow('unit reference missing');
    expect(registry.size()).toBe(0);
  });

  it('is idempotent for an already-open match registration', async () => {
    const registry = new CampaignHostRegistry();

    const first = await registry.register('match-campaign', snapshot());
    const second = await registry.register('match-campaign', {
      ...snapshot(),
      state: { ...snapshot().state, balance: 25 },
    });

    expect(second).toBe(first);
    expect(second.host.getState().balance).toBe(1_000_000);
    expect(registry.size()).toBe(1);
  });

  it('disposes the hosted campaign and removes the entry', async () => {
    const registry = new CampaignHostRegistry();
    const entry = await registry.register('match-campaign', snapshot());

    registry.dispose('match-campaign');

    expect(entry.host.isClosed()).toBe(true);
    expect(registry.get('match-campaign')).toBeNull();
    expect(getActiveCoopHost('campaign-registry')).toBeUndefined();
    expect(registry.size()).toBe(0);
  });

  it('lazily boots a server-resident campaign host from match metadata', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    await store.createMatch(matchMeta());
    const registry = new CampaignHostRegistry({ matchStore: store });

    const entry = await registry.getOrCreate('match-campaign');

    expect(entry).not.toBeNull();
    expect(entry?.campaignId).toBe('campaign-registry');
    expect(entry?.roomCode).toBe('ABC234');
    expect(entry?.host.getState().balance).toBe(1_000_000);
    expect(getActiveCoopHost('campaign-registry')).toBe(entry?.host);
  });

  it('boots a LAUNCHED campaign whose invite the store already cleared', async () => {
    // Launching sets `clearRoomCode`, so an active co-op campaign has
    // no invite in the store. Requiring one to rehydrate made the
    // campaign unreachable the moment it launched - the members inside
    // could not cold-recover after a restart.
    const store = new InMemoryMatchStore({ quiet: true });
    await store.createMatch({
      ...matchMeta(),
      status: 'active',
      roomCode: undefined,
    });
    const registry = new CampaignHostRegistry({ matchStore: store });

    const entry = await registry.getOrCreate('match-campaign');

    expect(entry).not.toBeNull();
    expect(entry?.campaignId).toBe('campaign-registry');
    expect(entry?.host.getState().balance).toBe(1_000_000);
    // And it does NOT mint a replacement invite: rehydration must not
    // re-open the door that launching closed.
    expect(entry?.roomCode).toBeNull();
    expect(entry?.syncSession.getRoomCode()).toBeNull();
  });

  it('rebuilds a campaign PAUSED, because no GM is connected to it', async () => {
    // What carries the GM-loss pause across a process restart. A
    // rebuilt session has no GM connection attached, so the GM is
    // absent, so the campaign is paused - stated directly rather than
    // stored in a flag that could disagree with reality.
    const store = new InMemoryMatchStore({ quiet: true });
    await store.createMatch(matchMeta());
    const registry = new CampaignHostRegistry({ matchStore: store });

    const entry = await registry.getOrCreate('match-campaign');

    expect(entry?.syncSession.isPaused()).toBe(true);
  });

  it('creates a fresh campaign UNPAUSED', async () => {
    // The control, and the reason the two paths are distinguished at
    // all. The GM is the one creating this and their socket follows
    // immediately; starting it paused would refuse a guest who arrives
    // in between.
    const registry = new CampaignHostRegistry();

    const entry = await registry.register('match-campaign', snapshot());

    expect(entry.syncSession.isPaused()).toBe(false);
  });

  it('lets the returning GM clear a rebuild pause', async () => {
    // A pause nothing can lift is an outage, not a pause.
    const store = new InMemoryMatchStore({ quiet: true });
    await store.createMatch(matchMeta());
    const registry = new CampaignHostRegistry({ matchStore: store });
    const entry = await registry.getOrCreate('match-campaign');

    entry?.syncSession.noteGmConnected();

    expect(entry?.syncSession.isPaused()).toBe(false);
  });

  it('returns only the mission choices whose units still stand', async () => {
    // The READ PATH, not just the predicate next door. Both players
    // chose; one of them has a destroyed mech in the force they picked,
    // so only the other is still readiness.
    //
    // The destroyed unit is in the registered state rather than mutated
    // afterwards, because `CampaignMatchHost` exposes no state setter -
    // real destruction arrives through battle reconciliation. What this
    // pins is that the filter reads AUTHORITATIVE HOST STATE, which is
    // the part that could regress.
    const registry = new CampaignHostRegistry();
    const base = snapshot();
    const entry = await registry.register('match-campaign', {
      ...base,
      state: {
        ...base.state,
        rosterUnits: {
          'unit-host': {
            unitId: 'unit-host',
            designation: 'Host Mech',
            status: 'destroyed' as const,
          },
          'unit-guest': {
            unitId: 'unit-guest',
            designation: 'Guest Mech',
            status: 'operational' as const,
          },
        },
        forceUnits: {
          'force-host': ['unit-host'],
          'force-guest': ['unit-guest'],
        },
      },
    });

    const choice = (playerId: string, forceId: string, unitId: string) => ({
      matchId: 'match-campaign',
      missionId: 'mission-1',
      playerId,
      role: playerId === 'pid_host' ? ('host' as const) : ('guest' as const),
      choice: 'deploy' as const,
      force: {
        id: forceId,
        name: forceId,
        subForceIds: [],
        unitIds: [unitId],
        forceType: ForceRole.STANDARD,
        formationLevel: FormationLevel.LANCE,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    });

    entry.publishParticipation(choice('pid_host', 'force-host', 'unit-host'));
    entry.publishParticipation(
      choice('pid_guest', 'force-guest', 'unit-guest'),
    );

    const remaining = entry.getParticipationRecords('mission-1');

    // ONLY the affected player drops out. Both were published.
    expect(remaining).toHaveLength(1);
    expect(remaining[0].playerId).toBe('pid_guest');
  });

  it('labels a database-free host EPHEMERAL rather than letting it pass for durable', async () => {
    // The counterpart row, and the one that matters: this suite runs
    // with no initialized database, so the host is on the dev adapter.
    // Reporting that honestly is what stops a recovery path from
    // treating an in-memory log as campaign authority.
    const registry = new CampaignHostRegistry();

    const entry = await registry.register('match-campaign', snapshot());

    expect(entry.eventStoreDurability).toBe('ephemeral');
  });

  // K14b PR3: with no campaign database there is no saved market to read,
  // so a hire is refused rather than priced by the caller.
  it('refuses a hire on a database-free host, which holds no market', async () => {
    const registry = new CampaignHostRegistry();
    const entry = await registry.register('match-campaign', snapshot());

    const result = await entry.host.applyHostIntent(
      hostIntent('HireOffer', 'offer-row'),
    );

    expect(result).toMatchObject({
      ok: false,
      reason: 'offer-source-unavailable',
    });
  });

  it('exposes a resettable process singleton', async () => {
    const registry = getCampaignHostRegistry();
    await registry.register('match-campaign', snapshot());

    _resetCampaignHostRegistry();

    expect(getCampaignHostRegistry().size()).toBe(0);
    expect(getActiveCoopHost('campaign-registry')).toBeUndefined();
  });

  describe('durable readiness revision and active branch', () => {
    let dir: string;
    let dbPath: string;

    beforeEach(async () => {
      dir = await mkdtemp(path.join(tmpdir(), 'campaign-host-session-'));
      dbPath = path.join(dir, 'session.db');
      resetSQLiteService();
      getSQLiteService({ path: dbPath }).initialize();
    });

    afterEach(async () => {
      resetSQLiteService();
      await rm(dir, { recursive: true, force: true, maxRetries: 3 });
    });

    it('recovers readiness revision and active branch after a process restart', async () => {
      // Set through the store, not through advance/set: this row is the
      // recovery path. A write-path defect must not be able to hide a
      // recovery that still defaults.
      writeCampaignSessionState({
        campaignId: 'campaign-registry',
        sessionId: 'match-campaign',
        readinessRevision: 4,
        activeBranch: 'rewind-alpha',
      });
      const store = new InMemoryMatchStore({ quiet: true });
      await store.createMatch(matchMeta());
      const registry = new CampaignHostRegistry({ matchStore: store });

      const rebuilt = await registry.getOrCreate('match-campaign');

      expect(rebuilt?.revision).toBe(4);
      expect(rebuilt?.activeBranch).toBe('rewind-alpha');
    });

    it('persists an advanced readiness revision', async () => {
      const registry = new CampaignHostRegistry();
      const entry = await registry.register('match-campaign', snapshot());

      entry.advanceRevision(3);

      expect(
        readCampaignSessionState('campaign-registry', 'match-campaign'),
      ).toEqual(
        expect.objectContaining({
          readinessRevision: 3,
        }),
      );
    });

    it('persists a changed active branch', async () => {
      const registry = new CampaignHostRegistry();
      const entry = await registry.register('match-campaign', snapshot());

      entry.setActiveBranch('rewind-alpha');

      expect(
        readCampaignSessionState('campaign-registry', 'match-campaign'),
      ).toEqual(
        expect.objectContaining({
          activeBranch: 'rewind-alpha',
        }),
      );
    });

    it('hosts the campaign on the durable journal, and says so', async () => {
      // Task 8.1: the registry no longer decides this inline. What is
      // pinned here is the OUTCOME a real database produces - a caller
      // reading `eventStoreDurability` must be told 'journal', because
      // recovery treats that answer as permission to rebuild from the log.
      const registry = new CampaignHostRegistry();

      const entry = await registry.register('match-campaign', snapshot());

      expect(entry.eventStoreDurability).toBe('journal');
    });

    // K14b PR3: the server co-op host reads the market from the campaign's
    // saved row AT COMMAND TIME - the row is seeded after registration -
    // and takes the recruit, the price and the contract from it.
    it('binds the co-op host to the market the saved campaign row holds', async () => {
      const registry = new CampaignHostRegistry();
      const entry = await registry.register('match-campaign', snapshot());
      seedMarketRow();

      const hired = await entry.host.applyHostIntent(
        hostIntent('HireOffer', 'offer-row'),
      );
      const accepted = await entry.host.applyHostIntent(
        hostIntent('AcceptContract', 'contract-row'),
      );
      const declined = await entry.host.applyHostIntent(
        hostIntent('AcceptContract', 'contract-declined'),
      );

      expect(hired.ok).toBe(true);
      if (hired.ok) {
        expect(hired.events[1].payload).toStrictEqual({
          pilot: { pilotId: 'hired-offer-row', name: 'Row Recruit' },
          cost: 90_000,
        });
      }
      expect(accepted.ok).toBe(true);
      if (accepted.ok) {
        expect(accepted.events[0].payload).toStrictEqual({
          contract: {
            contractId: 'contract-row',
            name: 'Stored contract-row',
            employerFactionId: 'house-davion',
          },
        });
      }
      expect(declined).toMatchObject({ ok: false, reason: 'offer-declined' });
    });

    it('refuses a hire when the saved row holds no such offer', async () => {
      const registry = new CampaignHostRegistry();
      const entry = await registry.register('match-campaign', snapshot());
      seedMarketRow();

      const result = await entry.host.applyHostIntent(
        hostIntent('HireOffer', 'offer-forged'),
      );

      expect(result).toMatchObject({ ok: false, reason: 'offer-not-found' });
    });

    it('starts a fresh session at revision 0 with the genesis branch', async () => {
      const registry = new CampaignHostRegistry();

      const entry = await registry.register('match-campaign', snapshot());

      expect(entry.revision).toBe(0);
      expect(entry.activeBranch).toBeNull();
      expect(
        readCampaignSessionState('campaign-registry', 'match-campaign'),
      ).toBeNull();
    });
  });
});

describe('CampaignHostRegistry ? receipt port and launch view (P2CG1D)', () => {
  let dir: string | null = null;
  const port = { database: () => getSQLiteService().getDatabase() };

  afterEach(async () => {
    _resetCampaignHostRegistry();
    _resetActiveCoopHosts();
    resetSQLiteService();
    if (dir !== null) await rm(dir, { recursive: true, force: true });
    dir = null;
  });

  async function durable(): Promise<void> {
    dir = await mkdtemp(path.join(tmpdir(), 'registry-launch-'));
    getSQLiteService({ path: path.join(dir, 'campaign.db') }).initialize();
  }

  it('starts with no port, and an entry registered without it keeps the legacy gate', async () => {
    await durable();
    const registry = new CampaignHostRegistry();
    expect(registry.applicationReceipts).toBeNull();
    const entry = await registry.register('match-campaign', snapshot());
    expect(entry.launch).toBeNull();
  });

  it('installs one typed port on the process registry; only the explicit test reset clears it', () => {
    _resetCampaignHostRegistry();
    getCampaignHostRegistry().installApplicationReceipts(port);
    expect(getCampaignHostRegistry().applicationReceipts).toBe(port);
    expect(() =>
      getCampaignHostRegistry().installApplicationReceipts({
        database: port.database,
      }),
    ).toThrow('Campaign application receipt port is already installed');
    expect(getCampaignHostRegistry().applicationReceipts).toBe(port);
    // Closing every entry is not an uninstall, and there is no setter.
    getCampaignHostRegistry()._reset();
    expect(getCampaignHostRegistry().applicationReceipts).toBe(port);
    expect(
      Object.getOwnPropertyDescriptor(
        CampaignHostRegistry.prototype,
        'applicationReceipts',
      )?.set,
    ).toBeUndefined();
    _resetCampaignHostRegistry();
    expect(getCampaignHostRegistry().applicationReceipts).toBeNull();
  });

  it('refuses a port installed after an entry exists, so no receipt flows beside a legacy-only entry', async () => {
    await durable();
    const registry = new CampaignHostRegistry();
    const entry = await registry.register('match-campaign', snapshot());
    expect(() => registry.installApplicationReceipts(port)).toThrow(
      'Campaign application receipt port needs an empty registry',
    );
    expect(registry.applicationReceipts).toBeNull();
    expect(entry.launch).toBeNull();
  });

  it("gives every new and cold-rebuilt entry its own launch view on this graph's campaign handle", async () => {
    await durable();
    const store = new InMemoryMatchStore({ quiet: true });
    await store.createMatch({ ...matchMeta(), matchId: 'match-cold' });
    const registry = new CampaignHostRegistry({ matchStore: store });
    registry.installApplicationReceipts(port);
    const fresh = await registry.register('match-campaign', snapshot());
    const cold = await registry.getOrCreate('match-cold');
    expect(fresh.launch).toBeInstanceOf(CampaignLaunchView);
    expect(cold?.launch).toBeInstanceOf(CampaignLaunchView);
    expect(cold?.launch).not.toBe(fresh.launch);
    for (const view of [fresh.launch, cold?.launch]) {
      expect(Reflect.get(view ?? {}, 'db')).toBe(
        getSQLiteService().getDatabase(),
      );
    }
  });

  it('refuses to register under an installed port without a campaign database, never falling back to legacy', async () => {
    const registry = new CampaignHostRegistry();
    registry.installApplicationReceipts(port);
    await expect(
      registry.register('match-campaign', snapshot()),
    ).rejects.toThrow('Campaign launch view needs the campaign database');
    expect(registry.size()).toBe(0);
    expect(getActiveCoopHost('campaign-registry')).toBeUndefined();
  });
});
