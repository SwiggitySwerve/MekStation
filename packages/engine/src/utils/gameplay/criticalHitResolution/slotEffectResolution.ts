import { CriticalEffectType, type ICriticalEffect } from '@/types/gameplay';

import type {
  CriticalHitEvent,
  CriticalSlotComponentType,
  IComponentDamageState,
  ICriticalEffectOptions,
  ICriticalSlotEntry,
} from './types';

import { usesCoreAutocannonHits } from '../coreRules';
import { RISC_PULSE_EXPLOSION_DAMAGE } from '../riscPulseModule';
import { applyActuatorHit } from './actuatorEffects';
import { applyEngineHit, applyGyroHit, applyCockpitHit } from './engineEffects';
import {
  applyWeaponHit,
  applyHeatSinkHit,
  applyJumpJetHit,
  applyAmmoHit,
} from './equipmentEffects';
import { applySensorHit, applyLifeSupportHit } from './sensorEffects';
import {
  addUniqueString,
  autocannonCriticalKey,
  isArtemisFcsCriticalSlot,
  isEmergencyCoolantSystemEquipment,
  isHarJelEquipment,
  isHarJelSecondaryCriticalEquipment,
  isFirstAutocannonCritical,
  isRiscLaserPulseModuleLinkedCritical,
  isShieldEquipment,
  isSuperCooledMyomerEquipment,
  representedEquipmentExplosionDamage,
  representedHotLoadedWeaponExplosionDamage,
} from './slotEffectPredicates';

const SCM_CRITICAL_DISABLE_THRESHOLD = 6;

type CriticalComponentEffectHandler = (
  slot: ICriticalSlotEntry,
  unitId: string,
  location: string,
  componentDamage: IComponentDamageState,
  events: CriticalHitEvent[],
  effectOptions: ICriticalEffectOptions,
) => { effect: ICriticalEffect; updatedDamage: IComponentDamageState };

export interface CriticalSlotEffectResolution {
  readonly effect: ICriticalEffect;
  readonly updatedDamage: IComponentDamageState;
  readonly destroyed: boolean;
  readonly slotDestroyed: boolean;
  readonly secondaryCriticals: number;
  readonly representedExplosionDamage?: number;
  readonly linkedCriticalWeaponId?: string;
  readonly linkedCriticalWeaponName?: string;
  readonly breached?: boolean;
}

const STANDARD_COMPONENT_HANDLERS: Partial<
  Record<CriticalSlotComponentType, CriticalComponentEffectHandler>
> = {
  engine: (_slot, unitId, location, componentDamage, events) =>
    applyEngineHit(unitId, location, componentDamage, events),
  gyro: (_slot, unitId, _location, componentDamage, events, options) =>
    applyGyroHit(unitId, componentDamage, events, options),
  cockpit: (_slot, unitId, location, componentDamage, events, options) =>
    applyCockpitHit(
      unitId,
      location,
      componentDamage,
      events,
      options.secondSeatAlive,
    ),
  sensor: (_slot, _unitId, _location, componentDamage) =>
    applySensorHit(componentDamage),
  life_support: (_slot, _unitId, _location, componentDamage) =>
    applyLifeSupportHit(componentDamage),
  actuator: applyActuatorHit,
  heat_sink: (_slot, _unitId, _location, componentDamage) =>
    applyHeatSinkHit(componentDamage),
  jump_jet: (_slot, _unitId, _location, componentDamage) =>
    applyJumpJetHit(componentDamage),
  ammo: (slot, _unitId, _location, componentDamage) =>
    applyAmmoHit(slot, componentDamage),
};

export function resolveCriticalSlotEffect(options: {
  readonly slot: ICriticalSlotEntry;
  readonly unitId: string;
  readonly location: string;
  readonly componentDamage: IComponentDamageState;
  readonly events: CriticalHitEvent[];
  readonly effectOptions: ICriticalEffectOptions;
}): CriticalSlotEffectResolution {
  const { componentDamage, effectOptions, events, location, slot, unitId } =
    options;
  const standardHandler = STANDARD_COMPONENT_HANDLERS[slot.componentType];
  if (standardHandler) {
    return toResolution(
      standardHandler(
        slot,
        unitId,
        location,
        componentDamage,
        events,
        effectOptions,
      ),
    );
  }

  if (slot.componentType === 'weapon') {
    return resolveWeaponCriticalSlot(slot, {
      componentDamage,
      effectOptions,
    });
  }

  return resolveEquipmentCriticalSlot(slot, {
    componentDamage,
    effectOptions,
    location,
  });
}

function toResolution(result: {
  effect: ICriticalEffect;
  updatedDamage: IComponentDamageState;
}): CriticalSlotEffectResolution {
  return {
    ...result,
    destroyed: true,
    slotDestroyed: true,
    secondaryCriticals: 0,
  };
}

