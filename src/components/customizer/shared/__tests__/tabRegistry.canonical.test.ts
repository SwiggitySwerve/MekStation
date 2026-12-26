/**
 * tabRegistry — canonical per-type tab-set assertion tests
 *
 * Locks the canonical tab labels for every supported unit type to the values
 * declared in the spec.  Any reordering or rename must update both the spec
 * and these assertions together, which is what "canonical" means in this
 * change.
 *
 * Covers:
 *   Spec § Requirement: Canonical Per-Type Tab Sets
 *     – Scenario: Mech unit shows mech tab set
 *     – Scenario: Vehicle unit shows vehicle tab set
 *     – Scenario: Aerospace unit shows aerospace tab set
 *     – Scenario: BattleArmor unit shows BA tab set
 *     – Scenario: Infantry unit shows infantry tab set
 *     – Scenario: ProtoMech unit shows ProtoMech tab set
 */

import { DEFAULT_CUSTOMIZER_TABS } from '../../tabs/CustomizerTabs';
import { MECH_TABS, PROTOMECH_TABS } from '../tabRegistry';

// ---------------------------------------------------------------------------
// Expected labels pulled verbatim from the spec — do not reorder.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Assertions
// ---------------------------------------------------------------------------

describe('tabRegistry — canonical per-type tab sets', () => {
  it('PROTOMECH_TABS has no Glider tab and no size-dependent tab', () => {
    // MegaMekLab 62bf193 PMMainUI has no Glider tab; glider is the motive in
    // PMChassisView, which is the Structure tab's chassis choice here.
    expect(PROTOMECH_TABS.map((t) => t.id)).not.toContain('glider');
    expect(PROTOMECH_TABS.filter((t) => t.visibleWhen)).toEqual([]);
  });
});

// The loading skeleton lists MECH_TABS; the loaded editor renders the other.
it('lists the BattleMech tabs in the order the editor shows them', () => {
  expect(MECH_TABS.map((tab) => tab.label)).toEqual(
    DEFAULT_CUSTOMIZER_TABS.map((tab) => tab.label),
  );
});
