/**
 * A player edits a catalog Stuka STU-K5 in the aerospace editor, moving aft
 * armor to the nose at the same total, and saves it to the production
 * library. After a restart the server lists it as an aerospace combat unit,
 * the editor reopens the saved revision unchanged, and the server's
 * pinned-revision reader adapts it after a later revision restores the stock
 * armor. The real engine then plays one turn under player command: its hex
 * move and weapon attack are accepted, and replay rebuilds the same fighter.
 *
 * The saved design report says the fighter can fight but cannot join a Solo
 * campaign, and Solo's own design check accepts the catalog Stuka, so the
 * refusal is the saved custom family rule, not the fighter.
 *
 * Scope: this proves the engine's live handling of the saved fighter as it
 * stands (one hex move at safe thrust on the ground map, then fire). It does
 * not claim velocity, altitude or other flight rules.
 *
 * @spec openspec/changes/complete-designer-journey/specs/custom-unit-combat/spec.md
 * @spec openspec/specs/custom-unit-combat/spec.md
 * @spec openspec/specs/game-session-management/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 */
import { soloEnrollmentDesignRefusal } from '@/lib/campaign/authority/soloEnrollment';
import { readSavedDesignEligibility } from '@/services/units/savedDesignEligibility';
import {
  listServerCustomCombatRefs,
  readServerCustomCombatDefinition,
  readServerCustomCombatDefinitionVersion,
} from '@/services/units/serverCustomCombatDefinition';
import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { getUnitRepository } from '@/services/units/UnitRepository';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { UnitContract } from '@/types/contracts';
import {
  GameEventType,
  type IAttackDeclaredPayload,
  type IGameCreatedPayload,
  type IMovementDeclaredPayload,
} from '@/types/gameplay';
import { Era } from '@/types/temporal/Era';
import { assertSkirmishUnitReference } from '@/types/unit/CombatUnitFamily';
import { SavedDesignEligibilityReason } from '@/types/unit/SavedDesignEligibility';
import { parseUnitReference } from '@/types/unit/UnitIndex';
import { serializeCustomAerospaceState } from '@/utils/serialization/CustomUnitSerializer';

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
  saveToLibrary,
  useRestartableLibrary,
} from './savedCustomCombat.test-helpers';

const STUKA = 'aerospace:stuka-stu-k5';
const identity = {
  id: 'custom-stuka-lancer',
  chassis: 'Stuka',
  variant: 'Lancer',
  era: Era.DARK_AGE,
};

const restart = useRestartableLibrary('saved-aerospace-');

type ArcArmor = Readonly<Record<string, number>>;
const byArc = (unit: unknown): ArcArmor =>
  (unit as { readonly armor: { readonly byArc: ArcArmor } }).armor.byArc;

/** The editor's Stuka with 6 aft armor points moved to the nose. */
function lancerDefinition() {
  const state = aerospaceEditorState(STUKA);
  const armor = state.armorAllocation;
  return serializeCustomAerospaceState(
    {
      ...state,
      armorAllocation: {
        ...armor,
        [AerospaceLocation.NOSE]: armor[AerospaceLocation.NOSE] + 6,
        [AerospaceLocation.AFT]: armor[AerospaceLocation.AFT] - 6,
      },
    },
    identity,
  );
}

/** What the editor rebuilds and would save again from a stored record. */
function reopenInEditor(stored: unknown) {
  const definition = UnitContract.parse(stored);
  if (!isDefinitionForFamily('aerospace', definition))
    throw new Error('Stored record is not an aerospace definition');
  return serializeCustomAerospaceState(
    mapAerospaceDefinitionToState(definition),
    identity,
  );
}

