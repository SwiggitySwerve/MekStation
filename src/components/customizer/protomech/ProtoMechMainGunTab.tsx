/**
 * ProtoMechMainGunTab
 *
 * The Main Gun mount, what is mounted in it, its slot use against the pinned
 * limit, and the placement findings. MegaMekLab 62bf193 keeps the mount as a
 * checkbox in PMChassisView and assigns weapons from its Equipment and Assign
 * Criticals tabs; MekStation shows it as its own tab, like the vehicle turret.
 *
 * Limits come from `construction/protomech/mainGun.ts` (TestProtoMek.java,
 * MegaMek 48fcb2f64); this tab never repairs or discards a source value.
 */

import React from 'react';

import { Checkbox } from '@/components/ui/Checkbox';

import { EditorCard, ErrorList } from '../shared/EditorParts';
import { MountedEquipmentRow } from '../shared/MountedEquipment';
import { customizerStyles as cs } from '../styles';
import { useProtoMechMainGunTabControls } from './ProtoMechMainGunTab.logic';

export interface ProtoMechMainGunTabProps {
  readOnly?: boolean;
  className?: string;
}

export function ProtoMechMainGunTab({
  readOnly = false,
  className = '',
}: ProtoMechMainGunTabProps): React.ReactElement {
  const controls = useProtoMechMainGunTabControls(readOnly);

  return (
    <div
      className={`space-y-6 ${className}`}
      data-testid="protomech-main-gun-tab"
    >
      <EditorCard title="Main Gun">
        <Checkbox
          className="mb-4"
          label="Main Gun Mount"
          aria-label="Main Gun mount"
          checked={controls.hasMainGun}
          onChange={controls.handleMainGunChange}
          disabled={readOnly}
        />

        <div className="mb-3 text-sm">
          <span className={cs.text.secondary}>Slots in use: </span>
          <span
            data-testid="protomech-main-gun-slots"
            className="text-accent font-semibold"
          >
            {controls.slotsUsed} / {controls.slotLimit}
          </span>
        </div>

        {controls.mounts.length === 0 ? (
          <p
            data-testid="protomech-main-gun-empty"
            className={cs.text.secondary}
          >
            Nothing is mounted in the Main Gun. Weapons are assigned from the
            Equipment tab.
          </p>
        ) : (
          <ul data-testid="protomech-main-gun-contents" className="space-y-1">
            {controls.mounts.map((mount) => (
              <MountedEquipmentRow
                key={mount.id}
                name={mount.name}
                removeLabel={`Remove ${mount.name} from Main Gun`}
                onRemove={() => controls.handleRemoveMount(mount.id)}
                readOnly={readOnly}
              />
            ))}
          </ul>
        )}

        <ErrorList
          errors={controls.errors}
          data-testid="protomech-main-gun-errors"
        />
      </EditorCard>
    </div>
  );
}
