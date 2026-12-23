/**
 * Requested vs automatic fire on the same board. MegaMek 48fcb2f64a1b,
 * Compute.java:1319,1562-1568,7863-7878 and GameOptions.java:89,244.
 */
import type { IWeapon } from '@/simulation/ai/types';
import type { IGameEvent, WeaponFireMode } from '@/types/gameplay';

import { legalDeclaredTargetIdsForPrimarySelection } from '@/simulation/runner/phases/weaponAttackMountLegality';
import { GameEventType, RangeBracket } from '@/types/gameplay';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';
import { indirectTrajectoryBlockedReason } from '@/utils/gameplay/attackLegality';
import { declareAttack } from '@/utils/gameplay/gameSession';
import { SAMPLE_GROUNDED_DROPSHIP } from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import { buildWeaponAttacks } from '@/utils/gameplay/weaponAttackBuilder';

import { declareAuthoritativeAIAttack } from '../aiAttackDeclaration';
import { applyInteractiveSessionAttack } from '../InteractiveSession.actions.attack';
import { deriveCommittedAttackProjection } from '../InteractiveSession.actions.attackProjection';
import { makeGrid, newEvents } from './attackSessionFixtures';
import {
  declaration,
  inputFor,
  payloads,
  plan,
  simulate,
} from './rangedAttackAgreementFixtures';
import { battle, laser, missile } from './rangedProtoMechFixtures';

// A hill off the line makes the clear board recoverable by raw declarations.
const clear = makeGrid(8, [{ coord: { q: 5, r: 0 }, elevation: 2 }]);
const blocked = makeGrid(8, [{ coord: { q: 0, r: -2 }, elevation: 8 }]);
const details = 'Indirect fire impossible with direct LOS.';

function scenario(
  mode?: WeaponFireMode,
  grid = clear,
  weapons: readonly IWeapon[] = [missile],
) {
  const session = battle(5, { hits: 0, spotter: 1, grid });
  const modes = mode ? { [missile.id]: mode } : {};
  const input = {
    ...inputFor(session, weapons, grid),
    weaponModesByWeaponId: modes,
  };
  const weaponAttacks = buildWeaponAttacks(
    input.weaponIds,
    weapons,
    'p1',
    modes,
  );
  const projection = deriveCommittedAttackProjection({
    input,
    weaponAttacks,
    targetHex: session.currentState.units.e1.position,
  });
  return { session, input, weaponAttacks, projection };
}

function expectRefusal(events: readonly IGameEvent[]) {
  expect(events).toMatchObject([
    {
      type: GameEventType.AttackInvalid,
      payload: { reason: 'InvalidTarget', details, weaponId: missile.id },
    },
  ]);
}

