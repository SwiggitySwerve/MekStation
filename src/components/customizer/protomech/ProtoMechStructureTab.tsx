/**
 * ProtoMech Structure Tab Component
 *
 * Exposes all construction fields: chassis type (radio), tonnage, weight class,
 * walk MP, jump MP, myomer booster and gliding wings. Armor type, totals,
 * allocation and the armor diagram live in the Armor tab (ProtoMechArmorTab);
 * the Main Gun mount lives in the Main Gun tab (ProtoMechMainGunTab).
 */

import React from 'react';

import { UnitIdentityCard } from '../shared/EditorParts';
import {
  useProtoMechChassisControls,
  useProtoMechIdentityControls,
  useProtoMechMovementControls,
  useProtoMechTonnageControls,
} from './ProtoMechStructureTab.logic';
import {
  ProtoMechChassisTypeSection,
  ProtoMechMovementSection,
  ProtoMechTonnageSection,
} from './ProtoMechStructureTab.sections';

interface ProtoMechStructureTabProps {
  readOnly?: boolean;
}

export function ProtoMechStructureTab({
  readOnly = false,
}: ProtoMechStructureTabProps): React.ReactElement {
  const identityControls = useProtoMechIdentityControls(readOnly);
  const chassisControls = useProtoMechChassisControls(readOnly);
  const tonnageControls = useProtoMechTonnageControls(readOnly);
  const movementControls = useProtoMechMovementControls(readOnly);

  return (
    <div className="space-y-6">
      <UnitIdentityCard
        chassis={identityControls.chassis}
        model={identityControls.model}
        readOnly={readOnly}
        onChassisChange={identityControls.handleChassisNameChange}
        onModelChange={identityControls.handleModelChange}
      />
      <ProtoMechChassisTypeSection
        readOnly={readOnly}
        controls={chassisControls}
      />
      <ProtoMechTonnageSection readOnly={readOnly} controls={tonnageControls} />
      <ProtoMechMovementSection
        readOnly={readOnly}
        controls={movementControls}
      />
    </div>
  );
}
