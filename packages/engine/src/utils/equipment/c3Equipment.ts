/** Which C3 system an equipment name is, and the networks one unit may mount. */
import type { IC3EquipmentMountState } from '@/utils/gameplay/c3Network';

import { normalizeEquipmentSignalKey } from './equipmentNameKeys';

interface IC3EquipmentClassification {
  readonly role: IC3EquipmentMountState['role'];
  readonly boosted?: boolean;
}

const C3_EQUIPMENT_BY_ID: Readonly<Record<string, IC3EquipmentClassification>> =
  {
    c3master: { role: 'master' },
    c3mastercomputer: { role: 'master' },
    c3computermaster: { role: 'master' },
    isc3computer: { role: 'master' },
    isc3mastercomputer: { role: 'master' },
    isc3masterunit: { role: 'master' },
    c3boostedmaster: { role: 'master', boosted: true },
    c3boostedsystemmaster: { role: 'master', boosted: true },
    c3boostedsystemc3bsmaster: { role: 'master', boosted: true },
    c3bsmaster: { role: 'master', boosted: true },
    isc3masterboostedsystemunit: { role: 'master', boosted: true },
    isc3mastercomputerboosted: { role: 'master', boosted: true },
    c3slave: { role: 'slave' },
    c3slaveunit: { role: 'slave' },
    c3computerslave: { role: 'slave' },
    isc3slave: { role: 'slave' },
    isc3slaveunit: { role: 'slave' },
    c3boostedslave: { role: 'slave', boosted: true },
    c3boostedsystemslave: { role: 'slave', boosted: true },
    c3boostedsystemc3bsslave: { role: 'slave', boosted: true },
    c3bsslave: { role: 'slave', boosted: true },
    isc3boostedsystemslaveunit: { role: 'slave', boosted: true },
    c3i: { role: 'c3i' },
    c3iunit: { role: 'c3i' },
    c3icomputer: { role: 'c3i' },
    isc3iunit: { role: 'c3i' },
    isc3icomputer: { role: 'c3i' },
    isimprovedc3cpu: { role: 'c3i' },
    improvedc3: { role: 'c3i' },
    improvedc3computer: { role: 'c3i' },
    improvedc3computerc3i: { role: 'c3i' },
    clncews: { role: 'nova' },
    clnovacews: { role: 'nova' },
    novacews: { role: 'nova' },
    novacombinedelectronicwarfaresystemcews: { role: 'nova' },
  };

function isBattleArmorC3Equipment(id: string): boolean {
  const normalized = normalizeEquipmentSignalKey(id);
  return (
    normalized === 'bc3' ||
    normalized === 'bc3i' ||
    normalized === 'isbc3i' ||
    normalized.includes('battlearmorc3') ||
    normalized.includes('battlearmorimprovedc3')
  );
}

/** The battle's C3 role of a mount; battle armor C3 plays none there. */
export function classifyC3Equipment(
  id: string,
): IC3EquipmentClassification | null {
  if (isBattleArmorC3Equipment(id)) return null;

  const normalized = normalizeEquipmentSignalKey(id);
  const mapped = C3_EQUIPMENT_BY_ID[normalized];
  if (mapped) return mapped;

  if (normalized.includes('c3i') || normalized.includes('improvedc3')) {
    return { role: 'c3i' };
  }
  if (normalized.includes('nova') || normalized.includes('ncews')) {
    return { role: 'nova' };
  }
  if (normalized.includes('boosted') && normalized.includes('master')) {
    return { role: 'master', boosted: true };
  }
  if (normalized.includes('boosted') && normalized.includes('slave')) {
    return { role: 'slave', boosted: true };
  }
  if (
    normalized.includes('c3master') ||
    (normalized.includes('c3computer') && normalized.includes('master'))
  ) {
    return { role: 'master' };
  }
  if (
    normalized.includes('c3slave') ||
    (normalized.includes('c3computer') && normalized.includes('slave'))
  ) {
    return { role: 'slave' };
  }

  return null;
}

const C3_SLAVE = 'C3 slave';
const C3_MASTER = 'C3 master';
const C3I = 'C3i';
const NETWORK_PARTS = {
  master: C3_MASTER,
  slave: C3_SLAVE,
  c3i: C3I,
  nova: 'Nova CEWS',
} as const satisfies Record<IC3EquipmentMountState['role'], string>;

/** What a name counts as in `c3NetworkErrors`; undefined for other gear. */
function c3NetworkPart(name: string): string | undefined {
  const key = normalizeEquipmentSignalKey(name);
  // MiscType.java:4619,4649,4684: the emergency master and Battle Armor C3 carry
  // the slave flag, Battle Armor Improved C3 the C3i flag.
  if (/^(is)?(c3emergencymaster|emergencyc3master)/.test(key)) return C3_SLAVE;
  if (isBattleArmorC3Equipment(name)) {
    return key.includes('c3i') || key.includes('improved') ? C3I : C3_SLAVE;
  }
  const role = classifyC3Equipment(name)?.role;
  return role && NETWORK_PARTS[role];
}

/**
 * The refusal when a unit mounts more than one C3 network (MegaMek 48fcb2f64
 * TestEntity.java:1703-1709,1773-1779,1828-1831). All slaves count as one and
 * cover the masters; each C3i and each Nova CEWS counts, so two of them are
 * refused as well. Masters alone never are. Naval C3 is no part of the rule.
 * ProtoMechs, infantry, small craft and larger craft have none:
 * TestProtoMek.java:296, TestInfantry, TestSmallCraft.java:664 and
 * TestAdvancedAerospace.java:695 do not run the shared check.
 */
export function c3NetworkErrors(equipmentNames: readonly string[]): string[] {
  const parts = equipmentNames.flatMap((name) => c3NetworkPart(name) ?? []);
  const others = parts.filter(
    (part) => part !== C3_SLAVE && part !== C3_MASTER,
  );
  if (others.length === 0) return [];
  const c3 = parts.includes(C3_SLAVE)
    ? [C3_SLAVE]
    : parts.filter((part) => part === C3_MASTER);
  const networks = [...c3, ...others];
  return networks.length > 1
    ? [`Only one C3 network can be mounted, not ${networks.join(' and ')}.`]
    : [];
}
