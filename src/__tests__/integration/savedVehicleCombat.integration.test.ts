/**
 * A player edits a catalog Manticore in the vehicle editor, moving rear armor
 * to the front at the same total, and saves it to the production library.
 * After a restart the server lists it as a combat vehicle, the editor reopens
 * the saved revision unchanged, and the server's pinned-revision reader adapts
 * it. The real engine then plays one full turn: the player's own movement and
 * weapon attack are accepted, and replay rebuilds the same vehicle state.
 *
 * Solo campaign enrollment refuses saved non-BattleMech designs. A catalog
 * vehicle in the same company still enrolls, so the refusal is the saved
 * custom family rule, not the vehicle itself.
 *
 * @spec openspec/specs/custom-unit-combat/spec.md
 * @spec openspec/changes/complete-designer-journey/specs/custom-unit-combat/spec.md
 * @spec openspec/specs/unit-entity-model/spec.md
 * @spec openspec/specs/game-session-management/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 */
import type { SoloEnrollment } from '@/types/campaign/SoloEnrollment';

import {
  type AssignedConstruction,
  adaptAssignedConstruction,
} from '@/engine/adapters/adaptAssignedDesign';
import { soloDatabase } from '@/lib/campaign/authority/soloAuthority';
import { enrollSoloWorkspace } from '@/lib/campaign/authority/soloWorkspace';
import { unitMaxStateFromAdapted } from '@/lib/campaign/maxState/unitMaxStateResolver';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { resolveAssignedConstruction } from '@/services/campaignPersistence/resolveAssignedConstruction';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import {
  listServerCustomCombatRefs,
  readServerCustomCombatDefinition,
  readServerCustomCombatDefinitionVersion,
} from '@/services/units/serverCustomCombatDefinition';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { getUnitRepository } from '@/services/units/UnitRepository';
import { soloEnrollmentSchema } from '@/types/campaign/SoloEnrollment';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import {
  GameEventType,
  type IAttackDeclaredPayload,
  type IGameCreatedPayload,
  type IMovementDeclaredPayload,
} from '@/types/gameplay';
import { Era } from '@/types/temporal/Era';
import { assertSkirmishUnitReference } from '@/types/unit/CombatUnitFamily';
import { parseUnitReference } from '@/types/unit/UnitIndex';
import {
  serializeCustomAerospaceState,
  serializeCustomVehicleState,
} from '@/utils/serialization/CustomUnitSerializer';

import {
  freshAccess,
  twoUnitCompany,
} from '../../lib/campaign/battle/__tests__/soloOperationsFixture';
import {
  OPPONENT,
  PLAYER,
  adaptPinned,
  aerospaceEditorState,
  catalog,
  expectReplayRebuildsPlayer,
  json,
  ofType,
  openSession,
  playPlayerTurn,
  playerAttacksResolved,
  saveToLibrary as save,
  useRestartableLibrary,
} from './savedCustomCombat.test-helpers';

const MANTICORE = 'vehicles:manticore-heavy-tank';
const STUKA = 'aerospace:stuka-stu-k5';
const identity = {
  id: 'custom-manticore-bulwark',
  chassis: 'Manticore',
  variant: 'Bulwark',
  era: Era.DARK_AGE,
};

const restart = useRestartableLibrary('saved-vehicle-');

/** The editor's Manticore with 6 rear armor points moved to the front. */
function bulwarkDefinition() {
  const state = mapToVehicleState(catalog(MANTICORE));
  const armor = state.armorAllocation;
  return serializeCustomVehicleState(
    {
      ...state,
      armorAllocation: {
        ...armor,
        [VehicleLocation.FRONT]: armor[VehicleLocation.FRONT] + 6,
        [VehicleLocation.REAR]: armor[VehicleLocation.REAR] - 6,
      },
    },
    identity,
  );
}

function saveStuka(): string {
  return save(
    serializeCustomAerospaceState(aerospaceEditorState(STUKA), {
      ...identity,
      id: 'custom-stuka-bulwark',
      chassis: 'Stuka',
    }),
    'aerospace',
  );
}

