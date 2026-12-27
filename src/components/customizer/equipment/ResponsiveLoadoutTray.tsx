/**
 * Responsive Loadout Tray Component
 *
 * Wrapper that switches between GlobalLoadoutTray (desktop sidebar) and
 * BottomSheetTray (mobile bottom sheet) based on screen size.
 *
 * Responsive behavior:
 * - Mobile (<768px): Bottom sheet with simple expand/collapse toggle
 * - Desktop (768px+): Sidebar with expand/collapse toggle
 *
 * Uses CSS-based responsive display (md: breakpoint) for smooth transitions
 * without layout shift on resize.
 */

import React, { useId } from 'react';

import { ModalOverlay } from '@/components/ui/ModalOverlay';

import type { MobileLoadoutStats } from '../mobile';
import type { GlobalLoadoutTrayProps } from './GlobalLoadoutTray.types';

import { BottomSheetTray } from './BottomSheetTray';
import { GlobalLoadoutTray } from './GlobalLoadoutTray';

// =============================================================================
// Types
// =============================================================================

export interface ResponsiveLoadoutTrayProps extends Omit<
  GlobalLoadoutTrayProps,
  'className'
> {
  /** Hide only the desktop sidebar; the mobile drawer remains available. */
  hideDesktopSidebar?: boolean;
  drawerOpen?: boolean;
  onCloseDrawer?: () => void;
  openRequest?: number;
  /** Unit stats for mobile status bar */
  mobileStats: MobileLoadoutStats;
}

// =============================================================================
// Component
// =============================================================================

/**
 * The caller controls desktop sidebar expansion and the drawer for wide
 * workspaces; the phone bottom sheet persists its own expanded state.
 */
export function ResponsiveLoadoutTray({
  equipment,
  hideDesktopSidebar = false,
  drawerOpen = false,
  onCloseDrawer = () => undefined,
  openRequest = 0,
  equipmentCount,
  onBrowseEquipment,
  onRemoveEquipment,
  onRemoveAllEquipment,
  isExpanded,
  onToggleExpand,
  selectedEquipmentId,
  onSelectEquipment,
  onUnassignEquipment,
  onQuickAssign,
  availableLocations = [],
  getAvailableLocationsForEquipment,
  isOmni = false,
  mobileStats,
}: ResponsiveLoadoutTrayProps): React.ReactElement {
  const drawerTitleId = useId();
  const desktopTrayProps = {
    equipment,
    equipmentCount,
    onBrowseEquipment,
    onRemoveEquipment,
    onRemoveAllEquipment,
    isExpanded,
    onToggleExpand,
    selectedEquipmentId,
    onSelectEquipment,
    onUnassignEquipment,
    onQuickAssign,
    availableLocations,
    getAvailableLocationsForEquipment,
    isOmni,
  };

  return (
    <>
      {/* Desktop/Tablet: Sidebar tray (hidden on mobile) */}
      <div className={hideDesktopSidebar ? 'hidden' : 'hidden h-full md:flex'}>
        <GlobalLoadoutTray {...desktopTrayProps} />
      </div>

      {drawerOpen && hideDesktopSidebar && (
        <ModalOverlay
          isOpen
          fullScreen
          onClose={onCloseDrawer}
          ariaLabelledBy={drawerTitleId}
          className="!bg-surface-deep/80"
        >
          <h2 id={drawerTitleId} className="sr-only">
            Unit Loadout
          </h2>
          <div className="flex h-full justify-end">
            <button
              type="button"
              aria-label="Close loadout drawer"
              onClick={onCloseDrawer}
              className="min-w-11 flex-1"
            />
            <GlobalLoadoutTray
              {...desktopTrayProps}
              isExpanded
              onToggleExpand={onCloseDrawer}
              className="!w-80 max-w-[calc(100vw-3rem)]"
            />
          </div>
        </ModalOverlay>
      )}

      {/* Mobile: Bottom sheet tray (hidden on desktop) */}
      <div className="md:hidden">
        <BottomSheetTray
          openRequest={openRequest}
          equipment={equipment}
          onBrowseEquipment={onBrowseEquipment}
          onRemoveEquipment={onRemoveEquipment}
          onRemoveAllEquipment={onRemoveAllEquipment}
          selectedEquipmentId={selectedEquipmentId}
          onSelectEquipment={onSelectEquipment}
          onUnassignEquipment={onUnassignEquipment}
          onQuickAssign={onQuickAssign}
          availableLocations={availableLocations}
          getAvailableLocationsForEquipment={getAvailableLocationsForEquipment}
          isOmni={isOmni}
          stats={mobileStats}
        />
      </div>
    </>
  );
}
