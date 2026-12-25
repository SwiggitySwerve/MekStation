import { GameSide, type IUnitGameState } from '@/types/gameplay';
import {
  hasSPA,
  unitAbilityIds,
} from '@/utils/gameplay/spaModifiers/canonicalize';
import { itemAt } from '@/utils/indexed';

import type {
  C3EquipmentNetworkFormationDenialReason,
  C3UnitRole,
  IC3EquipmentNetworkFormationDenial,
  IC3EquipmentNetworkFormationResult,
  IC3Network,
  IC3NetworkState,
  IC3NetworkUnit,
} from './types';

import {
  createC3NovaNetwork,
  createC3iNetwork,
  createC3MasterSlaveNetwork,
  createC3Unit,
} from './creation';
import { addC3Network, createEmptyC3State } from './state';
import {
  C3I_MAX_UNITS,
  C3_MASTER_SLAVE_MAX_UNITS,
  C3_NOVA_MAX_UNITS,
} from './types';

const C3_ROLE_ORDER: readonly C3UnitRole[] = ['master', 'slave', 'c3i', 'nova'];
const C3_FORMATION_SIDES: readonly GameSide[] = [
  GameSide.Player,
  GameSide.Opponent,
];

interface RoleEntry {
  readonly unitId: string;
  readonly unit: IUnitGameState;
  readonly roles: readonly C3UnitRole[];
}

interface SideEvaluation {
  readonly networks: readonly IC3Network[];
  readonly denials: readonly IC3EquipmentNetworkFormationDenial[];
}

const EMPTY_EVALUATION: SideEvaluation = {
  networks: [],
  denials: [],
};

export function c3RolesForUnit(unit: IUnitGameState): readonly C3UnitRole[] {
  const roles = new Set(unit.c3Equipment?.map((equipment) => equipment.role));
  if (hasBoostedCommImplantC3iAccess(unit)) {
    roles.add('c3i');
  }
  return C3_ROLE_ORDER.filter((role) => roles.has(role));
}

function hasBoostedCommImplantC3iAccess(unit: IUnitGameState): boolean {
  return hasSPA(unitAbilityIds(unit), 'boost_comm_implant');
}

export function buildC3Member(
  unitId: string,
  unit: IUnitGameState,
  role: C3UnitRole,
): IC3NetworkUnit {
  return createC3Unit({
    entityId: unitId,
    teamId: unit.side,
    role,
    position: { ...unit.position },
    operational:
      !unit.destroyed &&
      !unit.hasEjected &&
      !unit.hasRetreated &&
      !unit.isWithdrawing &&
      unit.shutdown !== true &&
      unit.isPassenger !== true,
  });
}

function createDenial(
  teamId: GameSide,
  reason: C3EquipmentNetworkFormationDenialReason,
  unitIds: readonly string[],
  roles: readonly C3UnitRole[],
  message: string,
): IC3EquipmentNetworkFormationDenial {
  return {
    teamId,
    reason,
    unitIds: [...unitIds].sort(),
    roles: C3_ROLE_ORDER.filter((role) => roles.includes(role)),
    message,
  };
}

function collectRoleEntries(
  units: Readonly<Record<string, IUnitGameState>>,
  side: GameSide,
): readonly RoleEntry[] {
  return Object.entries(units)
    .filter(([, unit]) => unit.side === side)
    .map(([unitId, unit]) => ({
      unitId,
      unit,
      roles: c3RolesForUnit(unit),
    }))
    .filter(({ roles }) => roles.length > 0)
    .sort((a, b) => a.unitId.localeCompare(b.unitId));
}

function createAmbiguousEquipmentDenials(
  side: GameSide,
  roleEntries: readonly RoleEntry[],
): readonly IC3EquipmentNetworkFormationDenial[] {
  return roleEntries
    .filter(({ roles }) => roles.length > 1)
    .map(({ unitId, roles }) =>
      createDenial(
        side,
        'ambiguous-unit-equipment',
        [unitId],
        roles,
        'Mounted C3 equipment implies multiple network roles; player-authored assignment is required.',
      ),
    );
}

function buildC3Members(
  entries: readonly RoleEntry[],
  role: C3UnitRole,
): readonly IC3NetworkUnit[] {
  return entries.map(({ unitId, unit }) => buildC3Member(unitId, unit, role));
}

/** What sets one kind of peer network apart from another. */
interface PeerFamily {
  readonly role: C3UnitRole;
  readonly maxUnits: number;
  readonly idSuffix: string;
  readonly create: typeof createC3iNetwork;
  readonly loneReason: C3EquipmentNetworkFormationDenialReason;
  readonly loneMessage: string;
  readonly oversizedReason: C3EquipmentNetworkFormationDenialReason;
  readonly oversizedMessage: string;
}

const C3I_FAMILY: PeerFamily = {
  role: 'c3i',
  maxUnits: C3I_MAX_UNITS,
  idSuffix: 'c3i-1',
  create: createC3iNetwork,
  loneReason: 'insufficient-c3i-members',
  loneMessage: 'Mounted C3i equipment has no peer to form a network.',
  oversizedReason: 'oversized-c3i-network',
  oversizedMessage:
    'Mounted C3i equipment exceeds the maximum automatic C3i network size.',
};

const NOVA_FAMILY: PeerFamily = {
  role: 'nova',
  maxUnits: C3_NOVA_MAX_UNITS,
  idSuffix: 'nova-cews-1',
  create: createC3NovaNetwork,
  loneReason: 'insufficient-nova-members',
  loneMessage: 'Mounted Nova CEWS equipment has no peer to form a network.',
  oversizedReason: 'oversized-nova-network',
  oversizedMessage:
    'Mounted Nova CEWS equipment exceeds the maximum automatic Nova network size.',
};

