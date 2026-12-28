import { withUnitState } from '@/__tests__/helpers/sessionState';
import { type IGameSession, RangeBracket } from '@/types/gameplay';

import { declareAttack } from '../gameSessionCore';
import {
  buildMediumLaserAttack,
  firstAttackDeclaredPayload,
  setupWeaponAttackSession,
} from './declareAttack.test-helpers';

describe('declareAttack to-hit state hydration', () => {
  it('keeps Pain Resistance from reducing declared ranged wound penalties', () => {
    const session = setupWeaponAttackSession();
    const hydratedSession = withUnitState(session, 'attacker', {
      ...session.currentState.units.attacker,
      abilities: ['pain-resistance'],
      pilotWounds: 2,
    });

    const result = declareAttack(
      hydratedSession,
      'attacker',
      'target',
      [buildMediumLaserAttack()],
      3,
      RangeBracket.Short,
    );

    const payload = firstAttackDeclaredPayload(result);
    expect(payload.toHitNumber).toBe(6);
    expect(payload.modifiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'Pilot Wounds',
          value: 2,
          source: 'other',
        }),
      ]),
    );
  });

  it('threads pilot SPA and quirk state into declared to-hit modifiers', () => {
    const session = setupWeaponAttackSession();
    const hydratedSession: IGameSession = {
      ...session,
      currentState: {
        ...session.currentState,
        units: {
          ...session.currentState.units,
          attacker: {
            ...session.currentState.units.attacker,
            abilities: ['weapon-specialist'],
            designatedWeaponType: 'Medium Laser',
            unitQuirks: ['improved_targeting_short'],
            weaponQuirks: { 'medium-laser-1': ['accurate'] },
          },
          target: {
            ...session.currentState.units.target,
            abilities: ['dodge-maneuver'],
            isDodging: true,
          },
        },
      },
    };

    const result = declareAttack(
      hydratedSession,
      'attacker',
      'target',
      [buildMediumLaserAttack()],
      3,
      RangeBracket.Short,
    );

    const payload = firstAttackDeclaredPayload(result);
    // Dodge Maneuver is against physical attacks only (Compute.java:2907).
    expect(payload.toHitNumber).toBe(0);
    expect(payload.modifiers).not.toContainEqual(
      expect.objectContaining({ name: 'Dodge Maneuver' }),
    );
    expect(payload.modifiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'Weapon Specialist',
          value: -2,
          source: 'spa',
        }),
        expect.objectContaining({
          name: 'Improved Targeting',
          value: -1,
          source: 'quirk',
        }),
        expect.objectContaining({
          name: 'Accurate Weapon',
          value: -1,
          source: 'quirk',
        }),
      ]),
    );
  });

  it('threads called-shot intent into declared to-hit modifiers', () => {
    const session = setupWeaponAttackSession();
    const result = declareAttack(
      session,
      'attacker',
      'target',
      [buildMediumLaserAttack({ calledShot: true })],
      3,
      RangeBracket.Short,
    );

    const payload = firstAttackDeclaredPayload(result);
    expect(payload.toHitNumber).toBe(7);
    expect(payload.modifiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'Called Shot',
          value: 3,
          source: 'other',
        }),
      ]),
    );
  });

  it('applies represented Triple-Core Processor aimed-shot relief in declared to-hit', () => {
    const session = setupWeaponAttackSession();
    const hydratedSession = withUnitState(session, 'attacker', {
      ...session.currentState.units.attacker,
      abilities: ['triple_core_processor', 'vdni'],
    });
    const result = declareAttack(
      hydratedSession,
      'attacker',
      'target',
      [buildMediumLaserAttack({ calledShot: true })],
      3,
      RangeBracket.Short,
    );

    const payload = firstAttackDeclaredPayload(result);
    expect(payload.toHitNumber).toBe(5);
    expect(payload.modifiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'VDNI',
          value: -1,
          source: 'spa',
        }),
        expect.objectContaining({
          name: 'Called Shot',
          value: 3,
          source: 'other',
        }),
        expect.objectContaining({
          name: 'Targeting Computer',
          value: -1,
          source: 'equipment',
        }),
      ]),
    );
  });

  it('applies the local called-shot SPA reduction in declared combat to-hit', () => {
    // Audit B-5 (W1.2): the previous version of this test pinned the
    // accidental behavior created by `targetPartialCover` landing in the
    // `applyLocalCalledShotAbilityReduction` slot — the reduction toggled
    // with target cover instead of applying consistently. The interactive
    // engine path now matches the projection (builder default: reduction
    // applied); only the source-backed simulation runner opts out, because
    // TacOps called shots carry the full +3 without the local helper SPA.
    const session = setupWeaponAttackSession();
    const hydratedSession = withUnitState(session, 'attacker', {
      ...session.currentState.units.attacker,
      abilities: ['marksman', 'sharpshooter'],
    });
    const result = declareAttack(
      hydratedSession,
      'attacker',
      'target',
      [buildMediumLaserAttack({ calledShot: true })],
      3,
      RangeBracket.Short,
    );

    const payload = firstAttackDeclaredPayload(result);
    const calledShotModifier = payload.modifiers.find(
      (modifier) => modifier.name === 'Called Shot',
    );

    expect(payload.toHitNumber).toBe(6);
    expect(calledShotModifier).toMatchObject({
      value: 2,
      source: 'other',
    });
  });

  it('threads explicit target evasion state into declared to-hit modifiers', () => {
    const session = setupWeaponAttackSession();
    const hydratedSession = withUnitState(session, 'target', {
      ...session.currentState.units.target,
      isEvading: true,
    });

    const result = declareAttack(
      hydratedSession,
      'attacker',
      'target',
      [buildMediumLaserAttack()],
      3,
      RangeBracket.Short,
    );

    const payload = firstAttackDeclaredPayload(result);
    expect(payload.toHitNumber).toBe(5);
    expect(payload.modifiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'Target Evasion',
          value: 1,
          source: 'target_movement',
        }),
      ]),
    );
  });
});
