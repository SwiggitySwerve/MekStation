/**
 * ProtoMechArmorTab
 *
 * Armor type, running total against the pinned cap, per-location allocation
 * and the compact armor diagram. MegaMekLab 62bf193 keeps these in its
 * Structure/Armor tab (BAProtoArmorView, ArmorAllocationView); MekStation
 * shows them as their own tab, like the vehicle and aerospace editors.
 *
 * Limits and diagnostics come from `construction/protomech/armor.ts`
 * (TestProtoMek.maxArmorFactor, MegaMek 48fcb2f64); this tab never repairs
 * or clamps a source value.
 */

import React from 'react';

import { ProtoMechArmorDiagram } from './ProtoMechArmorDiagram';
import {
  ProtoMechArmorAllocationSection,
  ProtoMechArmorPanelSection,
} from './ProtoMechArmorTab.sections';
import { useProtoMechArmorControls } from './ProtoMechStructureTab.logic';

export interface ProtoMechArmorTabProps {
  readOnly?: boolean;
  className?: string;
}

export function ProtoMechArmorTab({
  readOnly = false,
  className = '',
}: ProtoMechArmorTabProps): React.ReactElement {
  const armorControls = useProtoMechArmorControls(readOnly);

  return (
    <div
      className={`grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto] ${className}`}
      data-testid="protomech-armor-tab"
    >
      <div className="min-w-0 space-y-6">
        <ProtoMechArmorPanelSection
          readOnly={readOnly}
          controls={armorControls}
        />
        <ProtoMechArmorAllocationSection
          readOnly={readOnly}
          controls={armorControls}
        />
      </div>
      <div className="flex items-start justify-center">
        <ProtoMechArmorDiagram />
      </div>
    </div>
  );
}
