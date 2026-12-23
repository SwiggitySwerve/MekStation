/**
 * Campaign launches bind each roster-linked slot to the revision its roster
 * unit was assigned, and freeze that construction for recovery.
 *
 * @spec openspec/changes/preserve-design-and-campaign-unit-identity/specs/unit-entity-model/spec.md
 */

import '@/lib/p2p/localBattleHost';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { deserialize, serialize } from 'node:v8';

import type { CampaignRosterBinding } from '@/lib/gameplay/preBattleSessionBuilder';
import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { IForce } from '@/types/force';

import { adaptAssignedDesign } from '@/engine/adapters/adaptAssignedDesign';
import { GameEngine } from '@/engine/GameEngine';
import { recoverInteractiveSession } from '@/engine/InteractiveSession';
import { persistInteractiveLaunchRecoveryLog } from '@/engine/InteractiveSession.persistence';
import { deriveAdaptedUnitsFromSession } from '@/engine/InteractiveSession.recovery';
import { gameUnitsWithAdaptedCombatSeeds } from '@/engine/InteractiveSession.setup';
import { refMatchesRecordedSource } from '@/lib/campaign/readiness/rosterDesignReference';
import { buildPreparedBattleData } from '@/lib/gameplay/preBattleSessionBuilder';
import { MatchLogStorage } from '@/lib/p2p/matchLogStorage';
import { fetchAssignedDesign } from '@/services/campaignPersistence/fetchAssignedDesign';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { ForcePosition, ForceStatus, ForceType } from '@/types/force';
import { GameSide } from '@/types/gameplay';
import { DEFAULT_HOUSE_RULES_DRAFT } from '@/types/gameplay/HouseRules';
import { createGameSession } from '@/utils/gameplay/gameSession';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';

import atlas from '../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';

jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({
    getById: jest.fn(async (id: string) =>
      id === 'atlas-as7-d' ? { ...atlas, id } : null,
    ),
  }),
}));
jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: { getById: jest.fn(), getVersion: jest.fn() },
}));

const DESIGN = 'custom-campaign-atlas';
jest.mock('@/services/campaignPersistence/fetchAssignedDesign', () => ({
  fetchAssignedDesign: jest.fn(),
}));
const getById = jest.mocked(customUnitApiService.getById);
const getVersion = jest.mocked(customUnitApiService.getVersion);

function revision(leftArm: number) {
  return {
    ...atlas,
    id: DESIGN,
    armor: {
      ...atlas.armor,
      allocation: { ...atlas.armor.allocation, LEFT_ARM: leftArm },
    },
  };
}

// The library: version N stores revision N; the latest save is mutable.
const LIBRARY: Record<number, ReturnType<typeof revision>> = {
  1: revision(34),
  2: revision(30),
};
let latest = revision(20);

function force(
  id: string,
  slots: readonly { unitId: string; rosterUnitId?: string }[],
): IForce {
  return {
    id,
    name: id,
    forceType: ForceType.Lance,
    status: ForceStatus.Active,
    childIds: [],
    assignments: slots.map(({ unitId, rosterUnitId }, index) => ({
      id: `${id}-${index}`,
      pilotId: null,
      unitId,
      position: ForcePosition.Member,
      slot: index + 1,
      ...(rosterUnitId ? { rosterUnitId } : {}),
    })),
    stats: {
      totalBV: 0,
      totalTonnage: 0,
      assignedPilots: 0,
      assignedUnits: slots.length,
      emptySlots: 0,
      averageSkill: { gunnery: 4, piloting: 5 },
    },
    createdAt: '2026-12-12T00:00:00.000Z',
    updatedAt: '2026-12-12T00:00:00.000Z',
  };
}

const OPPONENT = force('opfor', [{ unitId: 'atlas-as7-d' }]);

function rosterUnit(
  unitId: string,
  overrides: Partial<CampaignRosterBinding> = {},
): CampaignRosterBinding {
  return {
    unitId,
    unitRef: DESIGN,
    unitSource: 'custom',
    sourceVersion: 1,
    ...overrides,
  };
}

function launch(
  slots: readonly { unitId: string; rosterUnitId?: string }[],
  campaignRoster?: readonly CampaignRosterBinding[] | null,
) {
  return buildPreparedBattleData({
    playerForce: force('player', slots),
    opponentForce: OPPONENT,
    pilots: [],
    ...(campaignRoster === undefined ? {} : { campaignRoster }),
  });
}

