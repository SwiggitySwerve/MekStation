/**
 * The player picks which iNarc pod a launcher fires, among the pods aboard
 * (MegaMek 48fcb2f64a1b, NarcWeapon.java:86-101: the loaded bin decides).
 */
import type {
  IAmmoConsumedPayload,
  IDesignatorMarkerAppliedPayload,
  IGameEvent,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import {
  fireModeLabel,
  weaponFireModes,
} from '@/utils/gameplay/weaponAttackBuilder';

import { catalogBattle, readCatalogUnit } from './catalogBattle';

const KINTARO = 'battlemechs/6-dark-age/advanced/Kintaro KTO-22';

/** The Kintaro, with one pod bin of each of `extra` in its free slots. */
function kintaro(extra: readonly string[] = []) {
  const unit = readCatalogUnit(KINTARO);
  const added = [...extra];
  const criticalSlots = Object.fromEntries(
    Object.entries(unit.criticalSlots ?? {}).map(([location, slots]) => [
      location,
      slots.map((slot) =>
        slot === null || slot === '-Empty-' ? (added.shift() ?? slot) : slot,
      ),
    ]),
  );
  return catalogBattle({ ...unit, criticalSlots } as typeof unit, 3);
}

const launcher = (battle: ReturnType<typeof kintaro>) =>
  battle.attacker.weapons.find((w) => /narc/i.test(w.name))!;

const unit = (battle: ReturnType<typeof kintaro>) =>
  battle.session.getSession().currentState.units[battle.attacker.id];

const payload = <T>(events: readonly IGameEvent[], type: GameEventType) =>
  events.find((event) => event.type === type)?.payload as T | undefined;

const offered = (battle: ReturnType<typeof kintaro>) => {
  const { id, name } = launcher(battle);
  return weaponFireModes(id, name, unit(battle)).map((mode) =>
    fireModeLabel(mode, id, name),
  );
};

describe('the iNarc pod a player fires', () => {
  it('offers only the pods aboard', () => {
    expect(offered(kintaro())).toEqual(['Homing', 'Explosive']);
    expect(
      offered(kintaro(['ISiNarc Haywire Pods', 'ISiNarc ECM Pods'])),
    ).toEqual(['Homing', 'Haywire', 'Explosive', 'ECM']);
  });

  it.each([
    ['Direct', /inarc-ammo$/, 'homing'],
    ['Haywire', /haywire/, 'haywire'],
    ['ECM', /ecm/, 'ecm'],
    ['Nemesis', /nemesis/, 'nemesis'],
  ] as const)('fires a %s pod from its own bin', (mode, bin, podType) => {
    const battle = kintaro([
      'ISiNarc Haywire Pods',
      'ISiNarc ECM Pods',
      'ISiNarc Nemesis Pods',
    ]);
    const { id } = launcher(battle);

    const { events } = battle.fire([id], [6, 6, 3, 4], { [id]: mode });

    expect(
      payload<IAmmoConsumedPayload>(events, GameEventType.AmmoConsumed)?.binId,
    ).toMatch(bin);
    expect(
      payload<IDesignatorMarkerAppliedPayload>(
        events,
        GameEventType.DesignatorMarkerApplied,
      )?.podType,
    ).toBe(podType);
  });

  it('fires an explosive pod for 6 damage and no mark', () => {
    const battle = kintaro();
    const { id } = launcher(battle);

    const { events } = battle.fire([id], [6, 6, 3, 4], { [id]: 'Explosive' });

    expect(
      payload<IAmmoConsumedPayload>(events, GameEventType.AmmoConsumed)?.binId,
    ).toMatch(/explosive/);
    expect(
      payload<{ damage: number }>(events, GameEventType.AttackResolved)?.damage,
    ).toBe(6);
    expect(
      payload(events, GameEventType.DesignatorMarkerApplied),
    ).toBeUndefined();
  });
});