describe('a selected indirect LRM trajectory on a clear line', () => {
  it('keeps the mortar and landed spheroid nose exceptions local to the clear-line check', () => {
    const { p1, e1 } = scenario().session.currentState.units;
    const ship = {
      ...p1,
      unitType: SAMPLE_GROUNDED_DROPSHIP.unitType,
      motionType: AerospaceMotionType.SPHEROID,
      combatState: undefined,
      isAirborne: false,
    };
    const request = {
      weaponId: missile.id,
      mode: 'Indirect',
      location: 'Nose',
    } as const;
    expect(
      indirectTrajectoryBlockedReason(
        p1,
        e1,
        { ...request, weaponId: 'mek-mortar-4-1' },
        true,
      ),
    ).toBeUndefined();
    expect(
      indirectTrajectoryBlockedReason(ship, e1, request, true),
    ).toBeUndefined();
    expect(
      indirectTrajectoryBlockedReason(
        ship,
        e1,
        { ...request, location: 'Aft' },
        true,
      ),
    ).toBe(details);
    expect(
      indirectTrajectoryBlockedReason(
        { ...ship, motionType: AerospaceMotionType.AERODYNE },
        e1,
        request,
        true,
      ),
    ).toBe(details);
    expect(
      indirectTrajectoryBlockedReason(
        { ...ship, isAirborne: true },
        e1,
        request,
        true,
      ),
    ).toBe(details);
  });

  it('shows a specific refusal without a target number', () => {
    const { projection } = scenario('Indirect');
    expect(projection).toMatchObject({
      attackable: false,
      attackInvalidReason: 'InvalidTarget',
      attackInvalidDetails: details,
      weaponIdsAvailable: [],
      weaponRangeOptions: [{ available: false, blockedReason: details }],
    });
    expect(projection?.toHitNumber).toBeUndefined();
  });

  it('refuses before a declaration, activation or ammo expenditure with a live or recovered grid', () => {
    const { session, input } = scenario('Indirect');
    for (const grid of [clear, undefined]) {
      const result = applyInteractiveSessionAttack({ ...input, grid });
      expectRefusal(newEvents(session, result));
      expect(result.currentState.units.p1).toEqual(
        session.currentState.units.p1,
      );
    }
  });

  it('checks a raw declaration against the recorded board', () => {
    const { session, weaponAttacks } = scenario('Indirect');
    const raw = declareAttack(
      session,
      'p1',
      'e1',
      weaponAttacks,
      5,
      RangeBracket.Long,
    );
    expectRefusal(newEvents(session, raw));
  });

  it.each([
    { weaponModes: { [missile.id]: 'Indirect' } },
    { indirectWeaponIds: [missile.id] },
    {
      weaponModes: { [missile.id]: 'ammo-mode' },
      indirectWeaponIds: [missile.id],
    },
  ])('cannot become a primary, spend a round or roll via %j', (modes) => {
    const { session, input } = scenario('Indirect');
    const attackEvent = plan(missile, modes);
    expect(
      legalDeclaredTargetIdsForPrimarySelection({
        currentState: session.currentState,
        events: session.events,
        unitId: 'p1',
        attackEvent,
        hydratedWeapons: [missile],
        weaponLookup: new Map([[missile.id, missile]]),
        grid: clear,
      }),
    ).toEqual([]);
    const runner = simulate(session, missile, attackEvent, 1, clear);
    expectRefusal(runner.events);
    expect(runner.d6Roller).not.toHaveBeenCalled();
    expect(runner.state.units.p1.ammoState?.bin.remainingRounds).toBe(12);
    expect(declareAuthoritativeAIAttack({ ...input, attackEvent })).toBe(
      session,
    );
  });

  it.each([false, true])(
    'keeps a legal direct sibling without rolling the rejected mount (reverse %s)',
    (reverse) => {
      const mounts = reverse ? [laser, missile] : [missile, laser];
      const { session, input, projection } = scenario(
        'Indirect',
        clear,
        mounts,
      );
      expect(projection).toMatchObject({
        attackable: true,
        weaponIdsAvailable: [laser.id],
        toHitNumber: 4,
      });
      const proposal = plan(missile, { indirectWeaponIds: [missile.id] });
      const attackEvent = {
        ...proposal,
        payload: { ...proposal.payload, weapons: input.weaponIds },
      };
      const runner = simulate(session, missile, attackEvent, 1, clear, mounts);
      const live = applyInteractiveSessionAttack(input);
      const bot = declareAuthoritativeAIAttack({ ...input, attackEvent });
      for (const events of [
        newEvents(session, live),
        newEvents(session, bot),
        runner.events,
      ]) {
        expect(declaration(events)).toMatchObject({
          weapons: [laser.id],
          toHitNumber: 4,
        });
      }
      expect(
        payloads(runner.events, GameEventType.AttackInvalid),
      ).toMatchObject([{ weaponId: missile.id, details }]);
      expect(runner.d6Roller).toHaveBeenCalledTimes(2);
      expect(runner.state.units.p1.ammoState?.bin.remainingRounds).toBe(12);
    },
  );

  it.each([undefined, 'Direct'] as const)(
    'preserves direct C3 prices for %s',
    (mode) => {
      const { session, input, projection } = scenario(mode);
      expect(projection).toMatchObject({
        attackable: true,
        toHitNumber: 4,
        c3BenefitApplied: true,
      });
      const attackEvent = plan(
        missile,
        mode ? { weaponModes: { [missile.id]: mode } } : {},
      );
      for (const events of [
        newEvents(session, applyInteractiveSessionAttack(input)),
        newEvents(
          session,
          declareAuthoritativeAIAttack({ ...input, attackEvent }),
        ),
        simulate(session, missile, attackEvent, 1, clear).events,
      ]) {
        expect(declaration(events).toHitNumber).toBe(4);
        expect(
          payloads(events, GameEventType.IndirectFireSpotterSelected),
        ).toEqual([]);
      }
    },
  );
});

