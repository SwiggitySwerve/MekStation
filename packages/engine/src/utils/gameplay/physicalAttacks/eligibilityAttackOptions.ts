import type { EligibilityBaseInput } from './eligibilityBaseInput';
import type { IEligibilityContext } from './eligibilityContext';
import type { IPhysicalAttackInput, IPhysicalAttackOption } from './types';

import { bothArmsOption } from './bothArms';
import { carriedPhysicalWeapons, isTorsoLimb } from './carriedWeapons';
import { canClub, canFindClub } from './clubs';
import { buildOption } from './eligibilityOptionFactory';
import { canGasAttack } from './gasAttack';
import {
  canBrushOffPhysical,
  canBreakGrapplePhysical,
  canCharge,
  canDFA,
  canGrapplePhysical,
  canKick,
  canFrenzy,
  canLegAttack,
  canStopSwarm,
  canSwarmAttack,
  canJumpJetAttackPhysical,
  canMeleeWeapon,
  canPunch,
  canPush,
  canThrashPhysical,
  canTripPhysical,
} from './restrictions';

const TACOPS_JUMP_JET_ATTACK_OPTIONS = new Set([
  'tacops_jump_jet_attack',
  'advanced_combat_tac_ops_jump_jet_attack',
  'jump_jet_attack',
]);

function jumpJetAttackOptionEnabled(context: IEligibilityContext): boolean {
  if (context.tacOpsJumpJetAttackEnabled === true) return true;
  return (
    context.optionalRules?.some((rule) =>
      TACOPS_JUMP_JET_ATTACK_OPTIONS.has(
        rule
          .trim()
          .toLowerCase()
          .replace(/[\s-]+/g, '_'),
      ),
    ) ?? false
  );
}

function appendGrappleOptions(
  attackOptions: IPhysicalAttackOption[],
  baseInput: EligibilityBaseInput,
  context: IEligibilityContext,
  targetId: string,
): void {
  const grapplingEnabled =
    baseInput.tacOpsGrapplingEnabled === true ||
    baseInput.optionalRules?.some((rule) =>
      [
        'tacops_grappling',
        'advanced_combat_tac_ops_grappling',
        'grappling',
      ].includes(
        rule
          .trim()
          .toLowerCase()
          .replace(/[\s-]+/g, '_'),
      ),
    );
  if (!grapplingEnabled) return;

  const grappleInput: IPhysicalAttackInput = {
    ...baseInput,
    attackType: 'grapple',
    weaponsFiredFromArm: context.weaponsFiredThisTurn,
  };
  attackOptions.push(
    buildOption('grapple', grappleInput, canGrapplePhysical(grappleInput)),
  );

  if (baseInput.attackerGrappledTargetId !== targetId) return;

  const breakGrappleInput: IPhysicalAttackInput = {
    ...baseInput,
    attackType: 'break-grapple',
  };
  attackOptions.push(
    buildOption(
      'break-grapple',
      breakGrappleInput,
      canBreakGrapplePhysical(breakGrappleInput),
    ),
  );
}

function appendBrushOffOption(
  attackOptions: IPhysicalAttackOption[],
  baseInput: EligibilityBaseInput,
  context: IEligibilityContext,
): void {
  if (
    baseInput.targetIsSwarmingInfantryOnAttacker !== true &&
    baseInput.targetIsINarcPod !== true
  ) {
    return;
  }

  const brushOffInput: IPhysicalAttackInput = {
    ...baseInput,
    attackType: 'brush-off',
    arm: 'right',
    limb: 'rightArm',
    weaponsFiredFromArm: context.weaponsFiredFromRightArm,
  };
  attackOptions.push(
    buildOption(
      'brush-off',
      brushOffInput,
      canBrushOffPhysical(brushOffInput),
      'rightArm',
    ),
  );
}

function appendTripOption(
  attackOptions: IPhysicalAttackOption[],
  baseInput: EligibilityBaseInput,
): void {
  const tripInput: IPhysicalAttackInput = {
    ...baseInput,
    attackType: 'trip',
  };
  attackOptions.push(
    buildOption('trip', tripInput, canTripPhysical(tripInput)),
  );
}