/** One network of a peer kind, or the denial for too few or too many units. */
function evaluatePeerFamily(
  family: PeerFamily,
  side: GameSide,
  entries: readonly RoleEntry[],
): SideEvaluation {
  const members = buildC3Members(entries, family.role);
  const deny = (
    reason: C3EquipmentNetworkFormationDenialReason,
    message: string,
  ): SideEvaluation => ({
    networks: [],
    denials: [
      createDenial(
        side,
        reason,
        members.map((member) => member.entityId),
        [family.role],
        message,
      ),
    ],
  });

  if (members.length === 1) {
    return deny(family.loneReason, family.loneMessage);
  }

  if (members.length > family.maxUnits) {
    return deny(family.oversizedReason, family.oversizedMessage);
  }

  const network = family.create(`${side}-${family.idSuffix}`, members);
  return network ? { networks: [network], denials: [] } : EMPTY_EVALUATION;
}

function evaluateStandardFamily(
  side: GameSide,
  entries: readonly RoleEntry[],
): SideEvaluation {
  const members = entries.map(({ unitId, unit, roles }) =>
    buildC3Member(unitId, unit, itemAt(roles, 0)),
  );
  const masterMembers = members.filter((member) => member.role === 'master');
  const slaveMembers = members.filter((member) => member.role === 'slave');

  if (masterMembers.length === 0 || slaveMembers.length === 0) {
    return {
      networks: [],
      denials: [
        createDenial(
          side,
          'incomplete-master-slave-network',
          members.map((member) => member.entityId),
          masterMembers.length > 0 ? ['master'] : ['slave'],
          'Mounted C3 master/slave equipment lacks the complementary role required to form a network.',
        ),
      ],
    };
  }

  if (masterMembers.length > 1) {
    return {
      networks: [],
      denials: [
        createDenial(
          side,
          'multiple-master-units',
          masterMembers.map((member) => member.entityId),
          ['master'],
          'Multiple mounted C3 masters require player-authored slave assignment.',
        ),
      ],
    };
  }

  if (members.length > C3_MASTER_SLAVE_MAX_UNITS) {
    return {
      networks: [],
      denials: [
        createDenial(
          side,
          'oversized-master-slave-network',
          members.map((member) => member.entityId),
          ['master', 'slave'],
          'Mounted C3 master/slave equipment exceeds the maximum automatic network size.',
        ),
      ],
    };
  }

  const network = createC3MasterSlaveNetwork(
    `${side}-c3-master-slave-1`,
    members,
  );
  return network ? { networks: [network], denials: [] } : EMPTY_EVALUATION;
}

/** The kinds of C3 a side can field; each kind links only to its own. */
const C3_FAMILIES: readonly {
  readonly roles: readonly C3UnitRole[];
  readonly evaluate: (
    side: GameSide,
    entries: readonly RoleEntry[],
  ) => SideEvaluation;
}[] = [
  {
    roles: ['c3i'],
    evaluate: (side, entries) => evaluatePeerFamily(C3I_FAMILY, side, entries),
  },
  {
    roles: ['nova'],
    evaluate: (side, entries) => evaluatePeerFamily(NOVA_FAMILY, side, entries),
  },
  { roles: ['master', 'slave'], evaluate: evaluateStandardFamily },
];

/**
 * Judge each kind of C3 on a side by itself. A unit whose mounts imply two
 * roles is denied, and so is left unlinked every kind it could belong to.
 */
function evaluateSideC3Formation(
  units: Readonly<Record<string, IUnitGameState>>,
  side: GameSide,
): SideEvaluation {
  const roleEntries = collectRoleEntries(units, side);
  const evaluations = C3_FAMILIES.map(({ roles, evaluate }) => {
    const entries = roleEntries.filter((entry) =>
      entry.roles.some((role) => roles.includes(role)),
    );
    return entries.length === 0 || entries.some((e) => e.roles.length > 1)
      ? EMPTY_EVALUATION
      : evaluate(side, entries);
  });

  return {
    networks: evaluations.flatMap((evaluation) => evaluation.networks),
    denials: [
      ...createAmbiguousEquipmentDenials(side, roleEntries),
      ...evaluations.flatMap((evaluation) => evaluation.denials),
    ],
  };
}

/**
 * Build only the unambiguous C3 formations that mounted equipment alone gives:
 * at most one network of each kind per side. Several masters or an oversized
 * group of one kind need the player's choice and link nobody of that kind.
 * MegaMek 48fcb2f64a1b links nothing itself in a battle: C3Util.java:67-200
 * only restores stored links and C3Util.java:505-597 connects on a player's
 * order.
 */
export function evaluateConservativeC3NetworkFormationFromUnits(
  units: Readonly<Record<string, IUnitGameState>>,
): IC3EquipmentNetworkFormationResult {
  let state = createEmptyC3State();
  const denials: IC3EquipmentNetworkFormationDenial[] = [];

  for (const side of C3_FORMATION_SIDES) {
    const evaluation = evaluateSideC3Formation(units, side);
    denials.push(...evaluation.denials);
    for (const network of evaluation.networks) {
      state = addC3Network(state, network);
    }
  }

  return {
    ...(state.networks.length > 0 ? { state } : {}),
    denials,
  };
}

export function buildConservativeC3NetworkStateFromUnits(
  units: Readonly<Record<string, IUnitGameState>>,
): IC3NetworkState | undefined {
  return evaluateConservativeC3NetworkFormationFromUnits(units).state;
}
