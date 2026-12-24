import React from 'react';

import type { IUnitToken } from '@/types/gameplay';

import { CritHitOverlay } from '@/components/gameplay/CritHitOverlay';
import { DamageFloater } from '@/components/gameplay/DamageFloater';
import { useTabletopProjection } from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { PilotWoundFlash } from '@/components/gameplay/PilotWoundFlash';
import { HEX_SIZE } from '@/constants/hexMap';
import { TokenUnitType } from '@/types/gameplay';

import type { IUnitEventState } from './tokenTypes';

import { AerospaceToken } from './AerospaceToken';
import { BattleArmorToken } from './BattleArmorToken';
import { InfantryToken } from './InfantryToken';
import { MechToken } from './MechToken';
import { ProtoMechToken } from './ProtoMechToken';
import { VehicleToken } from './VehicleToken';

/** Half-width of a token body; sizes the pilot-wound ring. */
const FEEDBACK_BODY_RADIUS = HEX_SIZE * 0.5;
/** Token ring radius; sizes the critical-hit burst. */
const FEEDBACK_RING_RADIUS = HEX_SIZE * 0.7;

/**
 * Pilot-wound flash, critical-hit burst and damage numbers, painted over the
 * token of every unit type. All are pointer-events:none.
 */
function TokenDamageFeedback({
  eventState,
}: {
  readonly eventState: IUnitEventState;
}): React.ReactElement {
  // On the tabletop the map's label layer puts a name tag above the unit.
  const tabletop = useTabletopProjection();
  return (
    <>
      <PilotWoundFlash
        hitCount={eventState.pilotHitCount}
        unconscious={eventState.unconscious}
        killed={eventState.killed}
        tokenRadius={FEEDBACK_BODY_RADIUS}
      />
      <CritHitOverlay
        critCount={eventState.critCount}
        radius={FEEDBACK_RING_RADIUS}
      />
      <DamageFloater
        entries={eventState.damageEntries}
        nameTagAbove={tabletop !== null}
      />
    </>
  );
}

/** The per-type token with the shared damage feedback over it. */
export function renderUnitTokenForType(
  renderToken: IUnitToken,
  eventState: IUnitEventState,
): React.ReactElement {
  return (
    <>
      {renderTokenBody(renderToken, eventState)}
      <TokenDamageFeedback eventState={eventState} />
    </>
  );
}

function renderTokenBody(
  renderToken: IUnitToken,
  eventState: IUnitEventState,
): React.ReactElement {
  switch (renderToken.unitType) {
    case TokenUnitType.Vehicle:
      return <VehicleToken token={renderToken} eventState={eventState} />;

    case TokenUnitType.Aerospace:
      return <AerospaceToken token={renderToken} eventState={eventState} />;

    case TokenUnitType.BattleArmor:
      return <BattleArmorToken token={renderToken} eventState={eventState} />;

    case TokenUnitType.Infantry:
      return <InfantryToken token={renderToken} eventState={eventState} />;

    case TokenUnitType.ProtoMech:
      return <ProtoMechToken token={renderToken} eventState={eventState} />;

    case TokenUnitType.Mech:
      return <MechToken token={renderToken} eventState={eventState} />;
  }
}
