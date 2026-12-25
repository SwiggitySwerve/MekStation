import type { IWeapon } from '@/simulation/ai/types';
import type { IWeaponAttack } from '@/types/gameplay/CombatInterfaces';
import type {
  IAttackDeclaredPayload,
  ISelectedAMSWeaponMountData,
} from '@/types/gameplay/GameSessionAttackEvents';
import type {
  IGameEvent,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IHexCoordinate } from '@/types/gameplay/HexGridInterfaces';
import type { calculateFiringArc } from '@/utils/gameplay/firingArc';

import { consumeAmmo, isEnergyWeapon } from '@/utils/gameplay/ammoTracking';
import { usableBins } from '@/utils/gameplay/ammoTracking/usableBins';
import {
  checkReactiveAMSDefenderEligibility,
  countPriorAMSUsesThisTurn,
  hasAMSRemainingShotBudget,
  isAMSMount,
  resolveAMSAmmoWeaponType,
} from '@/utils/gameplay/amsEligibility';
import { getLiveWeaponLegality } from '@/utils/gameplay/attackLegality';
import { isMissileWeapon } from '@/utils/gameplay/specialWeaponMechanics';
import { weaponMountCoversTargetArc } from '@/utils/gameplay/weaponMountArcs';
import {
  incomingArcOnMount,
  mountAsHeld,
} from '@/utils/gameplay/weaponMountFiringArc';
import { weaponTypeText } from '@/utils/gameplay/weaponTypeText';

function isMissileAttackWeapon(weapon: IWeaponAttack): boolean {
  return isMissileWeapon(weaponTypeText(weapon.weaponId, weapon.weaponName));
}

