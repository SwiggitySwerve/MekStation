/** A battle's result names an enemy without a pilot by its design. */
import { render, screen } from '@testing-library/react';

import type { IGameSession } from '@/types/gameplay';

import { GamePhase, GameSide, GameStatus } from '@/types/gameplay';
import {
  createAttackDeclaredEvent,
  createAttackResolvedEvent,
} from '@/utils/gameplay/gameEvents';

import { UNIT_RESULT_COLUMNS } from '../../post-battle/unitResultColumns';
import { recordedUnitName } from '../../recordedUnitName';
import { CompletedVolley } from '../LocalTurnBar';

const session = {
  config: {},
  units: [
    { id: 'foe', name: 'locust-lct-1v', unitRef: 'locust-lct-1v' },
    { id: 'own', name: 'Ari Voss', unitRef: 'atlas-as7-d' },
  ],
  currentState: {
    sequencedTurns: true,
    turn: 1,
    phase: GamePhase.PhysicalAttack,
    status: GameStatus.Completed,
    units: {},
  },
  events: [
    createAttackDeclaredEvent(
      'g',
      1,
      1,
      'foe',
      'own',
      ['mg'],
      5,
      [],
      [{ weaponId: 'mg', weaponName: 'Machine Gun', heat: 0, damage: 2 }],
    ),
    createAttackResolvedEvent('g', 2, 1, 'foe', 'own', 'mg', 4, 5, false),
  ],
} as unknown as IGameSession;

it('shows the design of the enemy and the pilot of the player', () => {
  const { container } = render(
    <CompletedVolley session={session} viewer={GameSide.Player} />,
  );
  expect(screen.getByText('Locust LCT-1V')).toBeTruthy();
  expect(container.textContent).toContain('Ari Voss');
  expect(container.textContent).not.toContain('locust-lct-1v');
});

it("names the player's unit of a contract battle by its design too", () => {
  const { container } = render(
    <CompletedVolley
      session={{ ...session, config: { ...session.config, contractId: 'c' } }}
    />,
  );
  expect(container.textContent).toContain('Atlas AS7-D (Ari Voss)');
});

it('names the row of the enemy in the unit results the same way', () => {
  const [name] = UNIT_RESULT_COLUMNS;
  expect(name.cell({ designation: 'locust-lct-1v' } as never)).toBe(
    'Locust LCT-1V',
  );
});

it('keeps a name that is no stock design', () => {
  expect(recordedUnitName('Ari Voss')).toBe('Ari Voss');
});
