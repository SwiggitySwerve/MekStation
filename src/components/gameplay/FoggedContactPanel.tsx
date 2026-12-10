import React from 'react';

import { getFacingName } from '@/utils/gameplay/unitPosition';

import type { IFoggedContact } from './fogVisibility';

export const FOGGED_CONTACT_LABEL = 'Last Known: Not in Line of Sight';

interface FoggedContactPanelProps {
  /** Public roster name; null when the intel policy withholds identity. */
  readonly name: string | null;
  /** Public roster designation; null when withheld. */
  readonly designation: string | null;
  readonly contact: IFoggedContact;
}

/**
 * The side-panel view of an enemy fog hides from the viewer. It shows only
 * public identity and the ghost the map draws (last observed hex and
 * facing), never live state. Enemy red for identity and last-known amber
 * for the status, as on the map's fog marker.
 */
export function FoggedContactPanel({
  name,
  designation,
  contact,
}: FoggedContactPanelProps): React.ReactElement {
  const { lastKnown } = contact;
  return (
    <div className="flex flex-col gap-2 p-3" data-testid="fogged-contact-panel">
      <div className="border-b border-red-200 pb-2">
        <div
          className="text-sm font-semibold text-red-900"
          data-testid="fogged-contact-name"
        >
          {name ?? 'Unknown Contact'}
        </div>
        {designation !== null && (
          <div className="text-text-theme-muted text-xs">{designation}</div>
        )}
      </div>
      <span
        className="self-start rounded border border-amber-500 bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-800"
        data-testid="fogged-contact-status"
      >
        {FOGGED_CONTACT_LABEL}
      </span>
      {lastKnown ? (
        <>
          <div className="flex items-center justify-between text-xs">
            <span className="text-text-theme-muted">Last Known Hex</span>
            <span className="text-amber-700" data-testid="fogged-contact-hex">
              {lastKnown.position.q},{lastKnown.position.r}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-text-theme-muted">Last Known Facing</span>
            <span
              className="text-amber-700"
              data-testid="fogged-contact-facing"
            >
              {getFacingName(lastKnown.facing)}
            </span>
          </div>
        </>
      ) : (
        <div className="text-xs text-amber-700">No last known position.</div>
      )}
      <p className="text-text-theme-secondary text-xs">
        Armor, heat, ammo and position stay hidden until the contact is back in
        sight.
      </p>
    </div>
  );
}
