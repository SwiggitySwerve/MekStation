/**
 * The player's copy of a finished solo battle has no seed, so its opening
 * cannot be folded on the client. The server supplies the state it folded
 * from the seeded opening; the review checks it against this session and
 * opening, then replays the visible events from it. Anything that does not
 * match is refused exactly like a log with no opening state.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import type {
  IDamageAppliedPayload,
  IGameCreatedPayload,
  IGameSession,
  IGameState,
} from '@/types/gameplay';

import { soloReplaySource } from '@/hooks/replay/soloReplayOpening';
import { deriveReplayState } from '@/hooks/replay/useSharedReplayPlayer.helpers';
import { HEX6_LABELS } from '@/lib/battle-session/facingRules';
import {
  open,
  playerId,
} from '@/lib/campaign/battle/__tests__/campaignBattleFixture';
import { playCampaignBattle } from '@/lib/campaign/battle/campaignAutomation';
import { soloPlayerView } from '@/lib/campaign/battle/soloPlayerView';
import { GameEventType, GameSide, GameStatus } from '@/types/gameplay';
import { structureForConstruction } from '@/types/gameplay/CombatLocationHelpers';
import { deriveState } from '@/utils/gameplay/gameState';
import { projectMaterialLosses } from '@/utils/gameplay/materialLoss';
import { derivePostBattleReport } from '@/utils/gameplay/postBattleReport';

import { SoloBattleReplay } from '../SoloBattleReplay';
import { SoloBattleReview } from '../SoloBattleReview';

const battle = playCampaignBattle(open());
const finished = soloPlayerView(battle).session;
const report = derivePostBattleReport(finished);
/** What the server supplies: the seeded opening folded before redaction. */
const openingState = deriveState(finished.id, [battle.session.events[0]]);
const total = finished.events.length;
const seededAt = (index: number): IGameState =>
  deriveState(finished.id, [
    battle.session.events[0],
    ...finished.events.slice(1, index + 1),
  ]);
/**
 * The last hit that cost armor or structure. Without it, the unit keeps what
 * the final state lost; a hit on a location already gone changes nothing.
 */
const lastDamageEvent = finished.events.findLastIndex((event, index) => {
  if (event.type !== GameEventType.DamageApplied) return false;
  const { unitId } = event.payload as IDamageAppliedPayload;
  const [before, after] = [index - 1, index].map((at) => {
    const { armor, structure } = seededAt(at).units[unitId];
    return JSON.stringify([armor, structure]);
  });
  return before !== after;
});

/** The same check a JSON transport would see: no stamps, no undefineds. */
const overWire = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function renderReview(session: IGameSession, opening?: IGameState) {
  return render(
    <SoloBattleReview
      session={session}
      report={report}
      busy={false}
      onApply={jest.fn()}
      onReturn={jest.fn()}
      openingState={opening}
    />,
  );
}

function replayPanel(): HTMLElement {
  return screen.getByTestId('solo-review-replay');
}

function lossesText(): string[] {
  return within(screen.getByTestId('battle-losses'))
    .getAllByRole('listitem')
    .map((row) => row.textContent ?? '');
}

function expectRefused(): void {
  expect(within(replayPanel()).getByRole('alert')).toHaveTextContent(
    'cannot be rebuilt from the recorded events',
  );
  expect(
    within(replayPanel()).queryByRole('button', { name: 'Next Event' }),
  ).not.toBeInTheDocument();
}

function playerCells(): string[] {
  return within(screen.getByTestId(`solo-review-replay-unit-${playerId}`))
    .getAllByRole('cell')
    .map((cell) => cell.textContent ?? '');
}

function expectPlayerRow(state: IGameState): void {
  const unit = state.units[playerId];
  const values = playerCells();
  expect(values[1]).toBe(`${unit.position.q}, ${unit.position.r}`);
  expect(values[3]).toBe(String(unit.heat));
  expect(values[4]).toBe(
    String(Object.values(unit.armor).reduce((a, b) => a + b, 0)),
  );
  // A rear torso hit records the torso's one structure pool under both arcs.
  const structure = structureForConstruction(
    unit.structure,
    openingState.units[playerId].structure,
  );
  expect(values[5]).toBe(
    String(Object.values(structure).reduce((a, b) => a + b, 0)),
  );
  expect(values[6]).toBe(String(unit.pilotWounds));
}