describe('a saved custom aerospace fighter in real play', () => {
  it('saves, reopens after a restart and plays an engine turn under player command', async () => {
    const stock = byArc(catalog(STUKA));
    const saved = lancerDefinition();
    const ref = saveToLibrary(saved, 'aerospace');
    const libraryId = parseUnitReference(ref).id;
    restart();

    // Combat eligibility after reopening the library.
    expect(listServerCustomCombatRefs()).toEqual([ref]);
    expect(() => assertSkirmishUnitReference(ref)).not.toThrow();
    const snapshot = readServerCustomCombatDefinitionVersion(ref, 1);
    expect(snapshot).toMatchObject({
      id: libraryId,
      family: 'aerospace',
      unitType: 'Aerospace',
      subType: 'AerospaceFighter',
      tonnage: 100,
      chassis: 'Stuka',
      variant: 'Lancer',
      movement: { safeThrust: 5, maxThrust: 8 },
    });
    expect(byArc(snapshot)).toEqual({
      ...stock,
      NOSE: stock.NOSE + 6,
      AFT: stock.AFT - 6,
    });

    // The saved design report: combat yes, Solo refused for its family.
    expect(readSavedDesignEligibility(libraryId)).toEqual({
      designId: libraryId,
      name: 'Stuka Lancer',
      unitType: 'Aerospace',
      currentVersion: 1,
      combat: {
        eligible: true,
        message: 'The combat engine accepts this design.',
      },
      solo: {
        eligible: false,
        reason: SavedDesignEligibilityReason.FAMILY_NOT_ENROLLABLE,
        message: "Solo campaigns don't enroll saved Aerospace designs yet.",
        nextStep: 'Use a saved BattleMech to start a Solo campaign.',
      },
    });
    // Solo's own design check accepts the catalog Stuka in the same slot.
    expect(
      soloEnrollmentDesignRefusal({
        id: 'alpha',
        unitRef: STUKA,
        unitSource: 'canonical',
        name: 'Stuka STU-K5',
        tonnage: 100,
      }),
    ).toBeNull();

    // The editor reopens the stored revision unchanged.
    const stored = JSON.parse(getUnitRepository().getById(libraryId)!.data);
    expect(stored).toEqual(json(saved));
    expect(json(reopenInEditor(stored))).toEqual(stored);

    // The owner then saves revision 2 with the stock armor back. The latest
    // library read changes; the pinned revision 1 read does not.
    const edited = getUnitRepository().update(libraryId, {
      baseVersion: 1,
      data: serializeCustomAerospaceState(
        aerospaceEditorState(STUKA),
        identity,
      ),
    });
    expect(edited.success && edited.data?.version).toBe(2);
    expect(byArc(readServerCustomCombatDefinition(ref))).toEqual(stock);
    expect(readServerCustomCombatDefinitionVersion(ref, 1)).toEqual(snapshot);

    // Adaptation through the pinned server read carries the recorded copy.
    const adapted = await adaptPinned(ref);
    expect(adapted.customUnitDefinition).toEqual(snapshot);
    expect(adapted.aerospaceInit).toMatchObject({
      safeThrust: 5,
      maxThrust: 8,
      armorByArc: { nose: stock.NOSE + 6, aft: stock.AFT - 6 },
    });
    expect(adapted.weapons.length).toBeGreaterThan(0);

    // One real engine turn with the player's own commands.
    const session = openSession(adapted, ref, 'Lancer');
    const created = session.getSession().events[0]
      .payload as IGameCreatedPayload;
    const recorded = created.units.find((unit) => unit.id === PLAYER);
    expect(recorded?.unitRef).toBe(ref);
    expect(json(recorded?.customUnitDefinition)).toEqual(json(snapshot));
    // The battle opens with the saved revision 1 armor, not revision 2.
    const opening = session.getState().units[PLAYER];
    expect(opening.combatState?.kind).toBe('aero');
    expect(opening.armor).toEqual({
      nose: stock.NOSE + 6,
      leftWing: stock.LEFT_WING,
      rightWing: stock.RIGHT_WING,
      aft: stock.AFT - 6,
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

    // Replay from the recorded events rebuilds the same live fighter.
    const live = session.getState().units[PLAYER];
    expect(live.position).toEqual(turn.to);
    expect(live.combatState?.kind).toBe('aero');
    expectReplayRebuildsPlayer(session);
  }, 60_000);
});
