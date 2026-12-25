/** Each row of the player log shows the icon of what was corrected. */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';

import { GmInterventionPlayerLog } from '../TacticalActionDock.gmIntervention';

it.each([
  ['Heat 9', ['lock', 'flame']],
  ['Damaged · 5 · Left Arm', ['lock', 'impact']],
  // Written before corrections used the words of the battle log.
  ['GM correction of heat for Destroyed Hope.', ['lock']],
])('%s', (summary, icons) => {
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
            changedStateRefs: ['unit:atlas-1:heat'],
          },
          createdAt: '2026-06-20T07:00:00.000Z',
        },
      ]}
    />,
  );
  const row = screen.getByTitle(summary);
  expect(
    Array.from(row.querySelectorAll('[data-icon-name]'), (icon) =>
      icon.getAttribute('data-icon-name'),
    ),
  ).toEqual(icons);
  expect(row.querySelector('[title="Game Master"]')).toContainElement(
    row.querySelector('[data-icon-name="lock"]'),
  );
  // A name that holds a standard word stays as written.
  expect(row).toHaveTextContent(summary);
});
