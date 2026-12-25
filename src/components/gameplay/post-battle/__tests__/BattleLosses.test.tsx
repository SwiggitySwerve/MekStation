/** What a player reads about damage and kills after a battle. */
import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';

import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
  type IGameSession,
} from '@/types/gameplay';
import { createGameSession } from '@/utils/gameplay/gameSession';
import { appendEvent } from '@/utils/gameplay/gameSessionCore';
import { derivePostBattleReport } from '@/utils/gameplay/postBattleReport';

import { BattleLosses } from '../BattleLosses';

const LOCATIONS = { left_torso: 10, center_torso: 20 };
const unit = (id: string, name: string, side: GameSide) => ({
  ...{ id, name, side, unitRef: id, pilotRef: id, gunnery: 4, piloting: 5 },
  armorByLocation: LOCATIONS,
  structureByLocation: LOCATIONS,
});

function battle(
  ...steps: readonly (readonly [GameEventType, Record<string, unknown>])[]
): IGameSession {
  return steps.reduce(
    (session, [type, payload]) =>
      appendEvent(session, {
        id: `e-${session.events.length}`,
        gameId: session.id,
        sequence: session.events.length,
        timestamp: '2026-12-23T00:00:00.000Z',
        type,
        turn: 2,
        phase: GamePhase.WeaponAttack,
        payload,
      } as IGameEvent),
    createGameSession(
      {
        mapRadius: 8,
        turnLimit: 10,
        optionalRules: [],
        victoryConditions: ['destruction'],
      },
      [
        unit('wolf', 'Wolverine WVR-6R', GameSide.Player),
        unit('sting', 'Stinger STG-3R', GameSide.Opponent),
      ],
    ),
  );
}

const hit = [
  GameEventType.AttackResolved,
  { attackerId: 'wolf', targetId: 'sting', weaponId: 'ac', hit: true },
] as const;
/** 30 points: 20 wreck the side torso, 10 go on into the center torso. */
const throughTheTorso = [
  [
    GameEventType.DamageApplied,
    {
      ...{ unitId: 'sting', location: 'left_torso', damage: 30 },
      ...{ armorRemaining: 0, structureRemaining: 0, locationDestroyed: true },
    },
  ],
  [GameEventType.TransferDamage, { unitId: 'sting', damage: 10 }],
  [
    GameEventType.DamageApplied,
    {
      ...{ unitId: 'sting', location: 'center_torso', damage: 10 },
      ...{ armorRemaining: 10, structureRemaining: 20 },
      locationDestroyed: false,
    },
  ],
] as const;
const overkill = [
  GameEventType.DamageApplied,
  {
    ...{ unitId: 'sting', location: 'center_torso', damage: 45 },
    ...{ armorRemaining: 0, structureRemaining: 0, locationDestroyed: true },
  },
] as const;
const wrecked = [
  GameEventType.UnitDestroyed,
  { unitId: 'sting', cause: 'ct_destroyed' },
] as const;

const show = (
  session: IGameSession,
  report = derivePostBattleReport(session),
) => render(<BattleLosses report={report} />);
const row = (name: string) => screen.getByRole('listitem', { name });
const figure = (name: string, label: string) =>
  within(row(name)).getByText(label).closest('dt')!.nextElementSibling;

describe('BattleLosses', () => {
  it('separates damage taken, armor and structure lost, and excess', () => {
    show(battle(hit, ...throughTheTorso, hit, overkill, wrecked));
    expect(figure('Stinger STG-3R', 'Damage Taken')).toHaveTextContent('75');
    expect(figure('Stinger STG-3R', 'Armor Lost')).toHaveTextContent('30');
    expect(figure('Stinger STG-3R', 'Structure Lost')).toHaveTextContent('30');
    expect(figure('Stinger STG-3R', 'Excess Damage')).toHaveTextContent('15');
    expect(figure('Wolverine WVR-6R', 'Damage Taken')).toHaveTextContent('0');
  });

  it('adds up the heat that hits put on a unit, and only then', () => {
    const [type, payload] = hit;
    const plasma = [type, { ...payload, damage: 10, targetHeat: 4 }] as const;
    show(battle(plasma, plasma, hit));
    expect(figure('Stinger STG-3R', 'Heat From Hits')).toHaveTextContent('8');
    expect(row('Wolverine WVR-6R')).not.toHaveTextContent('Heat From Hits');
  });

  it('names who destroyed a unit', () => {
    show(battle(hit, overkill, wrecked));
    expect(row('Stinger STG-3R')).toHaveTextContent(
      'Destroyed by Wolverine WVR-6R',
    );
  });

  it('says plainly when nobody is known to have done it', () => {
    show(battle(wrecked));
    expect(row('Stinger STG-3R')).toHaveTextContent(
      'Destroyed. Killer unknown (center torso destroyed).',
    );
  });

  it.each([
    ['automatic', 'Ejected. Kill: Wolverine WVR-6R'],
    ['player_declared', 'Ejected. No Kill'],
  ])('tells a pilot who left (%s) from a wreck', (reason, text) => {
    show(battle(hit, [GameEventType.UnitEjected, { unitId: 'sting', reason }]));
    expect(row('Stinger STG-3R')).toHaveTextContent(text);
    expect(row('Stinger STG-3R')).not.toHaveTextContent('Destroyed');
  });

  it('shows losses it cannot read as not recorded, never as zero', () => {
    const session = battle(hit, overkill, wrecked);
    const report = derivePostBattleReport(session);
    show(session, {
      ...report,
      log: report.log.filter(({ type }) => type !== GameEventType.GameCreated),
    });
    expect(figure('Stinger STG-3R', 'Armor Lost')).toHaveTextContent(
      'Not Recorded',
    );
    expect(figure('Stinger STG-3R', 'Damage Taken')).toHaveTextContent('45');
  });

  it('explains stored totals from an older battle and leaves them alone', () => {
    const session = battle(hit, ...throughTheTorso);
    const report = derivePostBattleReport(session);
    const { unmount } = show(session, report);
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    unmount();
    const older = {
      ...report,
      units: report.units.map((u) =>
        u.unitId === 'sting' ? { ...u, damageReceived: 40 } : u,
      ),
    };
    const before = JSON.stringify(older);
    show(session, older);
    expect(screen.getByRole('note')).toHaveTextContent(
      /saved with an earlier way of counting/,
    );
    expect(JSON.stringify(older)).toBe(before);
  });
});
