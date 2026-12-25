/** Each row of the player log shows the icon of what was corrected. */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';

import { GmInterventionPlayerLog } from '../TacticalActionDock.gmIntervention';

it.each([
  ['damage-critical', 'GM correction of damage for Atlas.', 'damage', 'impact'],
  ['heat-ammo', 'GM correction of heat for Atlas.', 'heat', 'flame'],
  ['heat-ammo', 'GM correction of ammunition for Atlas.', 'ammo', 'ammo'],
  ['reposition-facing', 'GM correction for Atlas.', 'position', 'movement'],
  ['reposition-facing', 'GM correction for Atlas.', 'facing', 'turn'],
  [
    'turn-order',
    'GM advanced the battle to the next phase.',
    '',
    'step-forward',
  ],
  ['turn-order', 'GM rolled initiative.', '', 'roll'],
  ['turn-order', 'GM correction of initiative.', '', 'first'],
  ['lifecycle', 'GM marked Destroyed Hope as rescued.', '', 'rescued'],
  ['objective-state', 'GM correction of an objective marker.', '', 'objective'],
  ['attack-resolution', 'Attack result corrected by the GM.', '', 'roll'],
])('%s: "%s" (%s)', (family, summary, field, icon) => {
  render(
    <GmInterventionPlayerLog
      records={[
        {
          id: 'record-1',
          domain: 'combat',
          kind: 'fix',
          status: 'approved',
          actorId: 'gm-1',
          targetRefs: [],
          publicEffect: {
            summary,
            family,
            changedStateRefs: [`unit:atlas-1:${field}`],
          },
          createdAt: '2026-06-20T07:00:00.000Z',
        },
      ]}
    />,
  );
  const row = screen.getByTitle(summary);
  expect(row.querySelector('[data-icon-name]')).toHaveAttribute(
    'data-icon-name',
    icon,
  );
  // A name that holds a standard word stays as written.
  expect(row).toHaveTextContent(summary);
});