describe('a saved custom vehicle in real play', () => {
  it('saves, reopens after a restart and plays a full engine turn under player command', async () => {
    const saved = bulwarkDefinition();
    const ref = save(saved, 'vehicles');
    const libraryId = parseUnitReference(ref).id;
    restart();

    // Combat eligibility after reopening the library.
    expect(listServerCustomCombatRefs()).toEqual([ref]);
    expect(() => assertSkirmishUnitReference(ref)).not.toThrow();
    const snapshot = readServerCustomCombatDefinitionVersion(ref, 1);
    expect(snapshot).toMatchObject({
      id: libraryId,
      family: 'vehicles',
      motionType: 'Tracked',
      tonnage: 60,
      chassis: 'Manticore',
      variant: 'Bulwark',
    });
    const stock = catalog(MANTICORE).armor as unknown as {
      readonly byLocation: Readonly<Record<string, number>>;
    };
    const { byLocation } = (
      snapshot as unknown as {
        readonly armor: {
          readonly byLocation: Readonly<Record<string, number>>;
        };
      }
    ).armor;
    expect(byLocation.FRONT).toBe(stock.byLocation.FRONT + 6);
    expect(byLocation.REAR).toBe(stock.byLocation.REAR - 6);

    // The editor reopens the stored revision unchanged.
    const stored = JSON.parse(getUnitRepository().getById(libraryId)!.data);
    expect(stored).toEqual(json(saved));
    expect(
      json(serializeCustomVehicleState(mapToVehicleState(stored), identity)),
    ).toEqual(stored);

    // The owner then saves revision 2 with the stock armor back. The latest
    // library read changes; the pinned revision 1 read does not.
    const edited = getUnitRepository().update(libraryId, {
      baseVersion: 1,
      data: serializeCustomVehicleState(
        mapToVehicleState(catalog(MANTICORE)),
        identity,
      ),
    });
    expect(edited.success && edited.data?.version).toBe(2);
    expect(
      (
        readServerCustomCombatDefinition(ref) as unknown as {
          readonly armor: {
            readonly byLocation: Readonly<Record<string, number>>;
          };
        }
      ).armor.byLocation.FRONT,
    ).toBe(stock.byLocation.FRONT);
    expect(readServerCustomCombatDefinitionVersion(ref, 1)).toEqual(snapshot);

    // Adaptation through the pinned server read carries the recorded copy.
    const adapted = await adaptPinned(ref);
    expect(adapted.customUnitDefinition).toEqual(snapshot);
    expect(adapted.weapons.length).toBeGreaterThan(0);

    // One real engine turn with the player's own commands.
    const session = openSession(adapted, ref, 'Bulwark');
    const created = session.getSession().events[0]
      .payload as IGameCreatedPayload;
    const recorded = created.units.find((unit) => unit.id === PLAYER);
    expect(recorded?.unitRef).toBe(ref);
    expect(json(recorded?.customUnitDefinition)).toEqual(json(snapshot));
    expect(session.getState().units[PLAYER].combatState?.kind).toBe('vehicle');
    // The battle opens with the saved revision 1 armor, not revision 2.
    expect(session.getState().units[PLAYER].armor).toMatchObject({
      Front: stock.byLocation.FRONT + 6,
      Rear: stock.byLocation.REAR - 6,
    });

    const turn = playPlayerTurn(session);
    const [declared] = ofType(turn.moved, GameEventType.MovementDeclared);
    expect(declared?.payload).toMatchObject({
      unitId: PLAYER,
      to: turn.to,
      mpUsed: 1,
    } satisfies Partial<IMovementDeclaredPayload>);
    const [attack] = ofType(turn.attacked, GameEventType.AttackDeclared);
    expect(attack?.payload).toMatchObject({
      attackerId: PLAYER,
      targetId: OPPONENT,
    } satisfies Partial<IAttackDeclaredPayload>);
    expect(
      playerAttacksResolved([...turn.attacked, ...turn.resolved]).length,
    ).toBeGreaterThan(0);
    expect(session.getState().turn).toBe(2);

    // Replay from the recorded events rebuilds the same live vehicle.
    expect(session.getState().units[PLAYER].position).toEqual(turn.to);
    expectReplayRebuildsPlayer(session);
  }, 60_000);
});

describe('solo campaign enrollment', () => {
  function companyWith(unit: SoloEnrollment['selectedUnits'][number]) {
    const company = twoUnitCompany();
    return soloEnrollmentSchema.parse({
      ...company,
      selectedUnits: [unit, company.selectedUnits[1]],
    });
  }

  it.each([
    ['vehicle', () => save(bulwarkDefinition(), 'vehicles')],
    ['aerospace fighter', saveStuka],
  ])('refuses a saved custom %s and commits nothing', (_label, saveDesign) => {
    const ref = saveDesign();
    // Every earlier enrollment step accepts this revision: it resolves,
    // adapts with its recorded copy and yields construction limits. Only
    // the saved custom family rule is left to refuse it.
    const data = resolveAssignedConstruction(soloDatabase(), {
      unitRef: ref,
      unitSource: 'custom',
      sourceVersion: 1,
    });
    expect(data).not.toBeNull();
    const design = JSON.parse(data!);
    const adapted = adaptAssignedConstruction(ref, {
      unitSource: 'custom',
      design,
    } as AssignedConstruction);
    expect(adapted.customUnitDefinition).toMatchObject({
      family: parseUnitReference(ref).family,
    });
    expect(() => unitMaxStateFromAdapted('alpha', adapted)).not.toThrow();
    const tonnage: number = design.tonnage;
    const access = freshAccess();
    expect(() =>
      enrollSoloWorkspace(
        access,
        companyWith({
          id: 'alpha',
          unitRef: ref,
          unitSource: 'custom',
          sourceVersion: 1,
          name: 'Saved Bulwark',
          tonnage,
        }),
        'snapshot',
      ),
    ).toThrow(
      `Design ${ref} for "Saved Bulwark" is unavailable or unsupported.`,
    );
    expect(getPilotRepository().list()).toHaveLength(0);
    expect(readCampaign(access.campaignId).kind).toBe('not_found');
    const pinned = soloDatabase()
      .prepare('SELECT COUNT(*) AS n FROM campaign_unit_assignment')
      .get() as { readonly n: number };
    expect(pinned.n).toBe(0);
  });

  it('still enrolls the catalog Manticore in the same company slot', () => {
    const access = freshAccess();
    enrollSoloWorkspace(
      access,
      companyWith({
        id: 'alpha',
        unitRef: MANTICORE,
        unitSource: 'canonical',
        name: 'Manticore Heavy Tank',
        tonnage: 60,
      }),
      'snapshot',
    );
    const read = readCampaign(access.campaignId);
    if (read.kind !== 'ok') throw new Error(read.kind);
    expect(read.record.body.rosterProjection?.units[0]).toMatchObject({
      unitId: 'alpha',
      unitRef: MANTICORE,
      unitSource: 'canonical',
    });
  });
});