function appendThrashOption(
  attackOptions: IPhysicalAttackOption[],
  baseInput: EligibilityBaseInput,
  context: IEligibilityContext,
  targetDistance: number,
): void {
  if (targetDistance !== 0) return;

  const thrashInput: IPhysicalAttackInput = {
    ...baseInput,
    attackType: 'thrash',
    weaponsFiredFromArm: [
      ...(context.weaponsFiredThisTurn ?? [
        ...(context.weaponsFiredFromLeftArm ?? []),
        ...(context.weaponsFiredFromRightArm ?? []),
      ]),
    ],
  };
  attackOptions.push(
    buildOption('thrash', thrashInput, canThrashPhysical(thrashInput)),
  );
}

function appendJumpJetOption(
  attackOptions: IPhysicalAttackOption[],
  baseInput: EligibilityBaseInput,
  context: IEligibilityContext,
  targetDistance: number,
): void {
  if (targetDistance !== 1 || !jumpJetAttackOptionEnabled(context)) return;

  const jumpJetSelectedLeg = context.jumpJetAttackSelectedLeg ?? 'right';
  const limb = jumpJetSelectedLeg === 'left' ? 'leftLeg' : 'rightLeg';
  const jumpJetAttackInput: IPhysicalAttackInput = {
    ...baseInput,
    attackType: 'jump-jet-attack',
    limb,
    jumpJetAttackSelectedLeg: jumpJetSelectedLeg,
  };
  attackOptions.push(
    buildOption(
      'jump-jet-attack',
      jumpJetAttackInput,
      canJumpJetAttackPhysical(jumpJetAttackInput),
      limb,
    ),
  );
}

/**
 * Pick Up Club, only while the unit may, and Club while it carries one. The
 * first is aimed at no one; it rides with the rows of each enemy in reach.
 */
function appendClubOptions(
  attackOptions: IPhysicalAttackOption[],
  baseInput: EligibilityBaseInput,
  context: IEligibilityContext,
): void {
  const weaponsFiredFromArm = [
    ...(context.weaponsFiredFromLeftArm ?? []),
    ...(context.weaponsFiredFromRightArm ?? []),
  ];
  const find: IPhysicalAttackInput = {
    ...baseInput,
    attackType: 'find-club',
    weaponsFiredFromArm,
  };
  const restriction = canFindClub(find);
  if (restriction.allowed) {
    attackOptions.push(buildOption('find-club', find, restriction));
  }
  if (!baseInput.attackerCarriedClub) return;
  const swing: IPhysicalAttackInput = {
    ...baseInput,
    attackType: 'club',
    weaponsFiredFromArm,
  };
  attackOptions.push(buildOption('club', swing, canClub(swing)));
}

function appendMeleeWeaponOptions(
  attackOptions: IPhysicalAttackOption[],
  baseInput: EligibilityBaseInput,
  context: IEligibilityContext,
): void {
  for (const { attackType, limb } of carriedPhysicalWeapons(
    baseInput.attackerCriticalSlots,
  )) {
    const meleeInput: IPhysicalAttackInput = {
      ...baseInput,
      attackType,
      arm: isTorsoLimb(limb)
        ? undefined
        : limb === 'leftArm'
          ? 'left'
          : 'right',
      limb,
      weaponsFiredFromArm: isTorsoLimb(limb)
        ? undefined
        : limb === 'leftArm'
          ? context.weaponsFiredFromLeftArm
          : context.weaponsFiredFromRightArm,
    };
    attackOptions.push(
      buildOption(attackType, meleeInput, canMeleeWeapon(meleeInput), limb),
    );
  }
}