describe('solo replay from the verified opening state', () => {
  it('starts from a seedless, finished copy and a seeded opening fold', () => {
    expect(finished.currentState.status).toBe(GameStatus.Completed);
    expect(Object.hasOwn(finished.config, 'seed')).toBe(false);
    expect(soloReplaySource(finished).kind).toBe('unavailable');
    expect(soloReplaySource(finished, openingState).kind).toBe(
      'verified-opening',
    );
  });

  it('shows the losses of the seeded battle in the seedless copy', () => {
    const seeded = projectMaterialLosses(battle.session.events);
    expect(seeded.get(playerId)?.armorLost).toBeGreaterThan(0);

    renderReview(finished, openingState);

    const rows = lossesText();
    finished.units.forEach(({ id }, index) => {
      const loss = seeded.get(id);
      expect(rows[index]).toContain(`Armor Lost${loss?.armorLost}`);
      expect(rows[index]).toContain(`Structure Lost${loss?.structureLost}`);
      expect(rows[index]).toContain(`Excess Damage${loss?.excessDamage}`);
    });
  });

  it('says losses were not recorded when the copy cannot be replayed', () => {
    renderReview(finished);
    for (const row of lossesText())
      expect(row).toContain('Armor LostNot Recorded');
  });

  it('accepts the opening state after a JSON round trip', () => {
    expect(
      soloReplaySource(overWire(finished), overWire(openingState)),
    ).toEqual({
      kind: 'verified-opening',
      openingState: overWire(openingState),
    });
  });

  it('steps every event of the redacted battle with the seeded states', () => {
    renderReview(finished, openingState);
    const cursor = screen.getByTestId('solo-review-event-cursor');
    expect(within(replayPanel()).queryByRole('alert')).not.toBeInTheDocument();
    expect(cursor).toHaveTextContent(`Event 1 of ${total}`);
    expect(screen.getByRole('button', { name: 'First Event' })).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Previous Event' }),
    ).toBeDisabled();
    expectPlayerRow(openingState);

    for (let index = 1; index < total; index += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Next Event' }));
      expect(cursor).toHaveTextContent(`Event ${index + 1} of ${total}`);
      expectPlayerRow(seededAt(index));
    }
    expect(screen.getByRole('button', { name: 'Next Event' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Last Event' })).toBeDisabled();
    expectPlayerRow(finished.currentState);
    const slider = screen.getByLabelText('Event Position');
    expect(slider).toHaveAttribute('max', String(total - 1));
    expect(slider).toHaveAttribute(
      'aria-valuetext',
      `Event ${total} of ${total}`,
    );
  });

  it('names the facings as the board of the battle lies', () => {
    const shown = (config: IGameSession['config']) => {
      const { unmount } = render(
        <SoloBattleReplay
          session={{ ...finished, config }}
          source={{ kind: 'verified-opening', openingState }}
        />,
      );
      const facing = playerCells()[2];
      unmount();
      return facing;
    };
    const { facing } = openingState.units[playerId];
    expect(shown(finished.config)).toBe(HEX6_LABELS[facing]);
    expect(shown({ ...finished.config, mapRadius: 19, mapHalfWidth: 11 })).toBe(
      HEX6_LABELS[(facing + 1) % 6],
    );
  });

  it('jumps by slider and by turn through the same projected states', () => {
    renderReview(finished, openingState);
    const middle = Math.floor(total / 2);
    fireEvent.change(screen.getByLabelText('Event Position'), {
      target: { value: String(middle) },
    });
    expectPlayerRow(seededAt(middle));
    const turnTwo = finished.events.findIndex((event) => event.turn === 2);
    fireEvent.change(screen.getByLabelText('Jump to Turn'), {
      target: { value: '2' },
    });
    expect(screen.getByTestId('solo-review-event-cursor')).toHaveTextContent(
      `Event ${turnTwo + 1} of ${total}`,
    );
    expectPlayerRow(seededAt(turnTwo));
    fireEvent.click(screen.getByRole('button', { name: 'First Event' }));
    expectPlayerRow(openingState);
  });

  /** A different opening: another seed and an undamaged player unit. */
  const other = playCampaignBattle(open({ seed: 4242, damaged: false }));

  /** The same change made to the opening and to the session's final state,
   * so the final-state comparison agrees and only the opening check is
   * left to refuse it. */
  const agreeing =
    (change: (state: IGameState) => IGameState) =>
    (): [IGameSession, IGameState] => [
      { ...finished, currentState: change(finished.currentState) },
      change(openingState),
    ];
  const withPlayer =
    (change: (unit: IGameState['units'][string]) => object) =>
    (state: IGameState): IGameState => ({
      ...state,
      units: {
        ...state.units,
        [playerId]: {
          ...state.units[playerId],
          ...change(state.units[playerId]),
        },
      },
    });
  /** The battle stopped part-way: a prefix whose final state is its fold. */
  const unfinished = (): [IGameSession, IGameState] => {
    const cut = finished.events.findIndex((event) => event.turn === 2);
    return [
      {
        ...finished,
        events: finished.events.slice(0, cut + 1),
        currentState: seededAt(cut),
      },
      openingState,
    ];
  };

  it.each<[string, () => [IGameSession, IGameState]]>([
    ['another game id', agreeing((state) => ({ ...state, gameId: 'x' }))],
    [
      'another battle opening',
      () => [
        finished,
        {
          ...deriveState(other.session.id, [other.session.events[0]]),
          gameId: finished.id,
        },
      ],
    ],
    [
      'a missing unit',
      agreeing((state) => {
        const units = { ...state.units };
        delete units[playerId];
        return { ...state, units };
      }),
    ],
    [
      'a unit only the recorded opening lists',
      () => {
        const [session, opening] = agreeing((state) => {
          const units = { ...state.units };
          delete units[playerId];
          return { ...state, units };
        })();
        return [
          {
            ...session,
            units: session.units.filter(({ id }) => id !== playerId),
          },
          opening,
        ];
      },
    ],
    [
      'an extra unit the recorded opening never placed',
      () => {
        const ghost = 'ghost-unit';
        const opening: IGameState = {
          ...openingState,
          units: {
            ...openingState.units,
            [ghost]: { ...openingState.units[playerId], id: ghost },
          },
        };
        // The session's own final state and roster are made to agree, so
        // only the recorded opening can refuse it.
        const leader = finished.units.find(({ id }) => id === playerId)!;
        const session: IGameSession = {
          ...finished,
          units: [...finished.units, { ...leader, id: ghost }],
          currentState: deriveReplayState(
            finished.id,
            finished.events,
            total - 1,
            opening,
          ),
        };
        return [session, opening];
      },
    ],
    [
      'a seeded opening that its own reader refuses',
      () => {
        const created = battle.session.events[0];
        const payload = created.payload as IGameCreatedPayload;
        const broken: IGameSession = {
          ...finished,
          events: [
            {
              ...created,
              payload: {
                ...payload,
                config: { ...payload.config, seed: 'not-a-seed' as never },
              },
            },
            ...finished.events.slice(1),
          ],
        };
        expect(() => deriveState(broken.id, broken.events)).toThrow();
        return [broken, openingState];
      },
    ],
    [
      'a unit on the wrong side',
      agreeing(withPlayer(() => ({ side: GameSide.Opponent }))),
    ],
    [
      'other ranged rules',
      agreeing((state) => ({ ...state, rangedRules: undefined })),
    ],
    ['a state past the opening', () => [finished, seededAt(3)]],
    [
      'a moved starting position',
      () => [
        finished,
        withPlayer((unit) => ({
          position: { q: unit.position.q + 1, r: unit.position.r },
        }))(openingState),
      ],
    ],
    [
      'a turned starting facing',
      () => [
        finished,
        withPlayer((unit) => ({ facing: (unit.facing + 1) % 6 }))(openingState),
      ],
    ],
    ['a battle that has not finished', unfinished],
    [
      'a tampered visible event',
      () => [
        {
          ...finished,
          events: finished.events.filter(
            (_, index) => index !== lastDamageEvent,
          ),
        },
        openingState,
      ],
    ],
  ])('refuses an opening state with %s', (_, build) => {
    const [session, opening] = build();
    expect(soloReplaySource(session, opening).kind).toBe('unavailable');
    renderReview(session, opening);
    expectRefused();
  });

  it('keeps the seeded reader path and ignores the opening state there', () => {
    const seeded: IGameSession = {
      ...finished,
      events: [battle.session.events[0], ...finished.events.slice(1)],
    };
    expect(soloReplaySource(seeded, { ...openingState, gameId: 'x' })).toEqual({
      kind: 'recorded',
    });
    renderReview(seeded, { ...openingState, gameId: 'x' });
    fireEvent.click(screen.getByRole('button', { name: 'Last Event' }));
    expectPlayerRow(finished.currentState);
  });
});
