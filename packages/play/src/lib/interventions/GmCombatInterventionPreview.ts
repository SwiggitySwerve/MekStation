import type {
  IGmCombatAttackResolutionCorrection,
  IGmCombatDamageCriticalCorrection,
  IGmCombatEquipmentRestoreCorrection,
  IGmCombatHeatAmmoCorrection,
  IGmCombatInterventionCommandPayload,
  IGmCombatInterventionState,
  IGmCombatInterventionUnitState,
  IGmCombatLifecycleCorrection,
  IGmCombatObjectiveStateCorrection,
  IGmCombatProjectedEffect,
  IGmCombatRepositionFacingCorrection,
  IGmCombatTurnOrderCorrection,
} from '@/types/interventions';

import { torsoStructureMirror } from '@/types/gameplay/CombatLocationHelpers';
import { withEquipment } from '@/utils/gameplay/gameState/gmCorrectionState';

import {
  buildObjectiveMarkerAfter,
  findObjectiveMarker,
  gameFieldRef,
  gameRef,
  hasObjectKeys,
  lifecyclePatch,
  objectiveHexRef,
  objectiveRef,
  resolveActivationIndex,
  resolveActiveUnitId,
  unitFieldRef,
  unitRef,
} from './GmCombatInterventionPreview.helpers';

/** What players read when the command gives no summary of its own. */
const CORRECTED = 'The game master corrected the battle.';

export interface IGmCombatProjectedEffectResult {
  readonly effect: IGmCombatProjectedEffect;
  readonly changedStateRefs: readonly string[];
  readonly summary: string;
}

export interface IGmCombatProjectedEffectFailure {
  readonly effect?: undefined;
  readonly code: string;
  readonly reason: string;
  readonly affectedRefs?: readonly string[];
}

export function buildGmCombatProjectedEffect(
  payload: IGmCombatInterventionCommandPayload,
  state: IGmCombatInterventionState,
): IGmCombatProjectedEffectResult | IGmCombatProjectedEffectFailure {
  const { correction, publicSummary: summary = CORRECTED } = payload;

  if (correction.family === 'turn-order') {
    return buildTurnOrderEffect(correction, state, summary);
  }

  if (correction.family === 'objective-state') {
    return buildObjectiveStateEffect(correction, state, summary);
  }

  const unit = state.units[correction.unitId];
  if (!unit) {
    return {
      code: 'combat-unit-not-found',
      reason: 'This unit is not in this battle.',
      affectedRefs: [unitRef(correction.unitId)],
    };
  }

  switch (correction.family) {
    case 'attack-resolution':
      return buildAttackResolutionEffect(correction, unit, summary);
    case 'equipment-restore':
      return buildEquipmentRestoreEffect(correction, unit, summary);
    case 'reposition-facing':
      return buildRepositionFacingEffect(correction, unit, summary);
    case 'damage-critical':
      return buildDamageCriticalEffect(correction, unit, summary);
    case 'heat-ammo':
      return buildHeatAmmoEffect(correction, unit, summary);
    case 'lifecycle':
      return buildLifecycleEffect(correction, unit, summary);
  }
}

function buildRepositionFacingEffect(
  correction: IGmCombatRepositionFacingCorrection,
  unit: IGmCombatInterventionUnitState,
  summary: string,
): IGmCombatProjectedEffectResult | IGmCombatProjectedEffectFailure {
  if (
    !correction.position &&
    correction.facing === undefined &&
    correction.secondaryFacing === undefined
  ) {
    return {
      code: 'combat-reposition-facing-empty',
      reason: 'Enter a hex or a facing.',
      affectedRefs: [unitRef(unit.id)],
    };
  }

  const after = {
    position: correction.position,
    facing: correction.facing,
    secondaryFacing: correction.secondaryFacing,
  };
  const changedStateRefs = [
    unitRef(unit.id),
    ...(correction.position ? [unitFieldRef(unit.id, 'position')] : []),
    ...(correction.facing !== undefined
      ? [unitFieldRef(unit.id, 'facing')]
      : []),
    ...(correction.secondaryFacing !== undefined
      ? [unitFieldRef(unit.id, 'secondaryFacing')]
      : []),
  ];

  return {
    summary,
    changedStateRefs,
    effect: {
      type: 'gm.combat.reposition_facing_corrected',
      family: 'reposition-facing',
      unitId: unit.id,
      before: {
        position: unit.position,
        facing: unit.facing,
        secondaryFacing: unit.secondaryFacing,
      },
      after,
      changedStateRefs,
      publicSummary: summary,
    },
  };
}