function leftArm(definition: unknown): unknown {
  return (definition as { armor: { allocation: { LEFT_ARM: unknown } } }).armor
    .allocation.LEFT_ARM;
}

beforeEach(() => {
  latest = revision(20);
  getById.mockReset().mockImplementation(async () => latest as never);
  getVersion
    .mockReset()
    .mockImplementation(async (_id, version) =>
      LIBRARY[version] ? ({ version, data: LIBRARY[version] } as never) : null,
    );
});

describe('campaign launch revision binding', () => {
  it('records byte-identical GameCreated payloads for an unchanged built-in', async () => {
    const binding = rosterUnit('stored-atlas', {
      unitSource: 'canonical',
      unitRef: atlas.id,
    });
    const input = {
      playerForce: force('player', [
        { unitId: atlas.id, rosterUnitId: binding.unitId },
      ]),
      opponentForce: OPPONENT,
      pilots: [],
      campaignRoster: [binding],
    };
    const live = await buildPreparedBattleData(input);
    const bound = await buildPreparedBattleData({
      ...input,
      readCampaignDesign: () => ({
        kind: 'bound',
        unitSource: 'canonical',
        design: JSON.parse(JSON.stringify(atlas)),
        digest: 'c'.repeat(64),
      }),
    });
    function recorded(prepared: typeof live) {
      const units = gameUnitsWithAdaptedCombatSeeds(
        prepared.gameUnits,
        prepared.playerAdapted,
        prepared.opponentAdapted,
      );
      return JSON.stringify(
        createGameSession(
          {
            mapRadius: 7,
            turnLimit: 30,
            victoryConditions: ['elimination'],
            optionalRules: [],
          },
          units,
          { id: 'unchanged', createdAt: '2026-12-12T00:00:00.000Z' },
        ).events[0].payload,
      );
    }
    expect(bound.assignedCatalogUnits).toHaveLength(1);
    expect(recorded(bound)).toBe(recorded(live));
    expect(recorded(bound)).not.toContain('customUnitDefinition');
  });

  it('rejects a malformed family reference without throwing during admission', () => {
    expect(refMatchesRecordedSource('vehicles:', 'canonical')).toBe(false);
  });

  it.each(['vehicles:atlas-as7-d', DESIGN])(
    'rejects a built-in assigned to the wrong family or source (%s)',
    async (ref) => {
      await expect(
        adaptAssignedDesign(ref, {
          kind: 'bound',
          unitSource: 'canonical',
          digest: 'c'.repeat(64),
          design: {
            ...atlas,
            id: ref === DESIGN ? DESIGN : atlas.id,
          } as unknown as IFullUnit,
        }),
      ).rejects.toThrow(/does not match/);
    },
  );

  it('recovers the assigned built-in from a cold match log, outside recorded events', async () => {
    if (!globalThis.structuredClone)
      Object.defineProperty(globalThis, 'structuredClone', {
        configurable: true,
        value: (value: unknown) => deserialize(serialize(value)),
      });
    const campaignId = 'stored-catalog';
    const binding = rosterUnit('builtIn', {
      unitSource: 'canonical',
      unitRef: atlas.id,
    });
    const stored = {
      kind: 'bound' as const,
      unitSource: 'canonical' as const,
      design: {
        ...atlas,
        movement: { ...atlas.movement, walk: 5 },
      } as unknown as IFullUnit,
      digest: 'c'.repeat(64),
    };
    const prepared = await buildPreparedBattleData({
      playerForce: force('player', [
        { unitId: atlas.id, rosterUnitId: binding.unitId },
      ]),
      opponentForce: OPPONENT,
      pilots: [],
      campaignRoster: [binding],
      readCampaignDesign: () => stored,
    });
    const houseRules = reviewHouseRules({
      ...DEFAULT_HOUSE_RULES_DRAFT,
      revision: 2,
      overrides: { rangedPenaltyPerWound: 0 },
    }).recorded;
    const engine = new GameEngine({ seed: 42, mapRadius: 7, houseRules });
    const live = engine.createInteractiveSession(
      prepared.playerAdapted,
      prepared.opponentAdapted,
      prepared.gameUnits,
      { campaignId },
    );
    const session = live.getSession();
    const player = prepared.gameUnits[0].id;
    expect(live.getMovementCapability(player)?.walkMP).toBe(5);
    const indexedDB = new IDBFactory();
    const storage = new MatchLogStorage({ indexedDB });
    const cold = new MatchLogStorage({ indexedDB });
    try {
      await persistInteractiveLaunchRecoveryLog(
        session,
        storage,
        prepared.assignedCatalogUnits,
      );
      await storage.upsertMatchMetadata({
        matchId: session.id,
        status: 'active',
      });
      storage.close();
      expect(await cold.getEventsForMatch(session.id)).toEqual(session.events);
      expect(JSON.stringify(session.events)).not.toContain(stored.digest);
      jest.mocked(fetchAssignedDesign).mockResolvedValue(stored);
      const recovered = await recoverInteractiveSession(session.id, cold);
      expect(recovered.getSession().config).toMatchObject({
        campaignId,
        houseRules,
        seed: 42,
      });
      expect(recovered.getMovementCapability(player)?.walkMP).toBe(5);
      expect(fetchAssignedDesign).toHaveBeenCalledWith(campaignId, binding);
      jest
        .mocked(fetchAssignedDesign)
        .mockResolvedValue({ ...stored, digest: 'f'.repeat(64) });
      await expect(recoverInteractiveSession(session.id, cold)).rejects.toThrow(
        /assigned design/i,
      );
      jest.mocked(fetchAssignedDesign).mockResolvedValue({ kind: 'unbound' });
      await expect(recoverInteractiveSession(session.id, cold)).rejects.toThrow(
        /assigned design/i,
      );
    } finally {
      storage.close();
      cold.close();
    }
  });
  it('uses the assigned copies for built-in twins and a deleted library design', async () => {
    const playerForce = force('player', [
      { unitId: atlas.id, rosterUnitId: 'second' },
      { unitId: DESIGN, rosterUnitId: 'saved' },
      { unitId: atlas.id, rosterUnitId: 'first' },
    ]);
    const builtIn = { unitRef: atlas.id, unitSource: 'canonical' as const };
    const prepared = await buildPreparedBattleData({
      playerForce,
      opponentForce: OPPONENT,
      pilots: [],
      campaignRoster: [
        rosterUnit('first', builtIn),
        rosterUnit('second', builtIn),
        rosterUnit('saved'),
      ],
      readCampaignDesign: async ({ unitId }) =>
        unitId === 'saved'
          ? {
              kind: 'bound',
              unitSource: 'custom',
              design: revision(22),
              digest: 'a'.repeat(64),
            }
          : {
              kind: 'bound',
              unitSource: 'canonical',
              digest: 'b'.repeat(64),
              design: {
                ...revision(unitId === 'first' ? 26 : 18),
                id: atlas.id,
              } as unknown as IFullUnit,
            },
    });
    expect(prepared.playerAdapted.map((unit) => unit.armor.left_arm)).toEqual([
      18, 22, 26,
    ]);
    expect(prepared.gameUnits[0]).not.toHaveProperty('customUnitDefinition');
    expect(leftArm(prepared.gameUnits[1].customUnitDefinition)).toBe(22);
    expect(prepared.gameUnits[2]).not.toHaveProperty('customUnitDefinition');
    expect(getById).not.toHaveBeenCalled();
    expect(getVersion).not.toHaveBeenCalled();
  });

  it('will not substitute a readable library version when the assignment is corrupt', async () => {
    await expect(
      buildPreparedBattleData({
        playerForce: force('player', [
          { unitId: DESIGN, rosterUnitId: 'saved' },
        ]),
        opponentForce: OPPONENT,
        pilots: [],
        campaignRoster: [rosterUnit('saved')],
        readCampaignDesign: () => ({
          kind: 'refused',
          message: 'Copy is corrupt',
        }),
      }),
    ).rejects.toThrow('Copy is corrupt');
    expect(getVersion).not.toHaveBeenCalled();
  });

  it('fights v1 and v2 twins of one design as their own pinned revisions, not the latest save', async () => {
    const prepared = await launch(
      [
        { unitId: DESIGN, rosterUnitId: 'roster-v1' },
        { unitId: DESIGN, rosterUnitId: 'roster-v2' },
      ],
      [
        rosterUnit('roster-v2', { sourceVersion: 2 }),
        rosterUnit('roster-v1', { sourceVersion: 1 }),
      ],
    );

    expect(prepared.playerAdapted.map((unit) => unit.armor.left_arm)).toEqual([
      34, 30,
    ]);
    const [first, second] = prepared.gameUnits;
    expect(leftArm(first.customUnitDefinition)).toBe(34);
    expect(leftArm(second.customUnitDefinition)).toBe(30);
    expect(getVersion.mock.calls).toEqual([
      [DESIGN, 1],
      [DESIGN, 2],
    ]);
    expect(getById).not.toHaveBeenCalled();
    expect(prepared.unitManifest).toEqual({
      [first.id]: { rosterUnitId: 'roster-v1' },
      [second.id]: { rosterUnitId: 'roster-v2' },
    });
  });

  it('recovers the launched revision after the latest save changes', async () => {
    const prepared = await launch(
      [{ unitId: DESIGN, rosterUnitId: 'roster-v1' }],
      [rosterUnit('roster-v1')],
    );
    expect(prepared.gameUnits[0].customUnitDefinition).not.toBe(
      prepared.playerAdapted[0].customUnitDefinition,
    );

    latest = revision(12);
    delete LIBRARY[1];
    try {
      const session = createGameSession(
        {
          mapRadius: 7,
          turnLimit: 30,
          victoryConditions: ['elimination'],
          optionalRules: [],
        },
        prepared.gameUnits,
      );
      const recovered = await deriveAdaptedUnitsFromSession(session, () =>
        Promise.resolve(latest),
      );
      expect(
        recovered.find((unit) => unit.side === GameSide.Player)?.armor.left_arm,
      ).toBe(34);
    } finally {
      LIBRARY[1] = revision(34);
    }
  });

  it('refuses a pinned revision that is missing instead of fighting the latest save', async () => {
    await expect(
      launch(
        [{ unitId: DESIGN, rosterUnitId: 'roster-v9' }],
        [rosterUnit('roster-v9', { sourceVersion: 9 })],
      ),
    ).rejects.toThrow(/version 9 is missing/);
    expect(getById).not.toHaveBeenCalled();
  });

  it.each<[string, readonly CampaignRosterBinding[] | null, RegExp]>([
    ['the roster is not loaded', null, /not loaded/],
    ['the roster unit is absent', [rosterUnit('roster-other')], /not uniquely/],
    [
      'the roster unit id is duplicated',
      [rosterUnit('roster-v1'), rosterUnit('roster-v1')],
      /not uniquely/,
    ],
    [
      'the roster unit names another design',
      [rosterUnit('roster-v1', { unitRef: 'custom-other-atlas' })],
      /is assigned 'custom-other-atlas'/,
    ],
    [
      'the roster unit claims a canonical source',
      [rosterUnit('roster-v1', { unitSource: 'canonical' })],
      /source does not match/,
    ],
    [
      'the pin is not a valid version',
      [rosterUnit('roster-v1', { sourceVersion: 0 })],
      /Invalid assigned version/,
    ],
  ])('refuses before adapting when %s', async (_case, roster, message) => {
    await expect(
      launch([{ unitId: DESIGN, rosterUnitId: 'roster-v1' }], roster),
    ).rejects.toThrow(message);
    expect(getById).not.toHaveBeenCalled();
  });
});

