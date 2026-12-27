import { screen } from '@testing-library/react';

import type { IEquipmentItem } from '@/types/equipment';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';

/**
 * Clears storage and the suite's fake catalog, then points the mounted lookup at
 * that catalog. The shared catalog gate (catalogMountedEquipment.ts) reads the
 * registry flag the hook mirrors, so `isReady` stands in for both.
 */
export function resetFakeCatalog(
  catalog: Map<string, IEquipmentItem>,
  isReady: () => boolean = () => true,
): void {
  localStorage.clear();
  catalog.clear();
  jest.restoreAllMocks();
  jest.spyOn(getEquipmentRegistry(), 'isReady').mockImplementation(isReady);
  jest
    .spyOn(getEquipmentLookupService(), 'getMountedById')
    .mockImplementation((id) => catalog.get(id));
}

/** Text of the StatusItem with the given label: [value, subValue?]. */
export function statusItem(label: string): string[] {
  const root = screen.getByText(label).parentElement as HTMLElement;
  return Array.from(root.children)
    .slice(1)
    .filter((c) => c.getAttribute('aria-hidden') !== 'true')
    .map((c) => c.textContent ?? '');
}

/** Free tons: the design weight under the Weight cell minus the weight used. */
export function shownFree(): number {
  const [used, design] = statusItem('Weight');
  return Number(design.replace(/^\/ | t$/g, '')) - Number(used);
}
