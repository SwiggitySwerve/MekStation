/** The saved match's log, and the icon for why a battle ended. */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';

import { GameEventType, GameSide, type IGameEvent } from '@/types/gameplay';
import { createGameSession } from '@/utils/gameplay/gameSession';
import { appendEvent } from '@/utils/gameplay/gameSessionCore';
import { derivePostBattleReport } from '@/utils/gameplay/postBattleReport';

import { battleEndKind } from '../battleResultBanner';
import { ReportEventLog } from '../ReportEventLog';

const LOCATIONS = { center_torso: 20 };
const unit = (id: string, name: string, side: GameSide) => ({
  ...{ id, name, side, unitRef: id, pilotRef: id, gunnery: 4, piloting: 5 },
  armorByLocation: LOCATIONS,
  structureByLocation: LOCATIONS,
});

it('draws a recorded miss as icons and leaves the unit name whole', () => {
  const session = createGameSession(
    {
      mapRadius: 8,
      turnLimit: 10,
      optionalRules: [],
      victoryConditions: ['destruction'],
    },
    [
      unit('wolf', 'Damage Dealer', GameSide.Player),
      unit('sting', 'Stinger STG-3R', GameSide.Opponent),
    ],
  );
  const shot = appendEvent(session, {
    id: 'shot',
    gameId: session.id,
    sequence: session.events.length,
    timestamp: '2026-12-25T00:00:00.000Z',
    type: GameEventType.AttackResolved,
    turn: 1,
    phase: 'weapon_attack',
    payload: {
      attackerId: 'wolf',
      targetId: 'sting',
      weaponId: 'ac',
      hit: false,
      roll: 4,
      toHitNumber: 8,
    },
  } as IGameEvent);
  render(<ReportEventLog report={derivePostBattleReport(shot)} />);

  const row = screen.getByTestId('match-report-log-shot');
  expect(row).toHaveTextContent('Damage Dealer');
  expect(row).toHaveTextContent('Miss');
  expect(row).not.toHaveTextContent('attack_resolved');
  expect(row.querySelector('[data-icon-name="close"]')).not.toBeNull();
  expect(row.querySelector('[data-icon-name="impact"]')).toBeNull();
});

it.each([
  ['Last side standing', 'destruction', 'victory', 'destroyed'],
  ['You conceded', 'concede', 'defeat', 'concede'],
  ['Turn limit reached', 'turn_limit', 'draw', 'timeUp'],
  ['Objective complete', 'objective', 'victory', 'objective'],
  ['Base Contested', 'objective', 'draw', 'draw'],
  ['Custom Objective Not Met', 'objective', 'defeat', 'objectiveMissed'],
  ['Enemy Force Withdrew', 'objective', 'victory', 'withdrawal'],
  ['Both Forces Crippled', 'objective', 'draw', 'crippled'],
  ['Battle Aborted', 'aborted', 'draw', 'aborted'],
  ['Battle logged', '', 'victory', 'battle'],
] as const)('shows "%s" as %s', (label, reason, result, kind) => {
  expect(battleEndKind(label, reason, result)).toBe(kind);
});