function resolveWeaponCriticalSlot(
  slot: ICriticalSlotEntry,
  context: {
    readonly componentDamage: IComponentDamageState;
    readonly effectOptions: ICriticalEffectOptions;
  },
): CriticalSlotEffectResolution {
  const { componentDamage, effectOptions } = context;
  const hotLoadedExplosionDamage = representedHotLoadedWeaponExplosionDamage(
    slot,
    effectOptions,
  );

  if (isFirstAutocannonCritical(slot, componentDamage, effectOptions)) {
    // Under the Core rule one that explodes does so all the same: MegaMek asks
    // for the blast after setACHit has cleared the hit (TWGameManager.java:
    // 20889-20954, 48fcb2f64). Playtest 3 holds without a blast here.
    return createAutocannonHeldResolution(
      slot,
      componentDamage,
      usesCoreAutocannonHits(effectOptions.optionalRules) &&
        slot.hotLoaded !== true
        ? slot.explosionDamage
        : undefined,
    );
  }

  // A gun explodes once, whichever of its slots is hit first
  // (TWGameManager.java:20889,20951).
  if (
    slot.hotLoaded !== true &&
    slot.weaponId !== undefined &&
    slot.explosionDamage !== undefined &&
    !componentDamage.weaponsDestroyed.includes(slot.weaponId)
  ) {
    return createExplosionResolution(
      slot,
      {
        ...componentDamage,
        weaponsDestroyed: [...componentDamage.weaponsDestroyed, slot.weaponId],
      },
      slot.explosionDamage,
    );
  }

  if (hotLoadedExplosionDamage !== undefined) {
    return createExplosionResolution(
      slot,
      componentDamage,
      hotLoadedExplosionDamage,
    );
  }

  return toResolution(applyWeaponHit(slot, componentDamage));
}

function resolveEquipmentCriticalSlot(
  slot: ICriticalSlotEntry,
  context: {
    readonly componentDamage: IComponentDamageState;
    readonly effectOptions: ICriticalEffectOptions;
    readonly location: string;
  },
): CriticalSlotEffectResolution {
  const { componentDamage, effectOptions, location } = context;
  const equipmentExplosionDamage = representedEquipmentExplosionDamage(
    slot,
    effectOptions,
  );

  if (isFirstAutocannonCritical(slot, componentDamage, effectOptions)) {
    return withArtemisLinkedWeapon(
      slot,
      createAutocannonHeldResolution(slot, componentDamage),
    );
  }

  if (isShieldEquipment(slot) && equipmentExplosionDamage === undefined) {
    return withArtemisLinkedWeapon(
      slot,
      createEquipmentHitResolution(slot, componentDamage, true),
    );
  }

  if (isSuperCooledMyomerEquipment(slot)) {
    return withArtemisLinkedWeapon(
      slot,
      resolveSuperCooledMyomerCritical(slot, componentDamage),
    );
  }

  if (isEmergencyCoolantSystemEquipment(slot)) {
    return withArtemisLinkedWeapon(
      slot,
      resolveEmergencyCoolantSystemCritical(
        slot,
        componentDamage,
        equipmentExplosionDamage,
      ),
    );
  }

  if (isHarJelEquipment(slot)) {
    return withArtemisLinkedWeapon(
      slot,
      resolveHarJelCritical(slot, componentDamage, location),
    );
  }

  if (isHarJelSecondaryCriticalEquipment(slot, effectOptions)) {
    return withArtemisLinkedWeapon(slot, {
      ...createEquipmentDestroyedResolution(slot, componentDamage),
      secondaryCriticals: 1,
    });
  }

  if (isRiscLaserPulseModuleLinkedCritical(slot, componentDamage)) {
    return resolveRiscLaserPulseModuleCritical(
      slot,
      componentDamage,
      effectOptions,
    );
  }

  if (equipmentExplosionDamage !== undefined) {
    return withArtemisLinkedWeapon(
      slot,
      createExplosionResolution(
        slot,
        componentDamage,
        equipmentExplosionDamage,
      ),
    );
  }

  return withArtemisLinkedWeapon(
    slot,
    createEquipmentDestroyedResolution(slot, componentDamage),
  );
}

/**
 * The gun takes the hit and still works. All its slots stay open to criticals;
 * MegaMek closes the struck one of a gun with several (CoreRulesWeapons.java:
 * 86-88), so there a later critical has one slot fewer of the gun to find.
 */
function createAutocannonHeldResolution(
  slot: ICriticalSlotEntry,
  componentDamage: IComponentDamageState,
  explosionDamage?: number,
): CriticalSlotEffectResolution {
  const updatedDamage = {
    ...componentDamage,
    playtestAutocannonFirstCrits: addUniqueString(
      componentDamage.playtestAutocannonFirstCrits,
      autocannonCriticalKey(slot),
    ),
  };
  return {
    ...createEquipmentHitResolution(slot, updatedDamage, false),
    ...(explosionDamage !== undefined && {
      representedExplosionDamage: explosionDamage,
    }),
  };
}

