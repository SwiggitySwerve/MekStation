/**
 * The review renders a battle the real campaign command path finished and
 * the player's visible copy of it (no seed, sealed declarations removed).
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { SoloSettlementReceipt } from '@/types/campaign/SoloSettlement';
import type { IGameSession, IUnitGameState } from '@/types/gameplay';

import {
  open,
  playerId,
} from '@/lib/campaign/battle/__tests__/campaignBattleFixture';
import { playCampaignBattle } from '@/lib/campaign/battle/campaignAutomation';
import { soloPlayerView } from '@/lib/campaign/battle/soloPlayerView';
import { GameStatus } from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState';
import { derivePostBattleReport } from '@/utils/gameplay/postBattleReport';

import { UnitInspector } from '../../soloBattle/SoloBattlePanels';
import { SoloBattleReview } from '../SoloBattleReview';
import { UnitReportTable } from '../SoloBattleReview.sections';
import { reviewUnitRows } from '../soloReviewModel';

const battle = playCampaignBattle(open());
const finished = soloPlayerView(battle).session;
const report = derivePostBattleReport(finished);
/** The same visible history, but opened by the seeded, verified opening. */
const seeded: IGameSession = {
  ...finished,
  events: [battle.session.events[0], ...finished.events.slice(1)],
};

const receipt: SoloSettlementReceipt = {
  campaignId: 'company-A',
  matchId: report.matchId,
  appliedAt: '2026-12-14T09:30:00.000Z',
  result: 'victory',
  payment: 1250000,
  salvageValue: 340000,
  repairTickets: 3,
  pilotIds: ['vault-pilot-091'],
  unitIds: ['chassis-17'],
};

function renderReview(
  overrides: Partial<{
    session: IGameSession;
    receipt: SoloSettlementReceipt;
    busy: boolean;
  }> = {},
) {
  const props = {
    session: overrides.session ?? finished,
    report,
    receipt: overrides.receipt,
    busy: overrides.busy ?? false,
    onApply: jest.fn(),
    onReturn: jest.fn(),
  };
  return { ...props, ...render(<SoloBattleReview {...props} />) };
}

function stateRow(unitId: string): HTMLElement {
  return screen.getByTestId(`solo-review-replay-unit-${unitId}`);
}

function cells(row: HTMLElement): string[] {
  return within(row)
    .getAllByRole('cell')
    .map((cell) => cell.textContent ?? '');
}