export function buildEligibilityAttackOptions(options: {
  readonly baseInput: EligibilityBaseInput;
  readonly context: IEligibilityContext;
  readonly targetDistance: number;
  readonly targetId: string;
  readonly chargeAttackerJumpedThisTurn: boolean;
}): readonly IPhysicalAttackOption[] {
  const {
    baseInput,
    chargeAttackerJumpedThisTurn,
    context,
    targetDistance,
    targetId,
  } = options;
  const attackOptions: IPhysicalAttackOption[] = [];

  const gases = (['toxin-gas', 'pheromone-gas'] as const)
    .filter((type) =>
      type === 'toxin-gas'
        ? baseInput.gasAttack?.toxin
        : baseInput.gasAttack?.pheromone,
    )
    .map((attackType) => {
      const input: IPhysicalAttackInput = { ...baseInput, attackType };
      return buildOption(attackType, input, canGasAttack(input));
    });

  if (baseInput.frenzy) {
    const input: IPhysicalAttackInput = { ...baseInput, attackType: 'frenzy' };
    return [buildOption('frenzy', input, canFrenzy(input))];
  }

  if (baseInput.legAttack) {
    const legAttackInput: IPhysicalAttackInput = {
      ...baseInput,
      attackType: 'leg-attack',
      weaponsFiredFromArm: context.weaponsFiredThisTurn,
    };
    // An attached squad can only let go; its damage needs no order.
    if (baseInput.swarm?.attachedToTarget) {
      const stopInput: IPhysicalAttackInput = {
        ...legAttackInput,
        attackType: 'stop-swarm',
      };
      return [buildOption('stop-swarm', stopInput, canStopSwarm(stopInput))];
    }
    const swarmInput: IPhysicalAttackInput = {
      ...legAttackInput,
      attackType: 'swarm',
    };
    return [
      ...gases,
      buildOption('leg-attack', legAttackInput, canLegAttack(legAttackInput)),
      buildOption('swarm', swarmInput, canSwarmAttack(swarmInput)),
    ];
  }

  // A punch with both arms when both may strike, then one row per arm.
  const leftPunchInput: IPhysicalAttackInput = {
    ...baseInput,
    attackType: 'punch',
    arm: 'left',
    limb: 'leftArm',
    weaponsFiredFromArm: context.weaponsFiredFromLeftArm,
  };
  const leftPunchRestriction = canPunch(leftPunchInput);
  const leftPunch = buildOption(
    'punch',
    leftPunchInput,
    leftPunchRestriction,
    'leftArm',
  );

  const rightPunchInput: IPhysicalAttackInput = {
    ...baseInput,
    attackType: 'punch',
    arm: 'right',
    limb: 'rightArm',
    weaponsFiredFromArm: context.weaponsFiredFromRightArm,
  };
  const rightPunchRestriction = canPunch(rightPunchInput);
  const punches = [
    leftPunch,
    buildOption('punch', rightPunchInput, rightPunchRestriction, 'rightArm'),
  ];
  attackOptions.push(...bothArmsOption(punches), ...punches);

  // Kick × 2 legs.
  const leftKickInput: IPhysicalAttackInput = {
    ...baseInput,
    attackType: 'kick',
    limb: 'leftLeg',
  };
  const leftKickRestriction = canKick(leftKickInput);
  attackOptions.push(
    buildOption('kick', leftKickInput, leftKickRestriction, 'leftLeg'),
  );

  const rightKickInput: IPhysicalAttackInput = {
    ...baseInput,
    attackType: 'kick',
    limb: 'rightLeg',
  };
  const rightKickRestriction = canKick(rightKickInput);
  attackOptions.push(
    buildOption('kick', rightKickInput, rightKickRestriction, 'rightLeg'),
  );

  // Charge — restricted by `canCharge`. Per spec scenario "Charge
  // option requires ran this turn", attackers that didn't run receive
  // `restrictionsFailed: ['NoRunThisTurn']`.
  const chargeInput: IPhysicalAttackInput = {
    ...baseInput,
    attackType: 'charge',
    attackerJumpedThisTurn: chargeAttackerJumpedThisTurn,
  };
  const chargeRestriction = canCharge(chargeInput);
  attackOptions.push(buildOption('charge', chargeInput, chargeRestriction));

  // DFA — restricted by `canDFA`. Spec scenario "DFA option requires
  // jumped this turn" mirrors charge.
  const dfaInput: IPhysicalAttackInput = {
    ...baseInput,
    attackType: 'dfa',
  };
  const dfaRestriction = canDFA(dfaInput);
  attackOptions.push(buildOption('dfa', dfaInput, dfaRestriction));

  // Push is gated by facing, posture, elevation, quirks, and optional
  // displacement-destination validity when callers can compute it.
  const pushInput: IPhysicalAttackInput = {
    ...baseInput,
    attackType: 'push',
    weaponsFiredFromArm: [
      ...(context.weaponsFiredFromLeftArm ?? []),
      ...(context.weaponsFiredFromRightArm ?? []),
    ],
  };
  attackOptions.push(buildOption('push', pushInput, canPush(pushInput)));

  appendGrappleOptions(attackOptions, baseInput, context, targetId);
  appendBrushOffOption(attackOptions, baseInput, context);
  appendTripOption(attackOptions, baseInput);
  appendThrashOption(attackOptions, baseInput, context, targetDistance);
  appendJumpJetOption(attackOptions, baseInput, context, targetDistance);
  appendMeleeWeaponOptions(attackOptions, baseInput, context);
  appendClubOptions(attackOptions, baseInput, context);

  return attackOptions;
}