describe('a blocked line with a valid spotter', () => {
  // ComputeToHit.java:405-447, 48fcb2f64 applies LOS to each mount.
  it.each([
    { sibling: laser, mode: undefined },
    { sibling: laser, mode: 'Indirect' as const },
    { sibling: { ...missile, id: 'lrm-10-2' }, mode: 'Direct' as const },
  ])(
    'drops only the blocked $sibling.id ($mode), in either order',
    ({ sibling, mode }) => {
      for (const mounts of [
        [missile, sibling],
        [sibling, missile],
      ]) {
        const session = battle(5, { hits: 0, spotter: 1, grid: blocked });
        const modes = mode ? { [sibling.id]: mode } : {};
        const input = {
          ...inputFor(session, mounts, blocked),
          weaponModesByWeaponId: modes,
        };
        const weaponAttacks = buildWeaponAttacks(
          input.weaponIds,
          mounts,
          'p1',
          modes,
        );
        const projection = deriveCommittedAttackProjection({
          input,
          weaponAttacks,
          targetHex: session.currentState.units.e1.position,
        });
        const proposal = plan(missile, { weaponModes: modes });
        const attackEvent = {
          ...proposal,
          payload: { ...proposal.payload, weapons: input.weaponIds },
        };
        const runner = simulate(
          session,
          missile,
          attackEvent,
          1,
          blocked,
          mounts,
        );
        expect(declaration(runner.events)).toMatchObject({
          weapons: [missile.id],
          toHitNumber: 9,
        });
        expect(runner.d6Roller).toHaveBeenCalledTimes(2);
        expect(
          payloads(runner.events, GameEventType.AttackInvalid),
        ).toMatchObject([{ weaponId: sibling.id, reason: 'NoLineOfSight' }]);
        expect(projection).toMatchObject({
          attackable: true,
          weaponIdsAvailable: [missile.id],
          indirectFireSpotterId: 'p2',
          toHitNumber: 9,
        });
        const unavailable = projection?.weaponRangeOptions?.find(
          (option) => option.weaponId === sibling.id,
        );
        expect(unavailable).toMatchObject({
          available: false,
          blockedReason: expect.any(String),
        });
        expect(unavailable?.toHitNumber).toBeUndefined();
        for (const result of [
          applyInteractiveSessionAttack(input),
          applyInteractiveSessionAttack({ ...input, grid: undefined }),
          declareAuthoritativeAIAttack({ ...input, attackEvent }),
        ]) {
          const events = newEvents(session, result);
          expect(declaration(events)).toMatchObject({
            weapons: [missile.id],
            toHitNumber: 9,
            weaponAttacks: [{ weaponId: missile.id, mode: 'Indirect' }],
          });
          expect(
            payloads(events, GameEventType.IndirectFireSpotterSelected),
          ).toMatchObject([{ weaponId: missile.id, spotterId: 'p2' }]);
        }
      }
    },
  );

  it('does not price an explicitly direct launcher as indirect in the projection', () => {
    const { projection } = scenario('Direct', blocked);
    expect(projection).toMatchObject({
      attackable: false,
      attackInvalidReason: 'NoLineOfSight',
    });
    expect(projection?.toHitNumber).toBeUndefined();
  });
  it.each([undefined, 'Indirect'] as const)(
    'records the elected trajectory for %s',
    (mode) => {
      const { session, input, projection } = scenario(mode, blocked);
      expect(projection).toMatchObject({
        attackable: true,
        indirectFireSpotterId: 'p2',
        toHitNumber: 9,
      });
      const result = applyInteractiveSessionAttack(input);
      const events = newEvents(session, result);
      expect(declaration(events).weaponAttacks).toMatchObject([
        { weaponId: missile.id, mode: 'Indirect', toHitNumber: 9 },
      ]);
      expect(
        payloads(events, GameEventType.IndirectFireSpotterSelected),
      ).toMatchObject([{ weaponId: missile.id, spotterId: 'p2' }]);
    },
  );
});