describe('SoloBattleReview', () => {
  it('names both tables and labels every value for a phone', () => {
    renderReview({ session: seeded });
    for (const name of ['Unit Results', 'Recorded Unit State']) {
      const table = screen.getByRole('table', { name });
      const headings = within(table)
        .getAllByRole('columnheader')
        .map((heading) => heading.textContent);
      const [, first] = within(table).getAllByRole('row');
      expect([
        'Unit',
        ...within(first)
          .getAllByRole('cell')
          .map((cell) => cell.getAttribute('data-label')),
      ]).toEqual(headings);
    }
  });
  it('presents the recorded MVP designation and each top-level review panel under the page title', () => {
    render(
      <SoloBattleReview
        session={seeded}
        report={{ ...report, mvpUnitId: playerId }}
        busy={false}
        onApply={jest.fn()}
        onReturn={jest.fn()}
      />,
    );
    expect(screen.getByTestId('mvp-display')).not.toHaveTextContent(
      'Unknown Pilot',
    );
    expect(screen.getByTestId('mvp-display')).toHaveTextContent(
      report.units.find((row) => row.unitId === playerId)!.designation,
    );
    for (const name of [
      'Match MVP',
      'Unit Results',
      'Rules Used in This Battle',
      'Battle Replay',
    ]) {
      expect(screen.getByRole('heading', { name, level: 2 })).toBeVisible();
    }
  });
  it('counts shared torso structure once and preserves both armor arcs at the cursor', () => {
    const state = seeded.currentState;
    const unit = {
      ...state.units[playerId],
      structure: { right_torso: 7, right_torso_rear: 7, head: 2 },
      armor: { right_torso: 3, right_torso_rear: 4, head: 2 },
    };
    const roster = seeded.units.map((row) => ({
      ...row,
      structureByLocation: { right_torso: 10, head: 3 },
    }));
    const folded = { ...state, units: { [playerId]: unit } };
    expect(reviewUnitRows(folded, roster)).toMatchObject([
      { structure: 9, armor: 9 },
    ]);
    expect(unit.structure.right_torso_rear).toBe(7);
    expect(
      reviewUnitRows(
        folded,
        roster.map((row) => ({
          ...row,
          structureByLocation: {
            ...row.structureByLocation,
            right_torso_rear: 10,
          },
        })),
      ),
    ).toMatchObject([{ structure: 16 }]);
  });
  it('uses a finished player copy without the seed', () => {
    expect(finished.currentState.status).toBe(GameStatus.Completed);
    expect(Object.hasOwn(finished.config, 'seed')).toBe(false);
  });

  it('shows completion, the winner and the actual turn count', () => {
    renderReview();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Battle Complete' }),
    ).toBeInTheDocument();
    const outcome = screen.getByTestId('solo-review-outcome');
    const expected =
      report.winner === 'draw'
        ? 'Draw'
        : report.winner === 'player'
          ? 'Victory'
          : 'Defeat';
    expect(outcome).toHaveTextContent(expected);
    expect(screen.getByTestId('solo-review-turns')).toHaveTextContent(
      String(report.turnCount),
    );
    expect(report.turnCount).toBe(finished.currentState.turn);
  });

  it('names the turn the battle ended on instead of claiming full turns played', () => {
    renderReview();
    const turn = screen.getByTestId('solo-review-turns');
    expect(turn).toHaveTextContent(new RegExp(`^${report.turnCount}$`));
    expect(turn.previousElementSibling).toHaveTextContent(/^Ended on Turn$/);
    expect(screen.queryByText(/turns played/i)).not.toBeInTheDocument();
  });

  it('names the current turn while the battle has not finished', () => {
    renderReview({
      session: {
        ...seeded,
        currentState: { ...seeded.currentState, status: GameStatus.Active },
      },
    });
    const turn = screen.getByTestId('solo-review-turns');
    expect(turn).toHaveTextContent(new RegExp(`^${report.turnCount}$`));
    expect(turn.previousElementSibling).toHaveTextContent(/^Current Turn$/);
    expect(screen.queryByText(/ended on turn/i)).not.toBeInTheDocument();
  });

  it('lists every unit with its report effects and final status', () => {
    renderReview();
    for (const unit of report.units) {
      const row = screen.getByTestId(`solo-review-unit-${unit.unitId}`);
      const values = cells(row);
      expect(values.slice(1, 6)).toEqual(
        [
          unit.damageDealt,
          unit.damageReceived,
          unit.kills,
          unit.heatProblems,
          unit.physicalAttacks,
        ].map(String),
      );
      const state = finished.currentState.units[unit.unitId];
      expect(values[6]).toBe(String(state.pilotWounds));
      // A unit that is out says so with an icon.
      if (state.destroyed)
        expect(
          row.lastElementChild?.querySelector('[data-icon-name]'),
        ).toHaveAttribute('data-icon-name', 'destroyed');
    }
  });

  it('applies only through the apply button and returns at any time', () => {
    const view = renderReview();
    fireEvent.click(
      screen.getByRole('button', { name: 'Apply Battle Result' }),
    );
    expect(view.onApply).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Return to Campaign' }));
    expect(view.onReturn).toHaveBeenCalledTimes(1);
    expect(view.onApply).toHaveBeenCalledTimes(1);
  });

  it('blocks a second apply while busy but still allows return', () => {
    const view = renderReview({ busy: true });
    const apply = screen.getByRole('button', { name: 'Apply Battle Result' });
    expect(apply).toBeDisabled();
    fireEvent.click(apply);
    expect(view.onApply).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Applying battle result',
    );
    expect(
      screen.getByRole('button', { name: 'Return to Campaign' }),
    ).toBeEnabled();
  });

  it('shows the receipt totals and no apply button once applied', () => {
    renderReview({ receipt });
    expect(
      screen.queryByRole('button', { name: 'Apply Battle Result' }),
    ).not.toBeInTheDocument();
    const panel = screen.getByTestId('solo-review-receipt');
    expect(
      within(panel).getByRole('heading', { name: 'Battle Result Applied' }),
    ).toBeInTheDocument();
    const terms = within(panel)
      .getAllByRole('term')
      .map((term) => [
        term.textContent,
        term.nextElementSibling?.textContent ?? '',
      ]);
    expect(terms).toEqual([
      ['Result', 'Victory'],
      ['Payment', '1,250,000 C-bills'],
      ['Salvage Value', '340,000 C-bills'],
      ['Repair Tickets', '3'],
      ['Pilots Updated', '1'],
      ['Units Updated', '1'],
    ]);
    expect(panel).toHaveTextContent('2026-12-14 09:30 UTC');
    expect(
      screen.getByRole('button', { name: 'Return to Campaign' }),
    ).toBeEnabled();
  });

  it('refuses to show a receipt from another battle and never re-offers apply', () => {
    renderReview({
      session: seeded,
      receipt: { ...receipt, matchId: 'other-match' },
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'belongs to a different battle',
    );
    expect(screen.queryByTestId('solo-review-receipt')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Apply Battle Result' }),
    ).not.toBeInTheDocument();
  });

  it('does not offer apply for a battle that has not finished', () => {
    const active = {
      ...seeded,
      currentState: { ...seeded.currentState, status: GameStatus.Active },
    };
    renderReview({ session: active });
    expect(
      screen.queryByRole('button', { name: 'Apply Battle Result' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('has not finished');
  });

  it("shows the rules recorded in the player's seedless opening", () => {
    renderReview();
    const rules = screen.getByTestId('solo-review-rules');
    expect(
      within(rules).getByRole('heading', { name: 'Rules Used in This Battle' }),
    ).toBeInTheDocument();
    expect(within(rules).queryByRole('alert')).not.toBeInTheDocument();
    expect(
      within(rules).getByRole('list', { name: 'Changed Rules' }),
    ).toBeInTheDocument();
  });

  it('reports a replay the shared fold cannot rebuild instead of guessing', () => {
    renderReview();
    const replay = screen.getByTestId('solo-review-replay');
    expect(within(replay).getByRole('alert')).toHaveTextContent(
      'cannot be rebuilt from the recorded events',
    );
    expect(
      within(replay).queryByRole('button', { name: 'Next Event' }),
    ).not.toBeInTheDocument();
  });

  it('steps through events showing the exact recorded state', () => {
    renderReview({ session: seeded });
    const total = finished.events.length;
    const cursor = screen.getByTestId('solo-review-event-cursor');
    expect(cursor).toHaveTextContent(`Event 1 of ${total}`);
    expect(
      screen.getByRole('button', { name: 'Previous Event' }),
    ).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Next Event' }));
    expect(cursor).toHaveTextContent(`Event 2 of ${total}`);

    const moved = seeded.events.findIndex((_, index) => {
      const at = deriveState(seeded.id, seeded.events.slice(0, index + 1));
      const start = deriveState(seeded.id, seeded.events.slice(0, 1));
      const unit = at.units[playerId];
      const origin = start.units[playerId];
      return (
        unit &&
        origin &&
        (unit.position.q !== origin.position.q ||
          unit.position.r !== origin.position.r)
      );
    });
    expect(moved).toBeGreaterThan(1);
    fireEvent.change(screen.getByLabelText('Event Position'), {
      target: { value: String(moved) },
    });
    expect(cursor).toHaveTextContent(`Event ${moved + 1} of ${total}`);
    // The move is told by the log's own row: icons, and the MP as the value.
    expect(cursor.querySelector('[data-icon-name]')).not.toBeNull();
    expect(cursor).toHaveTextContent(/\d MP/);
    const expected = deriveState(seeded.id, seeded.events.slice(0, moved + 1))
      .units[playerId];
    const values = cells(stateRow(playerId));
    expect(values[1]).toBe(`${expected.position.q}, ${expected.position.r}`);
    expect(values[3]).toBe(String(expected.heat));

    fireEvent.click(screen.getByRole('button', { name: 'Last Event' }));
    expect(cursor).toHaveTextContent(`Event ${total} of ${total}`);
    const final = finished.currentState.units[playerId];
    const last = cells(stateRow(playerId));
    expect(last[1]).toBe(`${final.position.q}, ${final.position.r}`);
    expect(last[3]).toBe(String(final.heat));
    expect(last[4]).toBe(
      String(Object.values(final.armor).reduce((a, b) => a + b, 0)),
    );
    expect(last[6]).toBe(String(final.pilotWounds));
    expect(screen.getByRole('button', { name: 'Next Event' })).toBeDisabled();
  });

  it('jumps to the first event of a chosen turn', () => {
    renderReview({ session: seeded });
    const index = finished.events.findIndex((event) => event.turn === 2);
    expect(index).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('Jump to Turn'), {
      target: { value: '2' },
    });
    expect(screen.getByTestId('solo-review-event-cursor')).toHaveTextContent(
      `Event ${index + 1} of ${finished.events.length}`,
    );
  });

  it('keeps every turn label clear of the select caret', () => {
    renderReview({ session: seeded });
    const select = screen.getByLabelText('Jump to Turn');
    const tokens = select.className.split(/\s+/);
    // The shared Select keeps its right side free for the caret.
    expect(tokens).toContain('pr-9');
    expect(tokens).not.toContain('px-2');
    expect(select.closest('.sm\\:w-36')).not.toBeNull();
  });

  it('reads the static catalog for a design name and asks the server nothing', () => {
    const fetchSpy = jest.fn();
    const original = global.fetch;
    global.fetch = fetchSpy;
    try {
      renderReview({ session: seeded });
      fireEvent.click(screen.getByRole('button', { name: 'Next Event' }));
      fireEvent.click(
        screen.getByRole('button', { name: 'Apply Battle Result' }),
      );
      // The Awesome is no stock design of the wizard.
      expect(fetchSpy.mock.calls.map(([url]) => url)).toEqual([
        '/data/units/battlemechs/index.json',
      ]);
    } finally {
      global.fetch = original;
    }
  });
});

describe('pilots, crews and units with neither', () => {
  const [mechId, tankId, squadId] = report.units.map((unit) => unit.unitId);
  const base = finished.currentState.units[mechId];
  const tank = {
    ...finished.currentState.units[tankId],
    heat: 0,
    combatState: {
      kind: 'vehicle',
      state: {
        motive: { driverHits: 1, commanderHits: 0, crewStunnedPhases: 0 },
      },
    },
  } as unknown as IUnitGameState;
  const squad = {
    ...base,
    id: squadId ?? 'squad',
    heat: 0,
    combatState: {
      kind: 'squad',
      state: { squadSize: 4, troopers: Array(4).fill({ alive: true }) },
    },
  } as unknown as IUnitGameState;
  const mixed = {
    ...finished.currentState,
    units: {
      [mechId]: { ...base, pilotWounds: 1 },
      [tankId]: tank,
      [squad.id]: squad,
    },
  };
  const roster = [mechId, tankId, squad.id].map((id) => ({
    ...finished.units[0],
    id,
  }));
  const mixedReport = {
    ...report,
    units: [mechId, tankId, squad.id].map((unitId) => ({
      ...report.units[0],
      unitId,
    })),
  };
  const pilotCell = (unitId: string) =>
    within(screen.getByTestId(`solo-review-unit-${unitId}`)).getAllByRole(
      'cell',
    )[6];

  it('says who was hurt for each kind of unit in the results table', () => {
    render(<UnitReportTable report={mixedReport} finalState={mixed} />);
    expect(
      screen.getByRole('columnheader', { name: 'Pilot or Crew' }),
    ).toBeVisible();
    expect(pilotCell(mechId)).toHaveTextContent(/^1 Wound$/);
    expect(pilotCell(tankId)).toHaveTextContent(/^Driver Hit$/);
    expect(within(pilotCell(squad.id)).getByText('No Pilot')).toHaveClass(
      'sr-only',
    );
    expect(pilotCell(squad.id)).not.toHaveTextContent('0');
  });

  it("keeps the Pilot Wounds heading and counts in a 'Mech battle", () => {
    render(
      <UnitReportTable report={report} finalState={finished.currentState} />,
    );
    expect(
      screen.getByRole('columnheader', { name: 'Pilot Wounds' }),
    ).toBeVisible();
  });

  it('gives replay rows no heat or wounds a unit does not have', () => {
    const rows = reviewUnitRows(mixed, roster);
    expect(rows.map((row) => row.pilotOrCrew)).toEqual([
      { kind: 'pilot', wounds: 1 },
      { kind: 'crew', text: 'Driver Hit' },
      undefined,
    ]);
    expect(rows.map((row) => row.heat)).toEqual([base.heat, null, null]);
  });

  it('gives the live inspector no pilot row for a squad', () => {
    render(
      <UnitInspector
        session={{ ...finished, currentState: mixed, units: roster }}
        names={{}}
        unitId={squad.id}
        mine
        movement={undefined}
      />,
    );
    expect(screen.getByText('Armor')).toBeInTheDocument();
    expect(screen.queryByText('Pilot Wounds')).not.toBeInTheDocument();
    expect(screen.queryByText('Crew')).not.toBeInTheDocument();
  });
});
