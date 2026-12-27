/**
 * Two checks on the tab registry: the ProtoMech tab set, and the BattleMech
 * tab order. Change an intended order in the registry and the editor together.
 */

import { DEFAULT_CUSTOMIZER_TABS } from '../../tabs/CustomizerTabs';
import { MECH_TABS, PROTOMECH_TABS } from '../tabRegistry';

describe('tabRegistry — canonical per-type tab sets', () => {
  it('PROTOMECH_TABS has no Glider tab and no size-dependent tab', () => {
    // MegaMekLab 62bf193 PMMainUI has no Glider tab; glider is the motive in
    // PMChassisView, which is the Structure tab's chassis choice here.
    expect(PROTOMECH_TABS.map((t) => t.id)).not.toContain('glider');
    expect(PROTOMECH_TABS.filter((t) => t.visibleWhen)).toEqual([]);
  });
});

it('lists the BattleMech tabs in the order the editor shows them', () => {
  expect(MECH_TABS.map((tab) => tab.label)).toEqual(
    DEFAULT_CUSTOMIZER_TABS.map((tab) => tab.label),
  );
});
