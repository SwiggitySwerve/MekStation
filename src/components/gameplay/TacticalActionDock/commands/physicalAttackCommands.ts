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
  type PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks/types';

import {
  isPhysicalOptionAvailable,
  requireActiveAndTarget,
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
    .map((attackType) =>
      declaredAttackCommand(attackType, physicalAttackTypeLabel(attackType)),
    );
}

/**
 * An attack that names no limb: open when the projection allows it, and
 * committed as its attack type alone.
 */
function declaredAttackCommand(
  attackType: PhysicalAttackType,
  label: string,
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
    commit: () => ({ actionId: 'physical-attack', payload: { attackType } }),
  };
}

/** A ProtoMech's attack on a unit in its own hex. */
const PhysicalFrenzyCommand = declaredAttackCommand('frenzy', 'Frenzy');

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

const PhysicalPunchCommand = declaredAttackCommand('punch', 'Punch');
const PhysicalKickCommand = declaredAttackCommand('kick', 'Kick');
const PhysicalPushCommand = declaredAttackCommand('push', 'Push');
const PhysicalTripCommand = declaredAttackCommand('trip', 'Trip');
const PhysicalThrashCommand = declaredAttackCommand('thrash', 'Thrash');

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

const PhysicalGrappleCommand = declaredAttackCommand('grapple', 'Grapple');
const PhysicalBreakGrappleCommand = declaredAttackCommand(
  'break-grapple',
  'Break Grapple',
);
const PhysicalChargeCommand = declaredAttackCommand('charge', 'Charge');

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

/** Picking a club up and swinging it; 'physical.club' is the hatchet's. */
const CLUB_COMMANDS = (
  [
    ['physical.find-club', 'find-club'],
    ['physical.improvised-club', 'club'],
  ] as const
).map(([id, attackType]) => ({
  attackType,
  command: weaponCommand(id, attackType, physicalAttackTypeLabel(attackType)),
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