export function buildSelectedAMSWeaponMounts(input: {
  readonly selectedAMSWeaponIds?: IAttackDeclaredPayload['selectedAMSWeaponIds'];
  readonly incomingWeapons: readonly IWeaponAttack[];
  readonly targetWeapons: readonly IWeapon[];
  readonly targetState: IGameSession['currentState']['units'][string];
  readonly incomingAttackArc: ReturnType<typeof calculateFiringArc>;
  readonly attackerPosition?: IHexCoordinate;
  readonly optionalRules: readonly string[] | undefined;
  readonly events?: readonly IGameEvent[];
  readonly turn?: number;
}): {
  readonly mounts?: IAttackDeclaredPayload['selectedAMSWeaponMounts'];
  readonly invalid?: {
    readonly incomingWeaponId: string;
    readonly details: string;
  };
} {
  if (!input.selectedAMSWeaponIds) return {};

  const entries = Object.entries(input.selectedAMSWeaponIds);
  const [firstEntry] = entries;
  if (!firstEntry) return {};

  const defenderEligibility = checkReactiveAMSDefenderEligibility(
    input.targetState,
  );
  if (!defenderEligibility.eligible) {
    const [firstIncomingWeaponId] = firstEntry;
    return {
      invalid: {
        incomingWeaponId: firstIncomingWeaponId,
        details:
          defenderEligibility.details ??
          `Defender '${input.targetState.id}' cannot fire AMS`,
      },
    };
  }

  type SelectedAMSMountSnapshot = NonNullable<
    IAttackDeclaredPayload['selectedAMSWeaponMounts']
  >[string];
  const snapshots: Record<string, SelectedAMSMountSnapshot> = {};
  const reservedShotsByAMSId = new Map<string, number>();
  let remainingUsableAmmo = usableBins(
    input.targetState.ammoState,
    input.targetState,
  );

  for (const [incomingWeaponId, selectedAMSWeaponId] of entries) {
    const incomingWeapon = input.incomingWeapons.find(
      (weapon) => weapon.weaponId === incomingWeaponId,
    );
    if (!incomingWeapon || !isMissileAttackWeapon(incomingWeapon)) {
      return {
        invalid: {
          incomingWeaponId,
          details: `Selected AMS '${selectedAMSWeaponId}' is not legal for incoming weapon '${incomingWeaponId}': incoming weapon is not a committed missile attack`,
        },
      };
    }

    const selectedWeapon = input.targetWeapons.find(
      (weapon) => weapon.id === selectedAMSWeaponId,
    );
    if (!selectedWeapon) {
      return {
        invalid: {
          incomingWeaponId,
          details: `Selected AMS '${selectedAMSWeaponId}' is not mounted on defender '${input.targetState.id}'`,
        },
      };
    }
    if (!isAMSMount(selectedWeapon.id, selectedWeapon.name)) {
      return {
        invalid: {
          incomingWeaponId,
          details: `Selected AMS '${selectedAMSWeaponId}' is not an AMS weapon`,
        },
      };
    }
    const mountLegality = getLiveWeaponLegality(
      selectedWeapon,
      input.targetState,
      { roster: input.targetWeapons },
    );
    if (!mountLegality.legal) {
      return {
        invalid: {
          incomingWeaponId,
          details: `Selected AMS '${selectedAMSWeaponId}' cannot fire: ${mountLegality.details}`,
        },
      };
    }
    const reservedCount = reservedShotsByAMSId.get(selectedWeapon.id) ?? 0;
    const priorUsesThisTurn = countPriorAMSUsesThisTurn({
      weaponId: selectedWeapon.id,
      weaponsFiredThisTurn: input.targetState.weaponsFiredThisTurn,
      events: input.events,
      turn: input.turn,
      defenderId: input.targetState.id,
      includeDeclaredSelections: true,
      extraReservedCount: reservedCount,
    });
    if (
      !hasAMSRemainingShotBudget({
        mount: selectedWeapon,
        optionalRules: input.optionalRules,
        priorUsesThisTurn,
      })
    ) {
      return {
        invalid: {
          incomingWeaponId,
          details: `Selected AMS '${selectedAMSWeaponId}' has already fired this weapon phase`,
        },
      };
    }
    const incomingArc = incomingArcOnMount(
      input.targetState,
      selectedWeapon,
      input.attackerPosition,
      input.incomingAttackArc,
    );
    const held = mountAsHeld(
      input.targetState.armsFlipped,
      input.targetState.weaponLocationById?.[selectedWeapon.id],
      selectedWeapon,
    );
    if (!weaponMountCoversTargetArc(held, incomingArc)) {
      return {
        invalid: {
          incomingWeaponId,
          details: `Selected AMS '${selectedAMSWeaponId}' does not cover the incoming ${incomingArc} arc`,
        },
      };
    }

    const ammoWeaponType = resolveAMSAmmoWeaponType(
      selectedWeapon.id,
      selectedWeapon.name,
      remainingUsableAmmo,
    );
    if (!isEnergyWeapon(selectedWeapon.name)) {
      const consumed = remainingUsableAmmo
        ? consumeAmmo(remainingUsableAmmo, input.targetState.id, ammoWeaponType)
        : null;
      if (!consumed) {
        return {
          invalid: {
            incomingWeaponId,
            details: `Selected AMS '${selectedAMSWeaponId}' has no available AMS ammo`,
          },
        };
      }
      remainingUsableAmmo = consumed.updatedAmmoState;
    }

    reservedShotsByAMSId.set(selectedWeapon.id, reservedCount + 1);
    snapshots[incomingWeaponId] = {
      weaponId: selectedWeapon.id,
      weaponName: selectedWeapon.name,
      heat: selectedWeapon.heat,
      ammoWeaponType,
      ...(selectedWeapon.mountingArc !== undefined
        ? { mountingArc: selectedWeapon.mountingArc }
        : {}),
      ...(selectedWeapon.mountingArcs !== undefined
        ? { mountingArcs: selectedWeapon.mountingArcs }
        : {}),
      ...(selectedWeapon.vehicleMountLocation
        ? {
            vehicleMountLocation:
              selectedWeapon.vehicleMountLocation as ISelectedAMSWeaponMountData['vehicleMountLocation'],
          }
        : {}),
      ...(selectedWeapon.amsMultiUse !== undefined
        ? { amsMultiUse: selectedWeapon.amsMultiUse }
        : {}),
    };
  }

  return { mounts: snapshots };
}
