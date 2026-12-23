/**
 * An Apollo fire control system aims the MRM launcher it is linked to: -1 to
 * hit, and -1 to the cluster roll, which an MRM without one does not get.
 * MegaMek 48fcb2f64a1b, ComputeToHit.java:895-899 with TWRulesWeapons.java:
 * 103-126 (Total Warfare; the Core rules move both numbers).
 */
import type {
  IAttackDeclaredPayload,
  IAttackResolvedPayload,
  IGameEvent,
} from '@/types/gameplay';

import { estimateAIAttackToHit } from '@/simulation/ai/AITargetToHitEstimate';
import { CriticalEffectType, GameEventType } from '@/types/gameplay';
import { applyEvent } from '@/utils/gameplay/gameState';
import {
  buildWeaponAttackAttackerToHitState,
  buildWeaponAttackTargetToHitState,
} from '@/utils/gameplay/toHit';
import {
  buildToHitForecast,
  weaponToForecastInput,
} from '@/utils/gameplay/toHit/forecast';

import { toAIUnitState } from '../GameEngine.helpers';
import {
  catalogBattle,
  catalogUnitFiles,
  readCatalogUnit,
} from './catalogBattle';

const MECH_WITH = 'battlemechs/5-civil-war/standard/Akuma AKU-2XC';
const HIT = [6, 5];

/** Fire the MRM 40 from 3 hexes with a cluster roll of 9. */
function volley(file: string) {
  const battle = catalogBattle(file, 3);
  const weapon = battle.attacker.weapons.find((w) => w.name === 'MRM 40');
  if (!weapon) throw new Error(`No MRM 40 on ${file}`);
  const { units } = battle.session.getSession().currentState;
  const attacker = units[battle.attacker.id];
  const target = units[battle.target.id];
  const [preview] = buildToHitForecast(
    buildWeaponAttackAttackerToHitState(attacker, 4, weapon),
    buildWeaponAttackTargetToHitState(target, false),
    [weaponToForecastInput(weapon)],
    3,
  );
  const computer = estimateAIAttackToHit(
    toAIUnitState(attacker, battle.attacker.weapons, 4),
    toAIUnitState(target, battle.target.weapons, 4),
    { weapon },
  );
  const { events } = battle.fire([weapon.id], [...HIT, 4, 5]);
  const payload = <T>(type: GameEventType): T =>
    events.find((event) => event.type === type)?.payload as T;
  const declared = payload<IAttackDeclaredPayload>(
    GameEventType.AttackDeclared,
  );
  return {
    battle,
    weapon,
    attacker,
    declared: declared.toHitNumber,
    apollo:
      declared.modifiers.find(({ name }) => name === 'Apollo')?.value ?? 0,
    preview: preview.finalToHit,
    computer: computer.finalToHit,
    damage: payload<IAttackResolvedPayload>(GameEventType.AttackResolved)
      .damage,
  };
}

describe('an Apollo fire control system in battle', () => {
  it('takes 1 off the to-hit number of its MRM launcher and 1 off the cluster roll', () => {
    const shot = volley(MECH_WITH);
    const { apollo, declared, preview, computer, damage } = shot;

    // Gunnery 4, MRM +1, Apollo -1; the attacker walked up in an earlier turn.
    expect(apollo).toBe(-1);
    expect(preview).toBe(declared);
    expect(computer).toBe(declared);
    // A cluster roll of 8 on the 40 column.
    expect(damage).toBe(24);
  });

  it('leaves the cluster roll of an MRM without Apollo alone', () => {
    const file = catalogUnitFiles('battlemechs').find((path) =>
      path.endsWith('/Akuma AKU-1XJ'),
    );
    const shot = volley(file!);

    expect(shot.apollo).toBe(0);
    expect(shot.declared).toBe(volley(MECH_WITH).declared + 1);
    // A cluster roll of 9 on the 40 column.
    expect(shot.damage).toBe(32);
  });

  it('aims the MRM of a vehicle too', () => {
    const file = 'vehicles/Mamono IFV';
    const plain = readCatalogUnit(file) as unknown as {
      equipment: { id: string }[];
    };
    const without = {
      ...plain,
      equipment: plain.equipment.filter(({ id }) => id !== 'isapollo'),
    } as unknown as ReturnType<typeof readCatalogUnit>;
    const guided = catalogBattle(file, 3);
    const unguided = catalogBattle(without, 3);
    const toHit = (battle: typeof guided): number => {
      const weapon = battle.attacker.weapons.find((w) => w.name === 'MRM 40');
      const { events } = battle.fire([weapon!.id], HIT);
      return (
        events.find((event) => event.type === GameEventType.AttackDeclared)
          ?.payload as IAttackDeclaredPayload
      ).toHitNumber;
    };

    expect(toHit(guided)).toBe(toHit(unguided) - 1);
  });

  it('stops aiming once a critical hit destroys it', () => {
    const { battle, weapon, attacker } = volley(MECH_WITH);
    const slot = attacker.criticalSlotManifest?.left_torso?.find(
      ({ componentName }) => componentName === 'ISApollo',
    );
    expect(slot).toMatchObject({ linkedCriticalWeaponId: weapon.id });
    const session = battle.session.getSession();
    const hit = {
      ...session.events.at(-1)!,
      type: GameEventType.CriticalHitResolved,
      payload: {
        unitId: attacker.id,
        location: 'left_torso',
        slotIndex: slot!.slotIndex,
        componentType: 'equipment',
        componentName: 'ISApollo',
        effect: CriticalEffectType.EquipmentDestroyed,
        destroyed: true,
        linkedCriticalWeaponId: weapon.id,
      },
    } as unknown as IGameEvent;
    const after = applyEvent(session.currentState, hit).units[attacker.id];

    expect(
      buildWeaponAttackAttackerToHitState(attacker, 4, weapon).apolloGuided,
    ).toBe(true);
    expect(
      buildWeaponAttackAttackerToHitState(after, 4, weapon).apolloGuided,
    ).toBeFalsy();
  });
});
