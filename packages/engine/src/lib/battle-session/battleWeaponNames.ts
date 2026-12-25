import {
  GameEventType,
  type IGameEvent,
  type IAttackDeclaredPayload,
  type IHexAttackResolvedPayload,
} from '@/types/gameplay';
import { entryAt } from '@/utils/indexed';

// A mount id is local to its unit. Encode the pair without reserving a
// delimiter that might occur in a custom unit or weapon id.
export function mountKey(attackerId: string, weaponId: string): string {
  return JSON.stringify([attackerId, weaponId]);
}

export function shotWeaponName(
  names: Readonly<Record<string, string>>,
  attackerId: string | undefined,
  weaponId: string,
): string {
  if (attackerId) {
    const scoped = names[mountKey(attackerId, weaponId)];
    if (scoped) return scoped;
  }
  // Legacy callers may provide an explicit catalog keyed by weapon alone.
  return Object.hasOwn(names, weaponId) ? entryAt(names, weaponId) : weaponId;
}

/** Weapon names the player can already see in shown events. */
export function revealedWeaponNames(
  events: readonly IGameEvent[],
): Record<string, string> {
  const named: Record<string, string> = {};
  for (const event of events) {
    // A bomb's hits follow the bomb and carry only its id.
    if (event.type === GameEventType.HexAttackResolved) {
      const { attackerId, weaponId, weaponName } =
        event.payload as Partial<IHexAttackResolvedPayload>;
      if (attackerId && weaponId && weaponName)
        named[mountKey(attackerId, weaponId)] = weaponName;
      continue;
    }
    if (event.type !== GameEventType.AttackDeclared) continue;
    const payload = event.payload as Partial<IAttackDeclaredPayload>;
    if (
      typeof payload?.attackerId !== 'string' ||
      !payload.attackerId ||
      !Array.isArray(payload.weaponAttacks)
    )
      continue;
    for (const attack of payload.weaponAttacks) {
      if (
        typeof attack?.weaponId === 'string' &&
        typeof attack.weaponName === 'string' &&
        attack.weaponName.trim()
      )
        named[mountKey(payload.attackerId, attack.weaponId)] =
          attack.weaponName;
    }
  }
  return named;
}

type NamedWeapon = { readonly id: string; readonly name: string };

/** Bind each known name to the owner of the mount. */
export function buildEventWeaponLookup(
  unitWeapons: Readonly<Record<string, readonly NamedWeapon[]>>,
): Record<string, string> {
  const lookup: Record<string, string> = {};
  for (const [id, weapons] of Object.entries(unitWeapons)) {
    for (const weapon of weapons) {
      lookup[mountKey(id, weapon.id)] = weapon.name;
    }
  }
  return lookup;
}
