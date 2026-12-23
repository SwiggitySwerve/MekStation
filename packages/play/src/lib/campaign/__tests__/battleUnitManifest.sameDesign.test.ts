/**
 * T1 forward path for two roster units of the SAME design with different
 * pilots: the launch manifest the session builder writes, the campaign
 * save/reload boundary, and the apply. Only one unit is damaged; the other
 * keeps its own condition, the pinned maxima of both survive, and a slot
 * reorder between launches never moves damage onto the twin.
 */
import type { IAdaptedUnit } from '@/engine/types';
import type { IPendingBattleUnitManifest } from '@/types/campaign/BattleUnitManifest';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';
import type {
  ICombatOutcome,
  IUnitCombatDelta,
} from '@/types/combat/CombatOutcome';
import type { IForce } from '@/types/force';
import type { IPilot } from '@/types/pilot';

import { adaptUnit } from '@/engine/adapters/CompendiumAdapter';
import { buildPreparedBattleData } from '@/lib/battle-session/preBattleSessionBuilder';
import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';
import { ForceRole, FormationLevel } from '@/types/campaign/enums';
import { Money } from '@/types/campaign/Money';
import {
  CombatEndReason,
  COMBAT_OUTCOME_VERSION,
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { ForcePosition, ForceStatus, ForceType } from '@/types/force';
import { GameSide } from '@/types/gameplay';

import { planOutcomeUnitWrites } from '../battleUnitManifest';
import { resolveMissingUnitMaxStates } from '../maxState/unitMaxStateResolver';
import {
  deserializeCampaignBody,
  serializeCampaign,
} from '../persistence/serializeCampaign';
import {
  createPostBattleProcessor,
  type ICampaignWithBattleState,
} from '../processors/postBattleProcessor';

const postBattleProcessor = createPostBattleProcessor(campaignDayStores);

jest.mock('@/engine/adapters/CompendiumAdapter', () => ({
  adaptUnit: jest.fn(),
}));
const adaptUnitMock = adaptUnit as jest.MockedFunction<typeof adaptUnit>;

const DESIGN = 'atlas-as7-d';
const ROSTER_A = 'roster-atlas-a';
const ROSTER_B = 'roster-atlas-b';
const PILOT_A = 'pilot-a';
const PILOT_B = 'pilot-b';
const TODAY = new Date('3025-06-15T00:00:00.000Z');

// Distinct pinned maxima per instance, so a swap or a re-derive shows.
const PINNED: Record<string, IUnitMaxState> = {
  [ROSTER_A]: {
    unitId: ROSTER_A,
    maxArmorPerLocation: { CT: 47 },
    maxStructurePerLocation: { CT: 31 },
    maxAmmoPerBin: { 'ac20-1': 5 },
  },
  [ROSTER_B]: {
    unitId: ROSTER_B,
    maxArmorPerLocation: { CT: 45 },
    maxStructurePerLocation: { CT: 31 },
    maxAmmoPerBin: { 'ac20-1': 10 },
  },
};

const pilots = [PILOT_A, PILOT_B].map(
  (id) =>
    ({
      id,
      name: id,
      skills: { gunnery: 4, piloting: 5 },
    }) as unknown as IPilot,
);

function force(
  slots: readonly { rosterUnitId?: string; pilotId: string }[],
  id = 'lance-1',
): IForce {
  return {
    id,
    name: id,
    forceType: ForceType.Lance,
    status: ForceStatus.Active,
    childIds: [],
    assignments: slots.map((slot, index) => ({
      id: `${id}-slot-${index + 1}`,
      pilotId: slot.pilotId,
      unitId: DESIGN,
      position: ForcePosition.Member,
      slot: index + 1,
      ...(slot.rosterUnitId ? { rosterUnitId: slot.rosterUnitId } : {}),
    })),
    stats: {} as never,
    createdAt: '3025-01-01T00:00:00Z',
    updatedAt: '3025-01-01T00:00:00Z',
  } as IForce;
}

async function launch(playerForce: IForce) {
  const prepared = await buildPreparedBattleData({
    playerForce,
    opponentForce: undefined,
    pilots,
  });
  const players = prepared.gameUnits.filter(
    (unit) => unit.side === GameSide.Player,
  );
  return { prepared, players };
}

function pending(
  units: IPendingBattleUnitManifest['units'],
): IPendingBattleUnitManifest {
  return { units, complete: true, recordedOn: TODAY.toISOString() };
}

function delta(
  unitId: string,
  pilotRef: string,
  armorCT: number,
): IUnitCombatDelta {
  return {
    unitId,
    side: GameSide.Player,
    pilotRef,
    destroyed: false,
    finalStatus:
      armorCT < 47 ? UnitFinalStatus.Damaged : UnitFinalStatus.Intact,
    armorRemaining: { CT: armorCT },
    internalsRemaining: { CT: 31 },
    destroyedLocations: [],
    destroyedComponents: [],
    heatEnd: 0,
    ammoRemaining: {},
    pilotState: {
      conscious: true,
      wounds: 0,
      killed: false,
      finalStatus: PilotFinalStatus.Active,
    },
  };
}

function outcome(
  matchId: string,
  deltas: readonly IUnitCombatDelta[],
): ICombatOutcome {
  return {
    version: COMBAT_OUTCOME_VERSION,
    matchId,
    contractId: null,
    scenarioId: null,
    endReason: CombatEndReason.Destruction,
    report: {
      version: 1,
      matchId,
      winner: GameSide.Player,
      reason: 'destruction',
      turnCount: 3,
      units: [],
      mvpUnitId: null,
      log: [],
    },
    unitDeltas: deltas,
    capturedAt: TODAY.toISOString(),
  };
}

function campaignWith(
  extra: Partial<ICampaignWithBattleState>,
): ICampaignWithBattleState {
  return {
    id: 'camp-twins',
    name: 'Twins',
    currentDate: TODAY,
    factionId: 'mercenary',
    forces: new Map(),
    rootForceId: 'root',
    missions: new Map(),
    finances: { transactions: [], balance: new Money(0) },
    factionStandings: {},
    shoppingList: { items: [] },
    options: createDefaultCampaignOptions(),
    campaignType: CampaignType.MERCENARY,
    createdAt: '3025-01-01T00:00:00Z',
    updatedAt: '3025-01-01T00:00:00Z',
    unitCombatStates: {},
    unitMaxStates: PINNED,
    ...extra,
  };
}

/** Save then reload through the JSON wire, as the server path does. */
function saveAndReload(
  campaign: ICampaignWithBattleState,
): ICampaignWithBattleState {
  const wire = JSON.parse(
    JSON.stringify(serializeCampaign(campaign as ICampaign)),
  );
  return deserializeCampaignBody(wire) as ICampaignWithBattleState;
}

function apply(campaign: ICampaignWithBattleState): ICampaignWithBattleState {
  return postBattleProcessor.process(campaign, TODAY)
    .campaign as ICampaignWithBattleState;
}

function armorCT(campaign: ICampaignWithBattleState, rosterUnitId: string) {
  return campaign.unitCombatStates[rosterUnitId]?.currentArmorPerLocation.CT;
}

describe('two roster units of the same design, different pilots (T1 forward path)', () => {
  beforeEach(() => {
    adaptUnitMock.mockReset();
    adaptUnitMock.mockImplementation(
      async (unitId, options) =>
        ({
          id: unitId,
          side: options?.side ?? GameSide.Player,
          // Deliberately NOT the pinned maxima: a re-derive would show.
          armor: { CT: 99 },
          structure: { CT: 99 },
          ammo: {},
        }) as unknown as IAdaptedUnit,
    );
  });

  it('the launch manifest names each twin by slot, not by design or pilot', async () => {
    const { prepared, players } = await launch(
      force([
        { rosterUnitId: ROSTER_A, pilotId: PILOT_A },
        { rosterUnitId: ROSTER_B, pilotId: PILOT_B },
      ]),
    );
    const ids = players.map((unit) => unit.id);
    expect(new Set(ids).size).toBe(2);
    expect(players.map((unit) => unit.unitRef)).toEqual([DESIGN, DESIGN]);
    expect(players.map((unit) => unit.pilotRef)).toEqual([PILOT_A, PILOT_B]);
    expect(prepared.unitManifest).toEqual({
      [ids[0]]: { rosterUnitId: ROSTER_A },
      [ids[1]]: { rosterUnitId: ROSTER_B },
    });
  });

  it('only the damaged twin is written, across save/reload before and after the apply, with pinned maxima intact', async () => {
    const { prepared, players } = await launch(
      force([
        { rosterUnitId: ROSTER_A, pilotId: PILOT_A },
        { rosterUnitId: ROSTER_B, pilotId: PILOT_B },
      ]),
    );
    const [slotA, slotB] = players.map((unit) => unit.id);

    // Launch recorded, battle finished, campaign saved and reloaded
    // before the day applies it.
    const reloaded = saveAndReload(
      campaignWith({
        battleUnitManifests: { m1: pending(prepared.unitManifest) },
        pendingBattleOutcomes: [
          outcome('m1', [delta(slotA, PILOT_A, 47), delta(slotB, PILOT_B, 12)]),
        ],
      }),
    );
    expect(reloaded.battleUnitManifests?.m1?.units).toEqual(
      prepared.unitManifest,
    );

    const applied = apply(reloaded);
    expect(armorCT(applied, ROSTER_B)).toBe(12);
    expect(armorCT(applied, ROSTER_A)).toBe(47);

    // And again after the apply: condition stays with its own roster unit.
    const after = saveAndReload(applied);
    expect(armorCT(after, ROSTER_B)).toBe(12);
    expect(armorCT(after, ROSTER_A)).toBe(47);
    expect(after.unitMaxStates).toEqual(PINNED);
    expect(
      after.recentlyAppliedOutcomes?.find((o) => o.matchId === 'm1')
        ?.unitManifest,
    ).toEqual(prepared.unitManifest);

    // Pinned maxima are never re-derived for either twin.
    await expect(
      resolveMissingUnitMaxStates(
        [
          { unitId: ROSTER_A, unitRef: DESIGN, unitSource: 'canonical' },
          { unitId: ROSTER_B, unitRef: DESIGN, unitSource: 'canonical' },
        ],
        after.unitMaxStates,
      ),
    ).resolves.toEqual({});
    expect(adaptUnitMock).toHaveBeenCalledTimes(2); // the two launch adapts only
  });

  it('a slot reorder after a reload never moves damage onto the twin', async () => {
    const first = await launch(
      force([
        { rosterUnitId: ROSTER_A, pilotId: PILOT_A },
        { rosterUnitId: ROSTER_B, pilotId: PILOT_B },
      ]),
    );
    const firstSlotOne = first.players[0].id;

    // Battle 1 (A in slot 1) is still pending when the lance is reordered
    // and relaunched with B in slot 1: the SAME session id now means B.
    const second = await launch(
      force([
        { rosterUnitId: ROSTER_B, pilotId: PILOT_B },
        { rosterUnitId: ROSTER_A, pilotId: PILOT_A },
      ]),
    );
    expect(second.players[0].id).toBe(firstSlotOne);
    expect(second.prepared.unitManifest[firstSlotOne]).toEqual({
      rosterUnitId: ROSTER_B,
    });

    const reloaded = saveAndReload(
      campaignWith({
        forces: new Map([
          [
            'lance-1',
            {
              id: 'lance-1',
              name: 'Twins',
              subForceIds: [],
              unitIds: [ROSTER_B, ROSTER_A],
              forceType: ForceRole.STANDARD,
              formationLevel: FormationLevel.LANCE,
              createdAt: TODAY.toISOString(),
              updatedAt: TODAY.toISOString(),
            },
          ],
        ]),
        battleUnitManifests: {
          m1: pending(first.prepared.unitManifest),
          m2: pending(second.prepared.unitManifest),
        },
        // Each battle damages only its slot-1 unit, under the same id.
        pendingBattleOutcomes: [
          outcome('m1', [delta(firstSlotOne, PILOT_A, 20)]),
          outcome('m2', [delta(firstSlotOne, PILOT_B, 9)]),
        ],
      }),
    );

    const applied = saveAndReload(apply(reloaded));
    expect(armorCT(applied, ROSTER_A)).toBe(20);
    expect(armorCT(applied, ROSTER_B)).toBe(9);
    expect(applied.unitMaxStates).toEqual(PINNED);
  });

  it('twins launched with no roster link are never attributed by design or slot after reload', async () => {
    const { prepared, players } = await launch(
      force([{ pilotId: PILOT_A }, { pilotId: PILOT_B }]),
    );
    expect(prepared.unitManifest).toEqual({});

    const reloaded = saveAndReload(
      campaignWith({
        pendingBattleOutcomes: [
          outcome('m-legacy', [
            delta(players[0].id, PILOT_A, 47),
            delta(players[1].id, PILOT_B, 12),
          ]),
        ],
      }),
    );
    const plan = planOutcomeUnitWrites(
      reloaded,
      reloaded.pendingBattleOutcomes![0],
    );
    expect(plan.writes).toEqual([]);
    expect(plan.errors).toEqual([]);
    expect(plan.unapplied.map((entry) => entry.reason)).toEqual([
      'legacy-not-attributed',
      'legacy-not-attributed',
    ]);

    const applied = apply(reloaded);
    expect(applied.unitCombatStates).toEqual({});
    expect(applied.unitMaxStates).toEqual(PINNED);
  });
});
