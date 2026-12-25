/**
 * Shooting at a hex over an obstacle (MegaMek 48fcb2f64a1b,
 * ComputeToHit.java:359-477, 1661-1720, Compute.java:1135-1191).
 */
import type {
  IAmmoConsumedPayload,
  IHexAttackDeclaredPayload,
  IHexAttackResolvedPayload,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { previewHexAttack } from '@/utils/gameplay/hexAttack';

import { catalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const MML = 'battlemechs/5-civil-war/advanced/Albatross ALB-3Ur';
/** Seven hexes ahead of the attacker, with woods in between. */
const HEX = { q: -2, r: -4 };

function behindWoods(attacker: string, friend?: string) {
  const battle = catalogBattle(attacker, 8, undefined, [], {
    friend,
    woods: [
      { q: -2, r: 1 },
      { q: -2, r: 2 },
    ],
    buildings: [{ ...HEX, cf: 40 }],
  });
  battle.nextWeaponPhase();
  const { session } = battle;
  const { weapons } = battle.attacker;
  const preview = previewHexAttack({
    session: session.getSession(),
    grid: session.getGrid(),
    attackerId: 'attacker',
    hex: HEX,
    targetKind: 'building',
    unitWeapons: weapons,
  });
  const lob = (pattern: RegExp) => {
    const launcher = weapons.find(({ name }) => pattern.test(name));
    if (!launcher) throw new Error('No launcher');
    session.applyHexAttack({
      attackerId: 'attacker',
      hex: HEX,
      targetKind: 'building',
      weaponIds: [launcher.id],
    });
    battle.load([6, 6]);
    session.advancePhase();
    const log = session.getSession();
    const payload = (type: GameEventType) =>
      log.events.find((event) => event.type === type)?.payload;
    return {
      log,
      declared: payload(
        GameEventType.HexAttackDeclared,
      ) as IHexAttackDeclaredPayload,
      resolved: payload(
        GameEventType.HexAttackResolved,
      ) as IHexAttackResolvedPayload,
      drawn: payload(GameEventType.AmmoConsumed) as IAmmoConsumedPayload,
    };
  };
  return { preview, lob };
}

it('refuses the hex while no friend sees it for the attacker', () => {
  const { preview, lob } = behindWoods(ATLAS);
  expect(preview.blocked).toBe('No line of sight to that hex');
  expect(() => lob(/lrm/i)).toThrow('No line of sight to that hex');
});

it('lobs long-range missiles, and nothing else, where a friend sees the hex', () => {
  const { preview, lob } = behindWoods(ATLAS, ATLAS);
  expect(preview.blocked).toBeUndefined();
  expect(
    preview.weapons
      .filter(({ shot }) => shot)
      .map(({ weaponName }) => weaponName),
  ).toEqual(['LRM 20']);
  expect(
    preview.weapons.find(({ weaponName }) => /laser/i.test(weaponName))
      ?.blocked,
  ).toBe('No line of sight to that hex');

  const { log, declared, resolved } = lob(/lrm/i);
  const [shot] = declared.weaponAttacks;
  expect(shot?.mode).toBe('Indirect');
  // Gunnery 4, -4 for a hex, nothing for the woods the friend sees past.
  expect(shot?.modifiers).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: 'Indirect fire', value: 1 }),
    ]),
  );
  expect(shot?.modifiers?.map(({ name }) => name)).not.toContain(
    'Intervening terrain',
  );
  expect(resolved.hit).toBe(true);
  expect(resolved.damage).toBeGreaterThan(0);
  expect(
    hydrateGameSessionFromEvents(log.id, log.events).currentState.units,
  ).toEqual(log.currentState.units);
});

it('loads a multi-missile launcher with long-range missiles', () => {
  const { lob } = behindWoods(MML, ATLAS);
  const { declared, drawn } = lob(/mml/i);
  expect(declared.weaponAttacks[0]?.mode).toBe('Indirect');
  expect(drawn.weaponType).toMatch(/lrm/i);
});
