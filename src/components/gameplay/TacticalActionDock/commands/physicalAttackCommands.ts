/**
 * Physical attack command family: punch, kick, push, charge, DFA, melee.
 *
 * All variants ask for confirmation, because a charge or DFA can self-damage.
 * Most then stage a plan; the vibro-claw declares its attack at once.
 */

import type { ITacticalCommandContext } from '@/types/gameplay';

import { GamePhase, type ITacticalCommand } from '@/types/gameplay';
import {
  physicalAttackTypeLabel,
  type PhysicalAttackLimb,
  type PhysicalOrderLimb,
  type PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks/types';

import { attackTypeLabel } from '../../PhysicalAttackPanel.helpers';
import { requireActiveAndTarget } from './commandDescriptorHelpers';
import {
  isPhysicalOptionAvailable,
  requireProjectedPhysicalAttack,
} from './physicalAttackAvailability';

export function buildPhysicalAttackCommands(
  ctx?: ITacticalCommandContext & {
    readonly activeUnitSmallKind?: 'platoon' | 'squad' | 'proto';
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
    ...(ctx?.activeUnitSmallKind === 'proto' ? [PhysicalFrenzyCommand] : []),
    ...(ctx?.activeUnitSmallKind === 'platoon' ? gasCommands(ctx) : []),
    ...(showVibroClaw ? [PhysicalVibroClawCommand] : []),
  ];
}

/**
 * The gas orders of a platoon with gas effusers, shown once the rules have
 * listed them for the selected target.
 */
function gasCommands(
  ctx: ITacticalCommandContext,
): readonly ITacticalCommand[] {
  return (['toxin-gas', 'pheromone-gas'] as const)
    .filter((attackType) =>
      ctx.targetPhysicalAttackOptions?.some(
        (option) => option.attackType === attackType,
      ),
    )
    .map((attackType) => attackCommand(attackType));
}

function matchingOptions(
  ctx: ITacticalCommandContext,
  attackType: PhysicalAttackType,
) {
  return [
    ...(ctx.targetPhysicalAttackOption ? [ctx.targetPhysicalAttackOption] : []),
    ...(ctx.targetPhysicalAttackOptions ?? []),
  ].filter((option) => option.attackType === attackType);
}

// The melee picker and the map can have different targets. Stage the
// target the player just confirmed together with the attack.
function physicalOrder(
  ctx: ITacticalCommandContext,
  attackType: PhysicalAttackType,
  fixedLimb?: PhysicalOrderLimb,
) {
  const limb =
    fixedLimb ??
    matchingOptions(ctx, attackType).find(isPhysicalOptionAvailable)?.limb;
  return {
    actionId: 'physical-attack',
    payload: {
      attackType,
      targetUnitId: ctx.targetUnitId ?? undefined,
      ...(limb ? { limb } : {}),
    },
  };
}

/** An order that needs nothing but the target, and a fixed limb if it has one. */
function attackCommand(
  attackType: PhysicalAttackType,
  limb?: PhysicalAttackLimb,
  label = attackTypeLabel(attackType),
): ITacticalCommand {
  return {
    id: `physical.${attackType}`,
    category: 'physical',
    label,
    phaseConstraints: [GamePhase.PhysicalAttack],
    requiresConfirmation: true,
    undoable: false,
    targetsEnemy: true,
    availability: (ctx) => requireProjectedPhysicalAttack(ctx, [attackType]),
    commit: (ctx) => physicalOrder(ctx, attackType, limb),
  };
}

/** A ProtoMech's attack on a unit in its own hex. */
const PhysicalFrenzyCommand = attackCommand('frenzy');

// This declaration has no staged option in the physical attack list.
export const PhysicalVibroClawCommand: ITacticalCommand = {
  id: 'physical.vibro-claw',
  category: 'physical',
  label: 'Vibro-Claw',
  phaseConstraints: [GamePhase.PhysicalAttack],
  requiresConfirmation: true,
  undoable: false,
  targetsEnemy: true,
  availability: requireActiveAndTarget,
  commit(ctx) {
    return {
      actionId: 'vibro-claw-attack',
      payload: { targetUnitId: ctx.targetUnitId ?? undefined },
    };
  },
};

const PhysicalPunchCommand = attackCommand('punch');
const PhysicalKickCommand = attackCommand('kick');
const PhysicalPushCommand = attackCommand('push');
const PhysicalTripCommand = attackCommand('trip');
const PhysicalThrashCommand = attackCommand('thrash');
const PhysicalJumpJetAttackCommand = attackCommand(
  'jump-jet-attack',
  'rightLeg',
);
const PhysicalBrushOffCommand = attackCommand('brush-off', 'rightArm');
const PhysicalGrappleCommand = attackCommand('grapple');
const PhysicalBreakGrappleCommand = attackCommand('break-grapple');
const PhysicalChargeCommand = attackCommand('charge');
// The rules refuse a unit without jump jets.
const PhysicalDeathFromAboveCommand = attackCommand(
  'dfa',
  undefined,
  'Death From Above',
);

/**
 * A hand weapon's command: open only when the unit holds the weapon, and
 * staged on the arm the projection says can swing it.
 */
function weaponCommand(
  id: string,
  attackType: PhysicalAttackType,
): ITacticalCommand {
  const label = physicalAttackTypeLabel(attackType);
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
      return projected && matchingOptions(ctx, attackType).length === 0
        ? { available: false, reason: `No ${label} equipped.` }
        : base;
    },
    commit: (ctx) => physicalOrder(ctx, attackType),
  };
}

const PhysicalClubCommand = weaponCommand('physical.club', 'hatchet');
const PhysicalSwordCommand = weaponCommand('physical.sword', 'sword');
const PhysicalMaceCommand = weaponCommand('physical.mace', 'mace');
const PhysicalLanceCommand = weaponCommand('physical.lance', 'lance');
const PhysicalRetractableBladeCommand = weaponCommand(
  'physical.retractable-blade',
  'retractable-blade',
);
const PhysicalFlailCommand = weaponCommand('physical.flail', 'flail');
const PhysicalWreckingBallCommand = weaponCommand(
  'physical.wrecking-ball',
  'wrecking-ball',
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
  command: weaponCommand(`physical.${attackType}`, attackType),
}));

/** Picking a club up and swinging it; 'physical.club' is the hatchet's. */
const CLUB_COMMANDS = (
  [
    ['physical.find-club', 'find-club'],
    ['physical.improvised-club', 'club'],
  ] as const
).map(([id, attackType]) => ({
  attackType,
  command: weaponCommand(id, attackType),
}));

/** The commands of the tools, blades and clubs the projection lists. */
function carriedToolCommands(
  ctx: ITacticalCommandContext | undefined,
): readonly ITacticalCommand[] {
  const projected = new Set(
    [
      ctx?.targetPhysicalAttackOption,
      ...(ctx?.targetPhysicalAttackOptions ?? []),
    ].map((option) => option?.attackType),
  );
  return [...TOOL_COMMANDS, ...CLUB_COMMANDS]
    .filter(({ attackType }) => projected.has(attackType))
    .map(({ command }) => command);
}
