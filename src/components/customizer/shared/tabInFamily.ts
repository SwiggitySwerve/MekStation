import type { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  type CustomizerRouteTabId,
  openingTab,
} from '@/hooks/useCustomizerRouter';

import type { TabSpec } from './TabSpec';

/**
 * The tab the address names if this family has it, else the family's opening
 * tab: an address can carry a tab of another family's editor.
 */
export function tabInFamily(
  tabs: readonly TabSpec<unknown>[],
  unitType: UnitType,
  tabId: CustomizerRouteTabId,
): CustomizerRouteTabId {
  return tabs.some((tab) => tab.id === tabId) ? tabId : openingTab(unitType);
}