function createEquipmentHitResolution(
  slot: ICriticalSlotEntry,
  componentDamage: IComponentDamageState,
  slotDestroyed: boolean,
): CriticalSlotEffectResolution {
  return {
    effect: {
      type: CriticalEffectType.EquipmentHit,
      equipmentHit: slot.componentName,
    },
    updatedDamage: componentDamage,
    destroyed: false,
    slotDestroyed,
    secondaryCriticals: 0,
  };
}

function createEquipmentDestroyedResolution(
  slot: ICriticalSlotEntry,
  componentDamage: IComponentDamageState,
): CriticalSlotEffectResolution {
  return {
    effect: {
      type: CriticalEffectType.EquipmentDestroyed,
      equipmentDestroyed: slot.componentName,
    },
    updatedDamage: componentDamage,
    destroyed: true,
    slotDestroyed: true,
    secondaryCriticals: 0,
  };
}

function createExplosionResolution(
  slot: ICriticalSlotEntry,
  componentDamage: IComponentDamageState,
  explosionDamage: number,
): CriticalSlotEffectResolution {
  return {
    effect: {
      type: CriticalEffectType.AmmoExplosion,
      equipmentDestroyed: slot.componentName,
      additionalDamage: explosionDamage,
    },
    updatedDamage: componentDamage,
    destroyed: true,
    slotDestroyed: true,
    secondaryCriticals: 0,
    representedExplosionDamage: explosionDamage,
  };
}

function resolveSuperCooledMyomerCritical(
  slot: ICriticalSlotEntry,
  componentDamage: IComponentDamageState,
): CriticalSlotEffectResolution {
  const superCooledMyomerHits =
    (componentDamage.superCooledMyomerHits ?? 0) + 1;
  const updatedDamage = { ...componentDamage, superCooledMyomerHits };
  if (superCooledMyomerHits >= SCM_CRITICAL_DISABLE_THRESHOLD) {
    return createEquipmentDestroyedResolution(slot, updatedDamage);
  }

  return createEquipmentHitResolution(slot, updatedDamage, true);
}

function resolveEmergencyCoolantSystemCritical(
  slot: ICriticalSlotEntry,
  componentDamage: IComponentDamageState,
  explosionDamage: number | undefined,
): CriticalSlotEffectResolution {
  const updatedDamage = {
    ...componentDamage,
    emergencyCoolantSystemDamaged: true,
  };

  if (explosionDamage !== undefined) {
    return createExplosionResolution(slot, updatedDamage, explosionDamage);
  }

  return createEquipmentDestroyedResolution(slot, updatedDamage);
}

function resolveHarJelCritical(
  slot: ICriticalSlotEntry,
  componentDamage: IComponentDamageState,
  location: string,
): CriticalSlotEffectResolution {
  return {
    ...createEquipmentDestroyedResolution(slot, {
      ...componentDamage,
      breachedLocations: addUniqueString(
        componentDamage.breachedLocations,
        location,
      ),
    }),
    breached: true,
  };
}

function resolveRiscLaserPulseModuleCritical(
  slot: ICriticalSlotEntry & { readonly linkedCriticalWeaponId: string },
  componentDamage: IComponentDamageState,
  effectOptions: ICriticalEffectOptions,
): CriticalSlotEffectResolution {
  const linkedWeaponId = slot.linkedCriticalWeaponId;
  const linkedWeaponName = slot.linkedCriticalWeaponName ?? linkedWeaponId;
  return {
    effect: {
      type: CriticalEffectType.WeaponDestroyed,
      equipmentDestroyed: linkedWeaponName,
      weaponDisabled: linkedWeaponId,
    },
    updatedDamage: {
      ...componentDamage,
      weaponsDestroyed: [...componentDamage.weaponsDestroyed, linkedWeaponId],
    },
    destroyed: true,
    slotDestroyed: true,
    secondaryCriticals: 0,
    linkedCriticalWeaponId: linkedWeaponId,
    linkedCriticalWeaponName: linkedWeaponName,
    // It explodes only while its laser works (EquipmentType.java:464).
    ...(effectOptions.secondaryEffects !== false && {
      representedExplosionDamage: RISC_PULSE_EXPLOSION_DAMAGE,
    }),
  };
}

function withArtemisLinkedWeapon(
  slot: ICriticalSlotEntry,
  resolution: CriticalSlotEffectResolution,
): CriticalSlotEffectResolution {
  if (
    resolution.linkedCriticalWeaponId !== undefined ||
    !isArtemisFcsCriticalSlot(slot)
  ) {
    return resolution;
  }

  return {
    ...resolution,
    linkedCriticalWeaponId: slot.linkedCriticalWeaponId,
    linkedCriticalWeaponName: slot.linkedCriticalWeaponName,
  };
}
