/**
 * ProtoMech Structure Tab Component
 *
 * Exposes all construction fields: chassis type (radio), tonnage, weight class,
 * walk MP, jump MP, myomer booster and gliding wings. Armor type, totals,
 * allocation and the armor diagram live in the Armor tab (ProtoMechArmorTab);
 * the Main Gun mount lives in the Main Gun tab (ProtoMechMainGunTab).
 */

import React from 'react';

import { ProtoMechQuirksCard } from '../quirks/SmallUnitQuirksCards';
import {
  useProtoMechChassisControls,
  useProtoMechMovementControls,
  useProtoMechTonnageControls,
} from './ProtoMechStructureTab.logic';
import {
  ProtoMechChassisSection,
  ProtoMechMovementSection,
} from './ProtoMechStructureTab.sections';

interface ProtoMechStructureTabProps {
  readOnly?: boolean;
}

export function ProtoMechStructureTab({
  readOnly = false,
}: ProtoMechStructureTabProps): React.ReactElement {
  const chassisControls = useProtoMechChassisControls(readOnly);
  const tonnageControls = useProtoMechTonnageControls(readOnly);
  const movementControls = useProtoMechMovementControls(readOnly);

  return (
    <div className="space-y-6">
      <ProtoMechChassisSection
        readOnly={readOnly}
        chassis={chassisControls}
        tonnage={tonnageControls}
      />
      <ProtoMechMovementSection
        readOnly={readOnly}
        controls={movementControls}
      />
      <ProtoMechQuirksCard readOnly={readOnly} />
    </div>
  );
}