describe('behaviour kept outside pinned campaign slots', () => {
  it('skirmish custom units still read the current save and freeze it', async () => {
    const prepared = await launch([{ unitId: DESIGN }]);
    expect(prepared.playerAdapted[0].armor.left_arm).toBe(20);
    expect(leftArm(prepared.gameUnits[0].customUnitDefinition)).toBe(20);
    expect(getVersion).not.toHaveBeenCalled();
  });

  it('unversioned legacy roster units and unlinked campaign slots read the current save', async () => {
    const prepared = await launch(
      [{ unitId: DESIGN, rosterUnitId: 'roster-legacy' }, { unitId: DESIGN }],
      [rosterUnit('roster-legacy', { sourceVersion: undefined })],
    );
    expect(prepared.playerAdapted.map((unit) => unit.armor.left_arm)).toEqual([
      20, 20,
    ]);
    expect(getVersion).not.toHaveBeenCalled();
  });

  it('canonical roster units ignore the library version and carry no custom snapshot', async () => {
    const prepared = await launch(
      [{ unitId: 'atlas-as7-d', rosterUnitId: 'roster-atlas' }],
      [
        {
          unitId: 'roster-atlas',
          unitRef: 'atlas-as7-d',
          sourceVersion: 1,
        },
      ],
    );
    expect(prepared.playerAdapted[0].armor.left_arm).toBe(34);
    expect(prepared.gameUnits[0]).not.toHaveProperty('customUnitDefinition');
    expect(prepared.gameUnits[1]).not.toHaveProperty('customUnitDefinition');
    expect(getVersion).not.toHaveBeenCalled();
    expect(getById).not.toHaveBeenCalled();
  });
});
