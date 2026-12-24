/**
 * Physical attack command family: punch, kick, push, charge, DFA, melee.
 *
 * Physical attacks resolve as single irreversible actions (unlike a
 * multi-weapon volley). All variants set `requiresConfirmation: true`
 * because a charge or DFA can self-damage and a player must opt in.
 */

import type { ITacticalCommandContext } from '@/types/gameplay';

import { GamePhase, type ITacticalCommand } from '@/types/gameplay';
import {
  physicalAttackTypeLabel,
  type IPhysicalAttackOption,
  type PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks/types';

import { REASON_COPY } from '../../PhysicalAttackPanel.helpers';

export function buildPhysicalAttackCommands(
  ctx?: ITacticalCommandContext & {
    readonly activeUnitSmallKind?: 'platoon' | 'squad';
  },
): readonly ITacticalCommand[] {
  // Equipment-reality gate (battle-armor-combat "Vibroclaw Attack", per
  // `wire-vibroclaw-attack-dispatch`): the vibro-claw button is HIDDEN —
  // not merely disabled — unless the active BA squad mounts claws.
  // `undefined` (legacy contexts without the flag) keeps it hidden too:
  // only a squad context explicitly reporting claws renders it.
  const showVibroClaw = (ctx?.activeUnitVibroClawCount ?? 0) >= 1;
  return [
    PhysicalPunchCommand,
    PhysicalKickCommand,
    PhysicalPushCommand,
    PhysicalTripCommand,
    PhysicalThrashCommand,
    PhysicalJumpJetAttackCommand,
    PhysicalBrushOffCommand,
    PhysicalGrappleCommand,
    PhysicalBreakGrappleCommand,
    PhysicalChargeCommand,
    PhysicalDeathFromAboveCommand,
    PhysicalClubCommand,
    PhysicalSwordCommand,
    PhysicalMaceCommand,
    PhysicalLanceCommand,
    PhysicalRetractableBladeCommand,
    PhysicalFlailCommand,
    PhysicalWreckingBallCommand,
    ...carriedToolCommands(ctx),
    ...(ctx?.activeUnitSmallKind === 'squad'
      ? [
          PhysicalLegAttackCommand,
          squadCommand('swarm', 'Swarm Attack'),
          squadCommand('stop-swarm', 'Stop Swarming'),
        ]
      : []),
    ...(showVibroClaw ? [PhysicalVibroClawCommand] : []),
  ];
}

/** Shown for battle armor squads only. */
const PhysicalLegAttackCommand: ITacticalCommand = {
  id: 'physical.leg-attack',
  category: 'physical',
  label: 'Leg Attack',
  phaseConstraints: [GamePhase.PhysicalAttack],
  requiresConfirmation: true,
  undoable: false,
  targetsEnemy: true,
  availability(ctx) {
    return requireProjectedPhysicalAttack(ctx, ['leg-attack']);
  },
  commit() {
    return {
      actionId: 'physical-attack',
      payload: { attackType: 'leg-attack' },
    };
  },
};

/** A swarm order of a battle armor squad. */
function squadCommand(
  attackType: 'swarm' | 'stop-swarm',
  label: string,
): ITacticalCommand {
  return {
    ...PhysicalLegAttackCommand,
    id: `physical.${attackType}`,
    label,
    availability(ctx) {
      return requireProjectedPhysicalAttack(ctx, [attackType]);
    },
    commit() {
      return { actionId: 'physical-attack', payload: { attackType } };
    },
  };
}

const PhysicalVibroClawCommand: ITacticalCommand = {
  id: 'physical.vibro-claw',
  category: 'physical',
  label: 'Vibro-Claw',
  phaseConstraints: [GamePhase.PhysicalAttack],
  requiresConfirmation: true,
  undoable: false,
  targetsEnemy: true,
  availability(ctx) {
    return requireActiveAndTarget(ctx);
  },
  commit(ctx) {
    return {
      actionId: 'vibro-claw-attack',
      payload: { targetUnitId: ctx.targetUnitId ?? undefined },
    };
  },
};

function requireActiveAndTarget(ctx: {
  activeUnitId: string | null;
  canAct: boolean;
  targetUnitId: string | null;
}): { available: true } | { available: false; reason: string } {
  if (!ctx.activeUnitId)
    return { available: false, reason: 'No unit is active.' };
  if (!ctx.canAct) return { available: false, reason: 'Not your turn.' };
  if (!ctx.targetUnitId) {
    return { available: false, reason: 'Select an enemy target first.' };
  }
  return { available: true };
}

function requireProjectedPhysicalAttack(
  ctx: ITacticalCommandContext,
  attackTypes: readonly PhysicalAttackType[],
): { available: true } | { available: false; reason: string } {
  const base = requireActiveAndTarget(ctx);
  if (!base.available) return base;

  const projectedOption = ctx.targetPhysicalAttackOption;
  if (projectedOption && attackTypes.includes(projectedOption.attackType)) {
    return physicalOptionAvailability(projectedOption);
  }

  const projectedOptions =
    ctx.targetPhysicalAttackOptions?.filter((option) =>
      attackTypes.includes(option.attackType),
    ) ?? [];
  if (projectedOptions.length === 0) {
    return { available: true };
  }
  if (projectedOptions.some(isPhysicalOptionAvailable)) {
    return { available: true };
  }

  const firstBlockedOption = projectedOptions[0];
  return firstBlockedOption
    ? physicalOptionAvailability(firstBlockedOption)
    : { available: true };
}

function physicalOptionAvailability(
  option: IPhysicalAttackOption,
): { available: true } | { available: false; reason: string } {
  if (isPhysicalOptionAvailable(option)) return { available: true };

  return {
    available: false,
    reason: physicalProjectionBlockedReason(option),
  };
}

function isPhysicalOptionAvailable(option: IPhysicalAttackOption): boolean {
  return option.toHit.allowed && option.restrictionsFailed.length === 0;
}

function physicalProjectionBlockedReason(
  projectedOption: IPhysicalAttackOption,
): string {
  const reasonCode =
    projectedOption.restrictionsFailed[0] ??
    projectedOption.toHit.restrictionReasonCode;

  return (
    projectedOption.toHit.restrictionReason ??
    (reasonCode ? REASON_COPY[reasonCode] : undefined) ??
    'Physical attack is blocked by the current projection.'
  );
}

const PhysicalPunchCommand: ITacticalCommand = {
  id: 'physical.punch',
  category: 'physical',
  label: 'Punch',
  phaseConstraints: [GamePhase.PhysicalAttack],
  requiresConfirmation: true,
  undoable: false,
  targetsEnemy: true,
  availability(ctx) {
    return requireProjectedPhysicalAttack(ctx, ['punch']);
  },
  commit() {
    return { actionId: 'physical-attack', payload: { attackType: 'punch' } };
  },
};

const PhysicalKickCommand: ITacticalCommand = {
  id: 'physical.kick',
  category: 'physical',
  label: 'Kick',
  phaseConstraints: [GamePhase.PhysicalAttack],
  requiresConfirmation: true,
  undoable: false,
  targetsEnemy: true,
  availability(ctx) {
    return requireProjectedPhysicalAttack(ctx, ['kick']);
  },
  commit() {
    return { actionId: 'physical-attack', payload: { attackType: 'kick' } };
  },
};

const PhysicalPushCommand: ITacticalCommand = {
  id: 'physical.push',
  category: 'physical',
  label: 'Push',
  phaseConstraints: [GamePhase.PhysicalAttack],
  requiresConfirmation: true,
  undoable: false,
  targetsEnemy: true,
  availability(ctx) {
    return requireProjectedPhysicalAttack(ctx, ['push']);
  },
  commit() {
    return { actionId: 'physical-attack', payload: { attackType: 'push' } };
  },
};

const PhysicalTripCommand: ITacticalCommand = {
  id: 'physical.trip',
  category: 'physical',
  label: 'Trip',
  phaseConstraints: [GamePhase.PhysicalAttack],
  requiresConfirmation: true,
  undoable: false,
  targetsEnemy: true,
  availability(ctx) {
    return requireProjectedPhysicalAttack(ctx, ['trip']);
  },
  commit() {
    return { actionId: 'physical-attack', payload: { attackType: 'trip' } };
  },
};

const PhysicalThrashCommand: ITacticalCommand = {
  id: 'physical.thrash',
  category: 'physical',
  label: 'Thrash',
  phaseConstraints: [GamePhase.PhysicalAttack],
  requiresConfirmation: true,
  undoable: false,
  targetsEnemy: true,
  availability(ctx) {
    return requireProjectedPhysicalAttack(ctx, ['thrash']);
  },
  commit() {
    return { actionId: 'physical-attack', payload: { attackType: 'thrash' } };
  },
};

const PhysicalJumpJetAttackCommand: ITacticalCommand = {
  id: 'physical.jump-jet-attack',
  category: 'physical',
  label: 'Jump Jet Attack',
  phaseConstraints: [GamePhase.PhysicalAttack],
  requiresConfirmation: true,
  undoable: false,
  targetsEnemy: true,
  availability(ctx) {
    return requireProjectedPhysicalAttack(ctx, ['jump-jet-attack']);
  },
  commit() {
    return {
      actionId: 'physical-attack',
      payload: { attackType: 'jump-jet-attack', limb: 'rightLeg' },
    };
  },
};

const PhysicalBrushOffCommand: ITacticalCommand = {
  id: 'physical.brush-off',
  category: 'physical',
  label: 'Brush Off',
  phaseConstraints: [GamePhase.PhysicalAttack],
  requiresConfirmation: true,
  undoable: false,
  targetsEnemy: true,
  availability(ctx) {
    return requireProjectedPhysicalAttack(ctx, ['brush-off']);
  },
  commit() {
    return {
      actionId: 'physical-attack',
      payload: { attackType: 'brush-off', limb: 'rightArm' },
    };
  },
};

const PhysicalGrappleCommand: ITacticalCommand = {
  id: 'physical.grapple',
  category: 'physical',
  label: 'Grapple',
  phaseConstraints: [GamePhase.PhysicalAttack],
  requiresConfirmation: true,
  undoable: false,
  targetsEnemy: true,
  availability(ctx) {
    return requireProjectedPhysicalAttack(ctx, ['grapple']);
  },
  commit() {
    return { actionId: 'physical-attack', payload: { attackType: 'grapple' } };
  },
};

const PhysicalBreakGrappleCommand: ITacticalCommand = {
  id: 'physical.break-grapple',
  category: 'physical',
  label: 'Break Grapple',
  phaseConstraints: [GamePhase.PhysicalAttack],
  requiresConfirmation: true,
  undoable: false,
  targetsEnemy: true,
  availability(ctx) {
    return requireProjectedPhysicalAttack(ctx, ['break-grapple']);
  },
  commit() {
    return {
      actionId: 'physical-attack',
      payload: { attackType: 'break-grapple' },
    };
  },
};

const PhysicalChargeCommand: ITacticalCommand = {
  id: 'physical.charge',
  category: 'physical',
  label: 'Charge',
  phaseConstraints: [GamePhase.PhysicalAttack],
  requiresConfirmation: true,
  undoable: false,
  targetsEnemy: true,
  availability(ctx) {
    return requireProjectedPhysicalAttack(ctx, ['charge']);
  },
  commit() {
    return { actionId: 'physical-attack', payload: { attackType: 'charge' } };
  },
};

const PhysicalDeathFromAboveCommand: ITacticalCommand = {
  id: 'physical.dfa',
  category: 'physical',
  label: 'Death From Above',
  phaseConstraints: [GamePhase.PhysicalAttack],
  requiresConfirmation: true,
  undoable: false,
  targetsEnemy: true,
  availability(ctx) {
    const base = requireProjectedPhysicalAttack(ctx, ['dfa']);
    if (!base.available) return base;
    // DFA requires jump-jet capacity. Until the context carries unit
    // capabilities, the engine refuses non-jumping units. Wave 7.3+
    // upgrades this to a `disabledReason: "No jump jets equipped."`
    return { available: true };
  },
  commit() {
    return { actionId: 'physical-attack', payload: { attackType: 'dfa' } };
  },
};

/**
 * A hand weapon's command: open only when the unit holds the weapon, and
 * staged on the arm the projection says can swing it.
 */
function weaponCommand(
  id: string,
  attackType: PhysicalAttackType,
  label: string,
): ITacticalCommand {
  const rows = (ctx: ITacticalCommandContext) =>
    [
      ...(ctx.targetPhysicalAttackOption
        ? [ctx.targetPhysicalAttackOption]
        : []),
      ...(ctx.targetPhysicalAttackOptions ?? []),
    ].filter((option) => option.attackType === attackType);
  return {
    id,
    category: 'physical',
    label,
    phaseConstraints: [GamePhase.PhysicalAttack],
    requiresConfirmation: true,
    undoable: false,
    targetsEnemy: true,
    availability(ctx) {
      const base = requireProjectedPhysicalAttack(ctx, [attackType]);
      if (!base.available) return base;
      const projected =
        ctx.targetPhysicalAttackOption ?? ctx.targetPhysicalAttackOptions;
      return projected && rows(ctx).length === 0
        ? { available: false, reason: `No ${label} equipped.` }
        : base;
    },
    commit(ctx) {
      const limb = rows(ctx).find(isPhysicalOptionAvailable)?.limb;
      return {
        actionId: 'physical-attack',
        payload: { attackType, ...(limb ? { limb } : {}) },
      };
    },
  };
}

const PhysicalClubCommand = weaponCommand(
  'physical.club',
  'hatchet',
  'Hatchet',
);
const PhysicalSwordCommand = weaponCommand('physical.sword', 'sword', 'Sword');
const PhysicalMaceCommand = weaponCommand('physical.mace', 'mace', 'Mace');
const PhysicalLanceCommand = weaponCommand('physical.lance', 'lance', 'Lance');
const PhysicalRetractableBladeCommand = weaponCommand(
  'physical.retractable-blade',
  'retractable-blade',
  'Retractable Blade',
);
const PhysicalFlailCommand = weaponCommand('physical.flail', 'flail', 'Flail');
const PhysicalWreckingBallCommand = weaponCommand(
  'physical.wrecking-ball',
  'wrecking-ball',
  'Wrecking Ball',
);

const TOOL_ATTACK_TYPES: readonly PhysicalAttackType[] = [
  'backhoe',
  'chainsaw',
  'dual-saw',
  'combine',
  'mining-drill',
  'pile-driver',
  'rock-cutter',
  'spot-welder',
  'chain-whip',
  'vibroblade',
];

const TOOL_COMMANDS = TOOL_ATTACK_TYPES.map((attackType) => ({
  attackType,
  command: weaponCommand(
    `physical.${attackType}`,
    attackType,
    physicalAttackTypeLabel(attackType),
  ),
}));

/** The commands of the tools and blades the projection says the unit mounts. */
function carriedToolCommands(
  ctx: ITacticalCommandContext | undefined,
): readonly ITacticalCommand[] {
  const projected = new Set(
    [
      ctx?.targetPhysicalAttackOption,
      ...(ctx?.targetPhysicalAttackOptions ?? []),
    ].map((option) => option?.attackType),
  );
  return TOOL_COMMANDS.filter(({ attackType }) =>
    projected.has(attackType),
  ).map(({ command }) => command);
}
