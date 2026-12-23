/**
 * MegaMek 48fcb2f64a1b, Compute.java:1558-1650,2519-2526.
 * These cases enter through the recorded combat state, never a forged TN.
 */
import type { IWeapon } from '@/simulation/ai/types';
import type { IGameSession, IGameEvent } from '@/types/gameplay';

import { withAttackSight } from '@/simulation/ai/AIAttackSight';
import { selectPlannableWeapons } from '@/simulation/ai/AttackAIWeaponSelection';
import { toAIUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import { GameEventType, RangeBracket } from '@/types/gameplay';
import { declareAttack } from '@/utils/gameplay/gameSession';
import { buildWeaponAttacks } from '@/utils/gameplay/weaponAttackBuilder';

import { declareAuthoritativeAIAttack } from '../aiAttackDeclaration';
import { applyInteractiveSessionAttack } from '../InteractiveSession.actions.attack';
import { deriveCommittedAttackProjection } from '../InteractiveSession.actions.attackProjection';
import { makeGrid, newEvents } from './attackSessionFixtures';
import {
  declaration,
  expectRebuild,
  forecast,
  inputFor,
  payloads,
  plan,
  resolveRecoveredPhase,
  simulate,
} from './rangedAttackAgreementFixtures';
import {
  battle,
  board,
  laser,
  longer,
  missile,
} from './rangedProtoMechFixtures';

function projection(
  session: IGameSession,
  weapons: readonly IWeapon[] = [laser],
  grid = board,
  indirect = false,
) {
  const input = inputFor(session, weapons, grid);
  return deriveCommittedAttackProjection({
    input,
    weaponAttacks: buildWeaponAttacks(
      input.weaponIds,
      weapons,
      'p1',
      indirect ? { [missile.id]: 'Indirect' } : undefined,
    ),
    targetHex: session.currentState.units.e1.position,
  });
}

function planned(
  session: IGameSession,
  weapons: readonly IWeapon[] = [laser],
  grid = board,
) {
  const { p1, e1 } = session.currentState.units;
  const target = toAIUnitState(e1, []);
  const ai = withAttackSight(toAIUnitState(p1, weapons), [target], grid, {
    currentState: session.currentState,
    events: session.events,
    optionalRules: session.config.optionalRules,
    rosterUnits: session.units,
  });
  return selectPlannableWeapons(ai, target, { grid }).map((w) => w.id);
}

function expectRefusal(events: readonly IGameEvent[]) {
  expect(events.map((e) => e.type)).toEqual([GameEventType.AttackInvalid]);
  expect(events[0].payload).toMatchObject({ reason: 'OutOfRange' });
}

describe('ProtoMech head damage across live attack surfaces', () => {
  const denied = [
    { distance: 5, label: 'long', hits: 2 },
    { distance: 7, label: 'extreme', hits: 2 },
    {
      distance: 5,
      label: 'head destroyed without separate criticals',
      hits: 'destroyed',
    },
    { distance: 7, label: 'extreme with a Long spotter', spotter: 5 },
    { distance: 5, label: 'lost spotter', spotter: 1, loss: 'unit' },
    { distance: 5, label: 'ECM-disrupted spotter', spotter: 1, loss: 'ecm' },
    {
      distance: 5,
      label: 'destroyed C3 equipment',
      spotter: 1,
      loss: 'equipment',
    },
  ] as const;
  it.each(denied)(
    'removes $label from map options and bot choices',
    (options) => {
      const session = battle(options.distance, options);
      expect(projection(session)).toMatchObject({
        attackable: false,
        attackInvalidReason: 'OutOfRange',
        weaponIdsAvailable: [],
        weaponRangeOptions: [{ weaponId: laser.id, available: false }],
      });
      expect(planned(session)).toEqual([]);
      expect(forecast(session, laser)).toBe(13);
    },
  );
  it.each(denied)(
    'refuses $label before a roll, ammo expenditure or activation',
    (options) => {
      const session = battle(options.distance, options);
      const input = inputFor(session, [laser]);
      const live = applyInteractiveSessionAttack(input);
      const bot = declareAuthoritativeAIAttack({
        ...input,
        attackEvent: plan(laser),
      });
      const runner = simulate(session, laser);
      expectRefusal(newEvents(session, live));
      // The complete-game bot holds fire on a rejected proposal (aiAttackDeclaration.ts).
      expect(bot).toBe(session);
      expectRefusal(runner.events);
      expect(runner.d6Roller).not.toHaveBeenCalled();
      expect(live.currentState.units.p1).toEqual(session.currentState.units.p1);
    },
  );

  it('rejects a raw declaration even when supplied an optimistic volley bracket', () => {
    const session = battle(5);
    const result = declareAttack(
      session,
      'p1',
      'e1',
      buildWeaponAttacks([laser.id], [laser]),
      5,
      RangeBracket.Short,
    );
    expectRefusal(newEvents(session, result));
  });
  it('rejects the individual runner mount without consuming random draws', () => {
    const session = battle(5);
    const runner = simulate(session, laser);
    expectRefusal(runner.events);
    expect(runner.d6Roller).not.toHaveBeenCalled();
  });

  it.each([
    { distance: 5, hits: 0, tn: 8 },
    { distance: 5, hits: 1, tn: 9 },
    { distance: 2, hits: 2, tn: 6 },
    { distance: 4, hits: 'destroyed', tn: 8 },
    { distance: 5, spotter: 1, tn: 6 },
    { distance: 7, spotter: 1, tn: 8 },
    { distance: 7, spotter: 3, tn: 10 },
  ] as const)(
    'keeps legal shots at the same TN in every path %j',
    (options) => {
      const session = battle(options.distance, options);
      const input = inputFor(session, [laser]);
      const live = applyInteractiveSessionAttack(input);
      const bot = declareAuthoritativeAIAttack({
        ...input,
        attackEvent: plan(laser),
      });
      const runner = simulate(session, laser);
      expect(projection(session)).toMatchObject({
        attackable: true,
        toHitNumber: options.tn,
        weaponIdsAvailable: [laser.id],
      });
      for (const events of [
        newEvents(session, live),
        newEvents(session, bot),
        runner.events,
      ]) {
        const shot = declaration(events);
        expect(shot.toHitNumber).toBe(options.tn);
        expect(shot.modifiers.every((m) => Number.isFinite(m.value))).toBe(
          true,
        );
      }
      expect(planned(session)).toEqual([laser.id]);
      expect(forecast(session, laser)).toBe(options.tn);
    },
  );
  it.each([false, true])(
    'keeps only the legal Medium mount in a mixed volley (reverse %s)',
    (reverse) => {
      const session = battle(5);
      const mounts = reverse ? [longer, laser] : [laser, longer];
      const live = applyInteractiveSessionAttack(inputFor(session, mounts));
      expect(declaration(newEvents(session, live))).toMatchObject({
        weapons: [longer.id],
        toHitNumber: 8,
      });
      expect(projection(session, mounts)).toMatchObject({
        weaponIdsAvailable: [longer.id],
        toHitNumber: 8,
        attackable: true,
      });
      expect(planned(session, mounts)).toEqual([longer.id]);
      const proposal = plan(mounts[0]);
      const runner = simulate(
        session,
        mounts[0],
        {
          ...proposal,
          payload: { ...proposal.payload, weapons: mounts.map((w) => w.id) },
        },
        1,
        board,
        mounts,
      );
      expect(declaration(runner.events).weapons).toEqual([longer.id]);
      expect(
        payloads(runner.events, GameEventType.AttackInvalid),
      ).toMatchObject([{ reason: 'OutOfRange', weaponId: laser.id }]);
      expect(runner.d6Roller).toHaveBeenCalledTimes(2);
    },
  );
  it.each([false, true])(
    'prices two same-category C3 benefits separately in a recovered volley (reverse %s)',
    (reverse) => {
      const session = battle(7, { spotter: 3 });
      const weapons = reverse ? [longer, laser] : [laser, longer];
      const input = inputFor(session, weapons);
      const interactive = applyInteractiveSessionAttack(input);
      const raw = declareAttack(
        session,
        'p1',
        'e1',
        buildWeaponAttacks(input.weaponIds, weapons),
        7,
        RangeBracket.Long,
      );
      const expected = reverse ? [6, 10] : [10, 6];
      for (const after of [interactive, raw]) {
        const shot = declaration(newEvents(session, after));
        expect(
          shot.weaponAttacks?.map((w) => w.toHitNumber ?? shot.toHitNumber),
        ).toEqual(expected);
        expect(shot.toHitNumber).toBe(6);
        expectRebuild(after.events, after, 'p1');
      }
      expect(
        projection(session, weapons)?.weaponRangeOptions.map(
          (w) => w.toHitNumber,
        ),
      ).toEqual(expected);
      const proposal = plan(weapons[0]);
      const runner = simulate(
        session,
        weapons[0],
        {
          ...proposal,
          payload: { ...proposal.payload, weapons: input.weaponIds },
        },
        1,
        board,
        weapons,
      );
      expect(
        payloads(runner.events, GameEventType.AttackDeclared),
      ).toMatchObject(expected.map((toHitNumber) => ({ toHitNumber })));
      const { engine, die } = resolveRecoveredPhase(interactive, [1, 1, 1, 1]);
      expect(
        payloads(engine.getSession().events, GameEventType.AttackResolved),
      ).toMatchObject(expected.map((toHitNumber) => ({ toHitNumber })));
      expect(die).toHaveBeenCalledTimes(4);
    },
  );
  it('does not give the spotter bonus to an indirect mount with one sensor hit', () => {
    const grid = makeGrid(8, [{ coord: { q: 0, r: -2 }, elevation: 8 }]);
    const session = battle(5, { hits: 1, spotter: 1, grid });
    const input = {
      ...inputFor(session, [missile], grid),
      weaponModesByWeaponId: { [missile.id]: 'Indirect' as const },
    };
    expect(projection(session, [missile], grid, true)).toMatchObject({
      attackable: true,
      toHitNumber: 10,
      indirectFireSpotterId: 'p2',
      indirectFireToHitPenalty: 1,
    });
    const live = applyInteractiveSessionAttack(input);
    const proposal = plan(missile, { indirectWeaponIds: [missile.id] });
    const bot = declareAuthoritativeAIAttack({
      ...input,
      attackEvent: proposal,
    });
    const runner = simulate(session, missile, proposal, 1, grid);
    for (const events of [
      newEvents(session, live),
      newEvents(session, bot),
      runner.events,
    ]) {
      const shot = declaration(events);
      expect(shot.toHitNumber).toBe(10);
      expect(shot.modifiers).toContainEqual(
        expect.objectContaining({ name: 'Indirect fire', value: 1 }),
      );
      expect(shot.modifiers.some((m) => m.name === 'C3 Network')).toBe(false);
      expect(
        payloads(events, GameEventType.IndirectFireSpotterSelected),
      ).toMatchObject([{ spotterId: 'p2' }]);
    }
    const { engine, die } = resolveRecoveredPhase(live, [1, 1]);
    expect(
      payloads(engine.getSession().events, GameEventType.AttackResolved),
    ).toMatchObject([{ toHitNumber: 10 }]);
    expect(die).toHaveBeenCalledTimes(2);
  });
  it('excludes only the blocked spotter when PLAYTEST_3 requires sight', () => {
    const grid = makeGrid(8, [{ coord: { q: 1, r: -5 }, elevation: 8 }]);
    const unrestricted = battle(5, { spotter: 2, grid });
    const strict = battle(5, { spotter: 2, grid, playtest: true });
    expect(projection(unrestricted, [laser], grid)?.toHitNumber).toBe(6);
    expect(planned(unrestricted, [laser], grid)).toEqual([laser.id]);
    expect(projection(strict, [laser], grid)?.attackInvalidReason).toBe(
      'OutOfRange',
    );
    expect(planned(strict, [laser], grid)).toEqual([]);
    expectRefusal(
      newEvents(
        strict,
        applyInteractiveSessionAttack(inputFor(strict, [laser], grid)),
      ),
    );
    expectRefusal(simulate(strict, laser, plan(laser), 1, grid).events);
  });
  it.each([false, true])(
    'cannot use C3 for an indirect shot (forced by terrain %s)',
    (forced) => {
      const grid = forced
        ? makeGrid(8, [{ coord: { q: 0, r: -2 }, elevation: 8 }])
        : board;
      const session = battle(5, { spotter: 2, grid });
      const input = inputFor(session, [missile], grid);
      const requested = forced
        ? {}
        : { weaponModesByWeaponId: { [missile.id]: 'Indirect' as const } };
      const attack = plan(
        missile,
        forced ? {} : { indirectWeaponIds: [missile.id] },
      );
      expectRefusal(
        newEvents(
          session,
          applyInteractiveSessionAttack({ ...input, ...requested }),
        ),
      );
      const runner = simulate(session, missile, attack, 1, grid);
      expectRefusal(runner.events);
      expect(runner.d6Roller).not.toHaveBeenCalled();
      expect(runner.state.units.p1.ammoState?.bin.remainingRounds).toBe(12);
      expect(
        projection(session, [missile], grid, !forced)?.attackInvalidReason,
      ).toBe('OutOfRange');
      if (forced) expect(planned(session, [missile], grid)).toEqual([]);
    },
  );
  it('recovers a C3-rescued Extreme shot priced at Long and consumes just its miss dice', () => {
    const session = battle(7, { spotter: 3 });
    const declared = applyInteractiveSessionAttack(inputFor(session, [laser]));
    const { engine, die } = resolveRecoveredPhase(declared, [4, 5]);
    const recovered = engine.getSession();
    expect(
      payloads(recovered.events, GameEventType.AttackResolved),
    ).toMatchObject([{ toHitNumber: 10, hit: false }]);
    expect(die).toHaveBeenCalledTimes(2);
    expectRebuild(recovered.events, recovered, 'p1');
  });
});
