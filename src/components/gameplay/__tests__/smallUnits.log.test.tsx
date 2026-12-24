/** Log, replay token and result wording for hits on a platoon or a squad. */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';

import { replayLog } from '@/components/audit/replay/replayLogRows';
import { BattleLosses } from '@/components/gameplay/post-battle/BattleLosses';
import { unitStatusKind } from '@/components/gameplay/soloReview/unitStatusWording';
import { deriveHexMapStateFromEvents } from '@/hooks/replay/useHexMapStateFromEvents';
import { GameEventType, GameSide, type IGameEvent } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { formatEvent } from '../EventLogDisplay.formatters';
import { platoonState, squadState } from './smallUnits.fixtures';

const event = (
  sequence: number,
  type: GameEventType,
  payload: object,
): IGameEvent =>
  ({
    id: `e${sequence}`,
    gameId: 'g',
    sequence,
    type,
    turn: 1,
    phase: 'weapon_attack',
    timestamp: '2026-12-23T00:00:00Z',
    payload,
  }) as unknown as IGameEvent;

const unit = (id: string, name: string, extra: object) => ({
  id,
  name,
  side: GameSide.Player,
  unitRef: id,
  pilotRef: 'p',
  gunnery: 4,
  piloting: 5,
  ...extra,
});

const created = event(0, GameEventType.GameCreated, {
  config: { mapRadius: 5 },
  units: [
    unit('foot', 'Foot Platoon', {
      unitType: UnitType.INFANTRY,
      infantryInit: { platoonStrength: 28 },
    }),
    unit('suits', 'Suit Squad', {
      unitType: UnitType.BATTLE_ARMOR,
      battleArmorInit: { squadSize: 4, armorPointsPerTrooper: 6 },
    }),
  ],
});

const hit = (
  sequence: number,
  unitId: string,
  location: string,
  damage: number,
  armorRemaining: number,
  structureRemaining: number,
) =>
  event(sequence, GameEventType.DamageApplied, {
    unitId,
    location,
    damage,
    armorRemaining,
    structureRemaining,
    locationDestroyed: structureRemaining === 0,
  });

const events = [
  created,
  hit(1, 'foot', 'platoon', 6, 0, 22),
  hit(2, 'suits', 'trooper_3', 4, 2, 1),
  hit(3, 'suits', 'trooper_3', 3, 0, 0),
  event(4, GameEventType.TrooperKilled, {
    unitId: 'suits',
    trooperIndex: 2,
    survivingTroopers: 3,
  }),
];
const names = { foot: 'Foot Platoon', suits: 'Suit Squad' };

it('words platoon and trooper hits in the event log', () => {
  const text = events
    .slice(1)
    .map((entry) => formatEvent(entry, {}, names).text);
  expect(text).toEqual([
    '✓ Foot Platoon: Platoon loses 6 troopers, 22 left',
    '✓ Suit Squad: Trooper 3 takes 4 damage, 2 armor left',
    '✕ Suit Squad: Trooper 3 takes 3 damage and is killed',
    '✕ Suit Squad loses a trooper, 3 left',
  ]);
});

it('keeps the hits in the replay log', () => {
  const rows = replayLog(events).flatMap((turn) => turn.rows);
  const text = rows.map((row) => `${row.text} ${row.result ?? ''}`.trim());
  expect(text).toEqual(
    expect.arrayContaining([
      'Platoon loses 6 troopers 22 left',
      'Trooper 3 damaged 4 damage, 2 armor left',
      'Trooper 3 killed 3 damage',
    ]),
  );
});

it('lowers the replay token counts as troopers fall', () => {
  const counts = (sequence: number) =>
    deriveHexMapStateFromEvents(events, sequence).tokens.map((token) =>
      'infantryCount' in token
        ? token.infantryCount
        : 'trooperCount' in token
          ? token.trooperCount
          : undefined,
    );
  expect(counts(0)).toEqual([28, 4]);
  expect(counts(2)).toEqual([22, 4]);
  expect(counts(4)).toEqual([22, 3]);
});

it('counts troopers, not structure, among the battle losses', () => {
  render(
    <BattleLosses
      report={{
        log: events,
        units: [{ unitId: 'foot', designation: 'Foot Platoon' }],
      }}
    />,
  );
  expect(screen.getByText('Troopers Lost')).toBeInTheDocument();
  expect(screen.queryByText('Structure Lost')).toBeNull();
  expect(screen.queryByText('Armor Lost')).toBeNull();
});

it('calls a platoon under a quarter, or a squad under half, crippled', () => {
  expect(unitStatusKind(platoonState(6))).toBe('crippled');
  expect(unitStatusKind(platoonState(22))).toBe('operational');
  expect(unitStatusKind(squadState())).toBe('operational');
});
