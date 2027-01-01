import React from 'react';

import { getFacingName } from '@/utils/gameplay/unitPosition';

import type { IFoggedContact } from './fogVisibility';

import { useNamedBoard } from './HexMapDisplay/BoardDirections';
import { shownFacing } from './HexMapDisplay/projection';

export const FOGGED_CONTACT_LABEL = 'Last Known: Not in Line of Sight';

interface IContactWords {
  readonly status: string;
  readonly place: string;
  readonly unknown: string;
}

/** What the card says, by how much the viewer knows. */
function contactWords({ inSight }: IFoggedContact): IContactWords {
  if (!inSight)
    return {
      status: FOGGED_CONTACT_LABEL,
      place: 'Last Known ',
      unknown:
        'Armor, heat, ammo and position stay hidden until the contact is back in sight.',
    };
  return inSight.identified
    ? {
        status: 'In Sight: Rough Condition',
        place: '',
        unknown: 'Exact armor, heat, ammo and pilot are not known.',
      }
    : {
        status: 'In Sight: Not Identified',
        place: '',
        unknown: 'Design, armor, heat and ammo are not known.',
      };
}

function ContactRow({
  label,
  testId,
  children,
}: {
  readonly label: string;
  readonly testId: string;
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="flex items-center justify-between text-xs">
      <span className="text-text-theme-muted">{label}</span>
      <span className="text-amber-300" data-testid={testId}>
        {children}
      </span>
    </div>
  );
}

interface FoggedContactPanelProps {
  /** Public roster name; null when the intel policy withholds identity. */
  readonly name: string | null;
  /** Public roster designation; null when withheld. */
  readonly designation: string | null;
  readonly contact: IFoggedContact;
}

/**
 * The side-panel view of an enemy the viewer does not know fully: one fog
 * hides, or one in sight that is not known exactly yet. It shows only what
 * the viewer knows, never live state behind it. Enemy red for identity and last-known amber
 * for the status, as on the map's fog marker.
 */
export function FoggedContactPanel({
  name,
  designation,
  contact,
}: FoggedContactPanelProps): React.ReactElement {
  const { lastKnown, seenOnTurn, told, inSight } = contact;
  const words = contactWords(contact);
  const board = useNamedBoard();
  return (
    <div className="flex flex-col gap-2 p-3" data-testid="fogged-contact-panel">
      <div className="border-b border-red-900 pb-2">
        <div
          className="text-sm font-semibold text-red-300"
          data-testid="fogged-contact-name"
        >
          {name ?? 'Unknown Contact'}
        </div>
        {designation && (
          <div className="text-text-theme-muted text-xs">{designation}</div>
        )}
      </div>
      <span
        className="text-tactical-warning self-start py-1 text-xs font-semibold"
        data-testid="fogged-contact-status"
      >
        {words.status}
      </span>
      {lastKnown ? (
        <>
          <ContactRow label={`${words.place}Hex`} testId="fogged-contact-hex">
            {lastKnown.position.q},{lastKnown.position.r}
          </ContactRow>
          <ContactRow
            label={`${words.place}Facing`}
            testId="fogged-contact-facing"
          >
            {getFacingName(shownFacing(lastKnown.facing, board))}
          </ContactRow>
        </>
      ) : (
        <div className="text-xs text-amber-300">No last known position.</div>
      )}
      {seenOnTurn !== undefined && (
        <ContactRow
          label={told ? 'Shown by the Game Master' : 'Last Seen'}
          testId="fogged-contact-turn"
        >
          Round {seenOnTurn}
        </ContactRow>
      )}
      {inSight?.flight && (
        <ContactRow label="Altitude" testId="fogged-contact-altitude">
          {inSight.flight.altitude || 'On the Ground'}
        </ContactRow>
      )}
      {!!inSight?.flight?.altitude && (
        <ContactRow label="Velocity" testId="fogged-contact-velocity">
          {inSight.flight.velocity}
        </ContactRow>
      )}
      {typeof inSight?.armorPercent === 'number' && (
        <ContactRow label="Armor" testId="fogged-contact-armor">
          About {inSight.armorPercent}%
        </ContactRow>
      )}
      <p className="text-text-theme-secondary text-xs">{words.unknown}</p>
    </div>
  );
}
