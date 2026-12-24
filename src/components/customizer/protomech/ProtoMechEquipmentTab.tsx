/**
 * ProtoMechEquipmentTab
 *
 * The equipment database filtered to what a ProtoMech can mount, and the loadout
 * with a location per mount. MegaMekLab 62bf193 PMEquipmentTab shows the same two
 * lists (database filtered by ProtoMekUtil.isProtoMekEquipment; loadout without
 * jump jets, MASC, partial wing, magnetic clamp and UMU) and places mounts in its
 * Assign Criticals tab; here the location is chosen in the loadout list.
 *
 * Limits come from `construction/protomech/mainGun.ts` (TestProtoMek.java,
 * MegaMek 48fcb2f64); this tab never repairs or discards a source value.
 */

import React from 'react';

import {
  useProtoMechStore,
  useProtoMechStoreApi,
} from '@/stores/useProtoMechStore';
import { isProtoMechCatalogEquipment } from '@/utils/construction/protomech/equipmentLegality';

import { EquipmentBrowser } from '../equipment/EquipmentBrowser';
import { ErrorList, ReadOnlyNotice } from '../shared/EditorParts';
import {
  MountedEquipmentCard,
  MountedEquipmentRow,
} from '../shared/MountedEquipment';
import { useProtoMechEquipmentTabControls } from './ProtoMechEquipmentTab.logic';

export interface ProtoMechEquipmentTabProps {
  readOnly?: boolean;
  className?: string;
}

export function ProtoMechEquipmentTab({
  readOnly = false,
  className = '',
}: ProtoMechEquipmentTabProps): React.ReactElement {
  const viewOwner = useProtoMechStoreApi();
  const unitType = useProtoMechStore((state) => state.unitType);
  const unitId = useProtoMechStore((s) => s.id);
  const controls = useProtoMechEquipmentTabControls(readOnly);

  return (
    <div
      className={`flex h-full flex-col gap-4 ${className}`}
      data-testid="protomech-equipment-tab"
    >
      {/* A ProtoMech's own mounts can fill the panel; the catalog keeps a usable
          height and the tab scrolls instead of squeezing it to nothing. */}
      <div
        className="min-h-[26rem] flex-1"
        data-testid="protomech-equipment-browser"
      >
        <EquipmentBrowser
          viewOwner={viewOwner}
          unitType={unitType}
          key={unitId}
          readOnly={readOnly}
          addHint="Added to the Torso. Choose a location in the loadout."
          onAddEquipment={controls.handleAdd}
          catalogFilter={isProtoMechCatalogEquipment}
          className="h-full"
        />
      </div>

      <MountedEquipmentCard
        count={controls.mounts.length}
        className="shrink-0"
        data-testid="protomech-equipment-mounted"
        footer={
          <ErrorList
            errors={controls.errors}
            data-testid="protomech-equipment-errors"
          />
        }
      >
        {controls.mounts.map((mount) => (
          <MountedEquipmentRow
            key={mount.id}
            name={mount.name}
            catalog={{ unitType, equipmentId: mount.equipmentId }}
            location={mount.location}
            locations={controls.locationOptionsFor(mount)}
            onLocationChange={(location) =>
              controls.handleMove(mount.id, location)
            }
            onRemove={() => controls.handleRemove(mount.id)}
            readOnly={readOnly}
          />
        ))}
      </MountedEquipmentCard>

      {readOnly && <ReadOnlyNotice unit="ProtoMech" />}
    </div>
  );
}