function buildDamageCriticalEffect(
  correction: IGmCombatDamageCriticalCorrection,
  unit: IGmCombatInterventionUnitState,
  summary: string,
): IGmCombatProjectedEffectResult | IGmCombatProjectedEffectFailure {
  if (
    !hasObjectKeys(correction.armor) &&
    !hasObjectKeys(correction.structure) &&
    correction.componentDamage === undefined &&
    correction.destroyedLocations === undefined &&
    correction.destroyedEquipment === undefined
  ) {
    return {
      code: 'combat-damage-critical-empty',
      reason: 'Enter the armor or structure of a location.',
      affectedRefs: [unitRef(unit.id)],
    };
  }

  const after = {
    armor: correction.armor
      ? { ...unit.armor, ...correction.armor }
      : undefined,
    structure: correction.structure
      ? { ...unit.structure, ...withTorsoMirrors(correction.structure) }
      : undefined,
    componentDamage: correction.componentDamage,
    destroyedLocations: correction.destroyedLocations,
    destroyedEquipment: correction.destroyedEquipment,
  };
  const changedStateRefs = [
    unitRef(unit.id),
    unitFieldRef(unit.id, 'damage'),
    ...(correction.componentDamage
      ? [unitFieldRef(unit.id, 'componentDamage')]
      : []),
  ];

  return {
    summary,
    changedStateRefs,
    effect: {
      type: 'gm.combat.damage_critical_corrected',
      family: 'damage-critical',
      unitId: unit.id,
      before: {
        armor: unit.armor,
        structure: unit.structure,
        componentDamage: unit.componentDamage,
        destroyedLocations: unit.destroyedLocations,
        destroyedEquipment: unit.destroyedEquipment,
      },
      after,
      changedStateRefs,
      publicSummary: summary,
    },
  };
}

/** Front and rear of a torso share one structure, as in the engine. */
function withTorsoMirrors(
  structure: Record<string, number>,
): Record<string, number> {
  const next = { ...structure };
  for (const [location, value] of Object.entries(structure)) {
    const mirror = torsoStructureMirror(location);
    if (mirror) next[mirror] = value;
  }
  return next;
}

function buildHeatAmmoEffect(
  correction: IGmCombatHeatAmmoCorrection,
  unit: IGmCombatInterventionUnitState,
  summary: string,
): IGmCombatProjectedEffectResult | IGmCombatProjectedEffectFailure {
  if (
    correction.heat === undefined &&
    !hasObjectKeys(correction.ammo) &&
    !hasObjectKeys(correction.ammoState)
  ) {
    return {
      code: 'combat-heat-ammo-empty',
      reason: 'Enter the heat or the rounds of an ammunition bin.',
      affectedRefs: [unitRef(unit.id)],
    };
  }

  const after = {
    heat: correction.heat,
    ammo: correction.ammo ? { ...unit.ammo, ...correction.ammo } : undefined,
    ammoState: correction.ammoState
      ? { ...(unit.ammoState ?? {}), ...correction.ammoState }
      : undefined,
  };
  const changedStateRefs = [
    unitRef(unit.id),
    ...(correction.heat !== undefined ? [unitFieldRef(unit.id, 'heat')] : []),
    ...(correction.ammo ? [unitFieldRef(unit.id, 'ammo')] : []),
    ...(correction.ammoState ? [unitFieldRef(unit.id, 'ammoState')] : []),
  ];

  return {
    summary,
    changedStateRefs,
    effect: {
      type: 'gm.combat.heat_ammo_corrected',
      family: 'heat-ammo',
      unitId: unit.id,
      before: {
        heat: unit.heat,
        ammo: unit.ammo,
        ammoState: unit.ammoState,
      },
      after,
      changedStateRefs,
      publicSummary: summary,
    },
  };
}

function buildTurnOrderEffect(
  correction: IGmCombatTurnOrderCorrection,
  state: IGmCombatInterventionState,
  summary: string,
): IGmCombatProjectedEffectResult | IGmCombatProjectedEffectFailure {
  if (
    !Object.hasOwn(correction, 'phase') &&
    !Object.hasOwn(correction, 'initiativeWinner') &&
    !Object.hasOwn(correction, 'firstMover') &&
    !Object.hasOwn(correction, 'activationIndex') &&
    !Object.hasOwn(correction, 'initiativeOrder') &&
    !Object.hasOwn(correction, 'activeUnitId')
  ) {
    return {
      code: 'combat-turn-order-empty',
      reason: 'Choose who won initiative or who moves first.',
      affectedRefs: [gameFieldRef(state.gameId, 'turn-order')],
    };
  }

  const unknownOrderUnit = correction.initiativeOrder?.find(
    (unitId) => !state.units[unitId],
  );
  if (unknownOrderUnit) {
    return {
      code: 'combat-initiative-unit-not-found',
      reason: 'The initiative order names a unit that is not in this battle.',
      affectedRefs: [unitRef(unknownOrderUnit)],
    };
  }

  if (correction.activeUnitId && !state.units[correction.activeUnitId]) {
    return {
      code: 'combat-active-unit-not-found',
      reason: 'This unit is not in this battle.',
      affectedRefs: [unitRef(correction.activeUnitId)],
    };
  }

  const initiativeOrder = correction.initiativeOrder ?? state.initiativeOrder;
  const activeUnitIndex =
    correction.activationIndex ??
    resolveActivationIndex(initiativeOrder, correction.activeUnitId);
  const after = {
    phase: correction.phase,
    initiativeWinner: correction.initiativeWinner,
    firstMover: correction.firstMover,
    activationIndex: activeUnitIndex,
    initiativeOrder,
    activeUnitId:
      correction.activeUnitId ??
      resolveActiveUnitId(initiativeOrder, activeUnitIndex),
  };
  const changedStateRefs = [
    gameRef(state.gameId),
    gameFieldRef(state.gameId, 'turn-order'),
  ];

  return {
    summary,
    changedStateRefs,
    effect: {
      type: 'gm.combat.turn_order_corrected',
      family: 'turn-order',
      before: {
        phase: state.phase,
        initiativeWinner: state.initiativeWinner,
        firstMover: state.firstMover,
        activationIndex: state.activationIndex,
        initiativeOrder: state.initiativeOrder,
        activeUnitId: state.activeUnitId,
      },
      after,
      changedStateRefs,
      publicSummary: summary,
    },
  };
}

