import React from 'react';

import type { IUnitToken } from '@/types/gameplay';

import { CritHitOverlay } from '@/components/gameplay/CritHitOverlay';
import { DamageFloater } from '@/components/gameplay/DamageFloater';
import { useTabletopProjection } from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { PilotWoundFlash } from '@/components/gameplay/PilotWoundFlash';
import { HEX_SIZE } from '@/constants/hexMap';
import { TokenUnitType } from '@/types/gameplay';

import { PublishTagFeedback } from '../tabletop/TagFeedback';
import { AerospaceToken } from './AerospaceToken';
import { BattleArmorToken } from './BattleArmorToken';
import { InfantryToken } from './InfantryToken';
import { MechToken } from './MechToken';
import { ProtoMechToken } from './ProtoMechToken';
import { EMPTY_EVENT_STATE, type IUnitEventState } from './tokenTypes';
import { VehicleToken } from './VehicleToken';

/** Half-width of a token body; sizes the pilot-wound ring. */
const FEEDBACK_BODY_RADIUS = HEX_SIZE * 0.5;
/** Token ring radius; sizes the critical-hit burst. */
const FEEDBACK_RING_RADIUS = HEX_SIZE * 0.7;

/**
 * Pilot-wound flash, critical-hit burst and damage numbers, painted over the
 * token of every unit type. All are pointer-events:none.
 */
export function TokenDamageFeedback({
  mounted = false,
  unitId,
  wreck,
  shutdown,
  eventState,
  past,
}: {
  readonly mounted?: boolean;
  readonly unitId: string;
  readonly wreck: boolean;
  readonly shutdown: boolean;
  readonly eventState: IUnitEventState;
  readonly past: IUnitEventState;
}): React.ReactElement | null {
  // On the tabletop the map's label layer puts a name tag above the unit.
  const tabletop = useTabletopProjection();
  const unconscious = !wreck && !eventState.killed && eventState.unconscious;
  const tagged = React.useContext(PublishTagFeedback) !== null;
  const readings = (
    <DamageFloater
      unitId={unitId}
      killed={eventState.killed}
      shutdown={!wreck && shutdown}
      unconscious={unconscious}
      entries={eventState.damageEntries}
      nameTagAbove={tabletop !== null}
    />
  );
  // The badge on the carrier owns the figure. Only publish the passenger's
  // readings here, so its damage uses the same playhead and dwell time.
  if (mounted) return tagged ? readings : null;
  return (
    <>
      <PilotWoundFlash
        // Nobody alive sits in a wreck, but a killed pilot can be why it is one.
        hitCount={wreck ? 0 : eventState.pilotHitCount}
        pastCount={past.pilotHitCount}
        unconscious={!tagged && unconscious}
        killed={!tagged && eventState.killed}
        tokenRadius={FEEDBACK_BODY_RADIUS}
      />
      <CritHitOverlay
        wreck={wreck}
        critCount={eventState.critCount}
        pastCount={past.critCount}
        radius={FEEDBACK_RING_RADIUS}
      />
      {readings}
    </>
  );
}

/**
 * The per-type token with the shared damage feedback over it. `past` is the
 * state from the events already drawn when the token mounted.
 */
export function renderUnitTokenForType(
  renderToken: IUnitToken,
  eventState: IUnitEventState,
  past: IUnitEventState = EMPTY_EVENT_STATE,
  shutdown = false,
): React.ReactElement {
  return (
    <>
      {renderTokenBody(renderToken, eventState)}
      <TokenDamageFeedback
        unitId={renderToken.unitId}
        shutdown={shutdown}
        wreck={renderToken.isDestroyed || eventState.destroyed}
        eventState={eventState}
        past={past}
      />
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
