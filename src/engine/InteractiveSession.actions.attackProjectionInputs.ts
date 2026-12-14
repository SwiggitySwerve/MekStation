import type {
  IGameSession,
  IUnitGameState,
  IUnitToken,
  IWeaponAttack,
  IWeaponStatus,
  WeaponFireMode,
} from '@/types/gameplay';

import { unitStateToToken } from '@/lib/gameplay/unitStateToToken';
import { platoonAttackAmmoRemaining } from '@/utils/gameplay/ammoTracking/weapons';
import { weaponRangeProfile } from '@/utils/gameplay/range';
import { effectiveWeaponLocation } from '@/utils/gameplay/weaponMountArcProfile';

export function projectionTokensForSession(
  session: IGameSession,
  attackerId: string,
  targetId: string,
): readonly IUnitToken[] {
  const unitsById = new Map(session.units.map((unit) => [unit.id, unit]));
  const attackerSide = session.currentState.units[attackerId]?.side;

  return Object.entries(session.currentState.units).map(([unitId, state]) => {
    const unit = unitsById.get(unitId);
    return unitStateToToken(
      unitId,
      state,
      {
        name: unit?.name ?? unitId,
        side: state.side,
        unitType: unit?.unitType,
      },
      {
        isSelected: unitId === attackerId,
        isValidTarget:
          unitId === targetId ||
          (attackerSide !== undefined &&
            state.side !== attackerSide &&
            !state.destroyed),
        isActiveTarget: unitId === targetId,
      },
    );
  });
}

export function weaponStatusForAttack(
  weapon: IWeaponAttack,
  unit: IUnitGameState,
  requestedMode?: WeaponFireMode,
): IWeaponStatus {
  return {
    id: weapon.weaponId,
    name: weapon.weaponName,
    category: weapon.category,
    // The builder defaults an unspecified request to Direct. Preserve that
    // distinction until the board has established the actual trajectory.
    mode:
      weapon.mode === 'Indirect' || requestedMode !== undefined
        ? weapon.mode
        : undefined,
    location:
      effectiveWeaponLocation(unit, {
        id: weapon.weaponId,
        location: weapon.location,
      }) ??
      weapon.vehicleMountLocation ??
      'unknown',
    ammoRemaining: platoonAttackAmmoRemaining(unit, weapon),
    mountingArc: weapon.mountingArc,
    mountingArcs: weapon.mountingArcs,
    vehicleMountLocation: weapon.vehicleMountLocation,
    vehicleIsTurretMounted: weapon.vehicleIsTurretMounted,
    destroyed: false,
    firedThisTurn: false,
    heat: weapon.heat,
    damage: weapon.damage,
    ranges: weaponRangeProfile(weapon),
    isTorpedo: weapon.isTorpedo,
    // Audit B-1 (W1.1): carry the called-shot election into the committed
    // projection so its hydrated attacker state matches declareAttack's and
    // the enrichment below never stamps a number missing the +3 modifier.
    calledShot: weapon.calledShot,
    teammateCalledShot: weapon.teammateCalledShot,
  };
}