function buildLifecycleEffect(
  correction: IGmCombatLifecycleCorrection,
  unit: IGmCombatInterventionUnitState,
  summary: string,
): IGmCombatProjectedEffectResult {
  const after = lifecyclePatch(correction);
  const changedStateRefs = [
    unitRef(unit.id),
    unitFieldRef(unit.id, 'lifecycle'),
  ];

  return {
    summary,
    changedStateRefs,
    effect: {
      type: 'gm.combat.lifecycle_corrected',
      family: 'lifecycle',
      unitId: unit.id,
      before: {
        destroyed: unit.destroyed,
        destructionCause: unit.destructionCause,
        hasEjected: unit.hasEjected,
        isWithdrawing: unit.isWithdrawing,
        hasRetreated: unit.hasRetreated,
        shutdown: unit.shutdown,
        rescued: unit.rescued,
        retreatTargetEdge: unit.retreatTargetEdge,
      },
      after,
      changedStateRefs,
      publicSummary: summary,
    },
  };
}

function buildAttackResolutionEffect(
  correction: IGmCombatAttackResolutionCorrection,
  unit: IGmCombatInterventionUnitState,
  summary: string,
): IGmCombatProjectedEffectResult | IGmCombatProjectedEffectFailure {
  if (correction.changes.length === 0) {
    return {
      code: 'combat-attack-resolution-invalid',
      reason: 'Choose an attack of this turn and change what it did.',
      affectedRefs: [unitRef(unit.id)],
    };
  }
  const { armor, structure } = unit;
  const after = {
    armor: { ...armor },
    structure: { ...structure },
  };
  for (const change of correction.changes) {
    after.armor[change.location] = change.armor;
    Object.assign(
      after.structure,
      withTorsoMirrors({ [change.location]: change.structure }),
    );
  }
  const changedStateRefs = [unitRef(unit.id), unitFieldRef(unit.id, 'damage')];

  return {
    summary,
    changedStateRefs,
    effect: {
      type: 'gm.combat.attack_resolution_corrected',
      family: 'attack-resolution',
      unitId: unit.id,
      attackSequence: correction.attackSequence,
      before: { armor, structure },
      after,
      changedStateRefs,
      publicSummary: summary,
    },
  };
}

function buildEquipmentRestoreEffect(
  correction: IGmCombatEquipmentRestoreCorrection,
  unit: IGmCombatInterventionUnitState,
  summary: string,
): IGmCombatProjectedEffectResult {
  const changedStateRefs = [
    unitRef(unit.id),
    unitFieldRef(unit.id, 'componentDamage'),
  ];

  return {
    summary,
    changedStateRefs,
    effect: {
      type: 'gm.combat.equipment_restored',
      family: 'equipment-restore',
      unitId: unit.id,
      hitSequence: correction.hitSequence,
      after: withEquipment(unit, correction),
      changedStateRefs,
      publicSummary: summary,
    },
  };
}

function buildObjectiveStateEffect(
  correction: IGmCombatObjectiveStateCorrection,
  state: IGmCombatInterventionState,
  summary: string,
): IGmCombatProjectedEffectResult | IGmCombatProjectedEffectFailure {
  const before = findObjectiveMarker(state, correction);
  const after = buildObjectiveMarkerAfter(correction, before);

  if (!after) {
    return {
      code: 'combat-objective-marker-not-found',
      reason: 'This battle has no such objective.',
      affectedRefs: [gameFieldRef(state.gameId, 'objectives')],
    };
  }

  const changedStateRefs = [
    gameRef(state.gameId),
    objectiveRef(after.id),
    objectiveHexRef(after.hexKey),
  ];

  return {
    summary,
    changedStateRefs,
    effect: {
      type: 'gm.combat.objective_state_corrected',
      family: 'objective-state',
      objectiveId: after.id,
      before,
      after,
      changedStateRefs,
      publicSummary: summary,
    },
  };
}
