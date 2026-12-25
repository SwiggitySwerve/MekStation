/**
 * Post-Battle Review smoke tests
 *
 * Renders each of the six panels with a synthetic outcome and asserts
 * the basic happy-path / empty-state behavior. Uses the presentational
 * `PostBattleReviewScreen` for the CTA test so we don't have to mock
 * the router or stores.
 */

import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IRepairTicket } from '@/types/campaign/RepairTicket';

import {
  CasualtyPanel,
  ContractPanel,
  PilotXpPanel,
  PostBattleHeader,
  RepairPreviewPanel,
  SalvagePanel,
} from '@/components/gameplay/post-battle';
import { PostBattleReviewScreen } from '@/pages/gameplay/games/[id]/review';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { DamageLevel, type ISalvageReport } from '@/types/campaign/Salvage';
import {
  CombatEndReason,
  COMBAT_OUTCOME_VERSION,
  type ICombatOutcome,
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

// =============================================================================
// Fixtures
// =============================================================================

function makeOutcome(overrides: Partial<ICombatOutcome> = {}): ICombatOutcome {
  return {
    version: COMBAT_OUTCOME_VERSION,
    matchId: 'match-001',
    contractId: 'contract-1',
    scenarioId: 'scenario-1',
    endReason: CombatEndReason.ObjectiveMet,
    capturedAt: '2026-04-17T00:00:00.000Z',
    report: {
      version: 1,
      matchId: 'match-001',
      winner: GameSide.Player,
      reason: 'objective',
      turnCount: 7,
      units: [
        {
          unitId: 'unit-player-1',
          side: GameSide.Player,
          designation: 'Atlas AS7-D',
          damageDealt: 84,
          damageReceived: 22,
          kills: 1,
          heatProblems: 0,
          physicalAttacks: 0,
          xpPending: true,
        },
      ],
      mvpUnitId: 'unit-player-1',
      log: [],
    },
    unitDeltas: [
      {
        unitId: 'unit-player-1',
        side: GameSide.Player,
        destroyed: false,
        finalStatus: UnitFinalStatus.Damaged,
        armorRemaining: { CT: 30, LT: 12 },
        internalsRemaining: { CT: 22, LT: 18 },
        destroyedLocations: [],
        destroyedComponents: ['Medium Laser'],
        heatEnd: 6,
        ammoRemaining: { 'ac20-bin-1': 4 },
        pilotState: {
          conscious: true,
          wounds: 1,
          killed: false,
          finalStatus: PilotFinalStatus.Wounded,
        },
      },
    ],
    ...overrides,
  };
}

function makeSalvageReport(empty = false): ISalvageReport {
  if (empty) {
    return {
      matchId: 'match-001',
      contractId: 'contract-1',
      candidates: [],
      totalValueEmployer: 0,
      totalValueMercenary: 0,
      hostileTerritoryPenalty: 1,
    };
  }
  return {
    matchId: 'match-001',
    contractId: 'contract-1',
    candidates: [
      {
        source: 'unit',
        unitId: 'enemy-1',
        designation: 'Locust LCT-1V',
        destroyedFromBattle: 'match-001',
        finalStatus: 'destroyed',
        damageLevel: DamageLevel.Heavy,
        originalValue: 800_000,
        recoveredValue: 200_000,
        recoveryPercentage: 0.25,
        repairCostEstimate: 50_000,
        disposition: 'mercenary',
        status: 'awarded',
      },
    ],
    totalValueEmployer: 0,
    totalValueMercenary: 200_000,
    hostileTerritoryPenalty: 1,
  };
}

function makeRepairTicket(
  overrides: Partial<IRepairTicket> = {},
): IRepairTicket {
  return {
    ticketId: 'ticket-1',
    unitId: 'unit-player-1',
    kind: 'armor',
    location: 'CT',
    pointsToRestore: 10,
    expectedHours: 4,
    partsRequired: [],
    source: 'combat',
    matchId: 'match-001',
    createdAt: '2026-04-17T00:00:00.000Z',
    status: 'queued',
    ...overrides,
  };
}

// =============================================================================
// Tests
// =============================================================================

describe('Post-battle review panels', () => {
  it('PostBattleHeader renders the player-perspective outcome', () => {
    render(
      <PostBattleHeader outcome={makeOutcome()} contractName="Test Contract" />,
    );
    expect(screen.getByTestId('post-battle-outcome')).toHaveTextContent(
      'VICTORY',
    );
    expect(screen.getByTestId('post-battle-end-reason')).toHaveTextContent(
      'Objective complete',
    );
    expect(screen.getByTestId('post-battle-contract-name')).toHaveTextContent(
      'Test Contract',
    );
  });

  it('CasualtyPanel renders one row per damaged player unit', () => {
    render(<CasualtyPanel outcome={makeOutcome()} />);
    expect(
      screen.getByTestId('casualty-row-unit-player-1'),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('casualty-status-unit-player-1'),
    ).toHaveTextContent('Damaged');
    expect(
      screen.getByTestId('casualty-components-unit-player-1'),
    ).toHaveTextContent('Medium Laser');
  });

  it('CasualtyPanel names the unit, with its pilot below', () => {
    const outcome = makeOutcome();
    const row = () => screen.getByTestId('casualty-row-unit-player-1');
    const { rerender } = render(
      <CasualtyPanel
        outcome={outcome}
        unitNames={{ 'unit-player-1': 'Ares ARS-V1 Zeus' }}
        pilotNames={{ 'unit-player-1': 'Major Test' }}
      />,
    );
    expect(row()).toHaveTextContent(/^Ares ARS-V1 ZeusMajor Test/);
    // A unit without a pilot, and one the roster no longer has.
    rerender(
      <CasualtyPanel
        outcome={outcome}
        unitNames={{ 'unit-player-1': 'Ares ARS-V1 Zeus' }}
      />,
    );
    expect(row()).toHaveTextContent(/^Ares ARS-V1 ZeusDamaged/);
    const recorded = outcome.report.units[0].designation;
    rerender(
      <CasualtyPanel
        outcome={outcome}
        pilotNames={{ 'unit-player-1': recorded }}
      />,
    );
    expect(row().textContent?.split(recorded)).toHaveLength(2);
  });

  it('CasualtyPanel names a unit the roster does not have by its design', () => {
    const { report } = makeOutcome();
    const units = [
      { id: 'unit-player-1', name: 'Ari Voss', unitRef: 'atlas-as7-d' },
    ];
    render(
      <CasualtyPanel
        outcome={makeOutcome({
          report: {
            ...report,
            units: [{ ...report.units[0], designation: 'Ari Voss' }],
            log: [{ type: 'game_created', payload: { units } }] as never,
          },
        })}
        pilotNames={{ 'unit-player-1': 'Ari Voss' }}
      />,
    );
    // The pilot stands in the name, so not once more below it.
    expect(screen.getByTestId('casualty-row-unit-player-1')).toHaveTextContent(
      /^Atlas AS7-D \(Ari Voss\)Damaged/,
    );
  });

  it('CasualtyPanel shows empty state when no units took damage', () => {
    const outcome = makeOutcome({
      unitDeltas: [
        {
          unitId: 'unit-player-1',
          side: GameSide.Player,
          destroyed: false,
          finalStatus: UnitFinalStatus.Intact,
          armorRemaining: {},
          internalsRemaining: {},
          destroyedLocations: [],
          destroyedComponents: [],
          heatEnd: 0,
          ammoRemaining: {},
          pilotState: {
            conscious: true,
            wounds: 0,
            killed: false,
            finalStatus: PilotFinalStatus.Active,
          },
        },
      ],
    });
    render(<CasualtyPanel outcome={outcome} />);
    expect(screen.getByTestId('casualty-empty')).toBeInTheDocument();
  });

  it('CasualtyPanel lists an undamaged unit that ejected or retreated, with how it left', () => {
    const intact = (unitId: string, exitReason: 'ejected' | 'retreated') => ({
      unitId,
      side: GameSide.Player,
      destroyed: false,
      exitReason,
      finalStatus: UnitFinalStatus.Intact,
      armorRemaining: {},
      internalsRemaining: {},
      destroyedLocations: [],
      destroyedComponents: [],
      heatEnd: 0,
      ammoRemaining: {},
      pilotState: {
        conscious: true,
        wounds: 0,
        killed: false,
        finalStatus: PilotFinalStatus.Active,
      },
    });
    render(
      <CasualtyPanel
        outcome={makeOutcome({
          unitDeltas: [
            intact('unit-player-1', 'ejected'),
            intact('unit-player-2', 'retreated'),
          ],
        })}
      />,
    );
    expect(screen.getByTestId('casualty-exit-unit-player-1')).toHaveTextContent(
      'Ejected',
    );
    expect(screen.getByTestId('casualty-exit-unit-player-2')).toHaveTextContent(
      'Retreated',
    );
    const icon = (testId: string) =>
      screen.getByTestId(testId).querySelector('[data-icon-name]');
    expect(icon('casualty-exit-unit-player-1')).toHaveAttribute(
      'data-icon-name',
      'ejected',
    );
    expect(icon('casualty-exit-unit-player-2')).toHaveAttribute(
      'data-icon-name',
      'sign-out',
    );
    expect(icon('casualty-status-unit-player-1')).toHaveAttribute(
      'data-icon-name',
      'check-circle',
    );
  });

  it('PilotXpPanel renders pilot status and an XP estimate', () => {
    render(
      <PilotXpPanel
        outcome={makeOutcome()}
        pilotNames={{ 'unit-player-1': 'Major Test' }}
      />,
    );
    expect(screen.getByTestId('pilot-row-unit-player-1')).toHaveTextContent(
      'Major Test',
    );
    expect(screen.getByTestId('pilot-status-unit-player-1')).toHaveTextContent(
      'Wounded',
    );
    // 1 scenario + 1 kill (player won) = 2.
    expect(screen.getByTestId('pilot-row-unit-player-1')).toHaveTextContent(
      '+2',
    );
  });

  it('PilotXpPanel lists the rest of a crew with their own hits and XP', () => {
    const outcome = makeOutcome();
    const { kills } = outcome.report.units.find(
      ({ unitId }) => unitId === 'unit-player-1',
    )!;
    expect(kills).toBeGreaterThan(0);
    render(
      <PilotXpPanel
        outcome={outcome}
        crews={{
          'unit-player-1': {
            rosterUnitId: 'ares',
            unitName: 'Battle Ares',
            pilotSeat: 'Pilot',
            others: [
              {
                name: 'Gil Gunner',
                seat: 'Gunner',
                state: {
                  conscious: false,
                  wounds: 6,
                  killed: true,
                  finalStatus: PilotFinalStatus.KIA,
                },
                careerKills: 0,
              },
            ],
          },
        }}
        options={{
          ...createDefaultCampaignOptions(),
          scenarioXP: 5,
          killXPAward: 2,
          killsForXP: 1,
        }}
      />,
    );
    expect(screen.getByTestId('pilot-row-unit-player-1')).toHaveTextContent(
      'Pilot · Battle Ares',
    );
    const gunner = screen.getByTestId('pilot-row-unit-player-1-1');
    expect(gunner).toHaveTextContent('Gil GunnerGunner · Battle Ares6/6');
    // The dead get the XP for the kills alone.
    expect(gunner).toHaveTextContent(`+${2 * kills}`);
    expect(
      screen.getByTestId('pilot-wound-tracker-unit-player-1'),
    ).toHaveAccessibleName('Wounds taken: 1 of 6');
  });

  it('PilotXpPanel previews the XP the campaign options give', () => {
    render(
      <PilotXpPanel
        outcome={makeOutcome()}
        options={{
          ...createDefaultCampaignOptions(),
          scenarioXP: 3,
          killXPAward: 1,
          killsForXP: 2,
        }}
      />,
    );
    // 3 for the scenario; 1 kill is below the 2 needed for kill XP.
    expect(screen.getByTestId('pilot-row-unit-player-1')).toHaveTextContent(
      'XP Gain: +3',
    );
  });

  it('SalvagePanel shows totals and candidates when populated', () => {
    render(<SalvagePanel report={makeSalvageReport()} />);
    expect(screen.getByTestId('salvage-totals')).toBeInTheDocument();
    expect(screen.getByTestId('salvage-total-mercenary')).toHaveTextContent(
      '200,000 C-bills',
    );
    expect(screen.getByTestId('salvage-candidate-enemy-1')).toHaveTextContent(
      'Locust LCT-1V',
    );
  });

  it('SalvagePanel shows empty state when report has no candidates', () => {
    render(<SalvagePanel report={makeSalvageReport(true)} />);
    expect(screen.getByTestId('salvage-empty')).toBeInTheDocument();
  });

  it('SalvagePanel shows empty state when report is null', () => {
    render(<SalvagePanel report={null} />);
    expect(screen.getByTestId('salvage-empty')).toHaveTextContent(
      'No salvage figures are available for this battle.',
    );
  });

  it('ContractPanel hides entirely when outcome has no contractId', () => {
    const { container } = render(
      <ContractPanel outcome={makeOutcome({ contractId: null })} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('ContractPanel shows the contract name and the status it is given', () => {
    render(
      <ContractPanel
        outcome={makeOutcome()}
        contractStatus={MissionStatus.SUCCESS}
        contractName="Wolf Hunt"
      />,
    );
    expect(screen.getByTestId('contract-name')).toHaveTextContent('Wolf Hunt');
    expect(screen.getByTestId('contract-status')).toHaveTextContent(
      'Completed',
    );
  });

  it('ContractPanel names the employer’s units lost and what they cost', () => {
    const { rerender } = render(<ContractPanel outcome={makeOutcome()} />);
    expect(screen.queryByTestId('contract-allies-lost')).toBeNull();
    rerender(
      <ContractPanel
        outcome={makeOutcome()}
        alliesLost={['Griffin GRF-1N', 'Trebuchet TBT-5N']}
      />,
    );
    expect(screen.getByTestId('contract-allies-lost')).toHaveTextContent(
      'Employer’s Units LostGriffin GRF-1N, Trebuchet TBT-5NContract score −2',
    );
  });

  it('RepairPreviewPanel shows total hours and group rows', () => {
    const tickets = [
      makeRepairTicket({ ticketId: 't1', kind: 'armor', expectedHours: 4 }),
      makeRepairTicket({ ticketId: 't2', kind: 'armor', expectedHours: 3 }),
      makeRepairTicket({ ticketId: 't3', kind: 'component', expectedHours: 8 }),
    ];
    render(<RepairPreviewPanel tickets={tickets} />);
    expect(screen.getByTestId('repair-ticket-count')).toHaveTextContent('3');
    expect(screen.getByTestId('repair-total-hours')).toHaveTextContent('15');
    expect(screen.getByTestId('repair-group-armor')).toBeInTheDocument();
    expect(screen.getByTestId('repair-group-component')).toBeInTheDocument();
  });

  it('RepairPreviewPanel shows empty state when no tickets queued', () => {
    render(<RepairPreviewPanel tickets={[]} />);
    expect(screen.getByTestId('repair-empty')).toBeInTheDocument();
  });

  it('says there are no repair figures instead of claiming there is no work', () => {
    render(<PostBattleReviewScreen outcome={makeOutcome()} />);
    expect(screen.getByTestId('repair-empty')).toHaveTextContent(
      'No repair figures are available for this battle.',
    );
  });

  it('shows no id where a name is missing, and no code words', () => {
    const outcome = makeOutcome();
    const report = makeSalvageReport();
    const { container } = render(
      <PostBattleReviewScreen
        outcome={{
          ...outcome,
          unitDeltas: [
            { ...outcome.unitDeltas[0], destroyedLocations: ['left_arm'] },
          ],
        }}
        salvageReport={{
          ...report,
          candidates: [
            { ...report.candidates[0], disposition: 'auction-mercenary' },
          ],
        }}
      />,
    );
    expect(container).toHaveTextContent('Pilot of Atlas AS7-D');
    expect(container).toHaveTextContent('Destroyed Locations: Left Arm');
    expect(container).toHaveTextContent('Your Company (Auction)');
    expect(container).not.toHaveTextContent(
      /match-001|contract-1|unit-player-1|ac20-bin|left_arm|auction-/,
    );
  });

  it('tells the losing player that they conceded, as the victory screen does', () => {
    const outcome = makeOutcome({ endReason: CombatEndReason.Concede });
    render(
      <PostBattleHeader
        outcome={{
          ...outcome,
          report: { ...outcome.report, winner: GameSide.Opponent },
        }}
      />,
    );
    expect(screen.getByTestId('post-battle-end-reason')).toHaveTextContent(
      'You conceded',
    );
  });

  it('says why Apply Outcome is off once it is done', () => {
    render(<PostBattleReviewScreen outcome={makeOutcome()} applyDisabled />);
    expect(screen.getByTestId('apply-outcome-cta')).toHaveAccessibleDescription(
      'This outcome is already part of the campaign.',
    );
  });

  it('PostBattleReviewScreen fires onApply when CTA is clicked', () => {
    const onApply = jest.fn();
    render(
      <PostBattleReviewScreen
        outcome={makeOutcome()}
        salvageReport={makeSalvageReport()}
        repairTickets={[makeRepairTicket()]}
        contractName="Wolf Hunt"
        onApply={onApply}
      />,
    );
    fireEvent.click(screen.getByTestId('apply-outcome-cta'));
    expect(onApply).toHaveBeenCalledTimes(1);
  });

  // Task 2.4: end-reason label derivation. Verifies every CombatEndReason
  // enum value flows through PostBattleHeader to the expected human-
  // readable string so the spec's "all required sections" scenario stays
  // legible regardless of how the engine ended.
  it.each([
    [CombatEndReason.Destruction, 'Last side standing'],
    [CombatEndReason.Concede, 'Opponent conceded'],
    [CombatEndReason.TurnLimit, 'Turn limit reached'],
    [CombatEndReason.ObjectiveMet, 'Objective complete'],
    [CombatEndReason.Withdrawal, 'Withdrawal'],
    [CombatEndReason.Aborted, 'Battle Aborted'],
  ])(
    'PostBattleHeader maps %s to its human-readable label',
    (reason, label) => {
      render(<PostBattleHeader outcome={makeOutcome({ endReason: reason })} />);
      expect(screen.getByTestId('post-battle-end-reason')).toHaveTextContent(
        label,
      );
    },
  );

  it('PostBattleHeader tells the loser their side has no units left', () => {
    render(
      <PostBattleHeader
        outcome={makeOutcome({ endReason: CombatEndReason.Destruction })}
        playerSide={GameSide.Opponent}
      />,
    );
    expect(screen.getByTestId('post-battle-end-reason')).toHaveTextContent(
      'Your side has no units left',
    );
  });

  // Task 3.5: ammo bins remaining are surfaced on each casualty row so the
  // player can spot units that ran dry mid-battle.
  it('CasualtyPanel surfaces ammo bins remaining for damaged units', () => {
    render(<CasualtyPanel outcome={makeOutcome()} />);
    expect(screen.getByTestId('casualty-ammo-unit-player-1')).toHaveTextContent(
      'Ammo Left: 4 shots in 1 bin',
    );
  });

  // Task 4.4: six-slot wound tracker with filled/empty dots.
  it('PilotXpPanel renders a six-dot wound tracker with the correct fills', () => {
    render(<PilotXpPanel outcome={makeOutcome()} />);
    const tracker = screen.getByTestId('pilot-wound-tracker-unit-player-1');
    expect(tracker).toBeInTheDocument();
    // Fixture pilot has 1 wound → 1 filled dot, 5 empty.
    const dots = Array.from({ length: 6 }, (_, i) =>
      screen.getByTestId(`pilot-wound-dot-unit-player-1-${i}`),
    );
    expect(dots[0]).toHaveAttribute('data-filled', 'true');
    expect(dots[1]).toHaveAttribute('data-filled', 'false');
    expect(dots[5]).toHaveAttribute('data-filled', 'false');
  });

  // A killed pilot gets the XP for kills only.
  it('PilotXpPanel shows a KIA pilot the kill XP only', () => {
    const outcome = makeOutcome({
      unitDeltas: [
        {
          unitId: 'unit-player-1',
          side: GameSide.Player,
          destroyed: true,
          finalStatus: UnitFinalStatus.Destroyed,
          armorRemaining: {},
          internalsRemaining: {},
          destroyedLocations: ['CT'],
          destroyedComponents: [],
          heatEnd: 0,
          ammoRemaining: {},
          pilotState: {
            conscious: false,
            wounds: 6,
            killed: true,
            finalStatus: PilotFinalStatus.KIA,
          },
        },
      ],
    });
    render(<PilotXpPanel outcome={outcome} />);
    expect(screen.getByTestId('pilot-status-unit-player-1')).toHaveTextContent(
      'KIA',
    );
    expect(
      screen.getByTestId('pilot-kia-notice-unit-player-1'),
    ).toBeInTheDocument();
    // The fixture report has 1 kill on a won battle: 1 kill XP, no scenario XP.
    expect(screen.getByTestId('pilot-row-unit-player-1')).toHaveTextContent(
      'XP Gain: +1',
    );
  });

  // Task 11.6: integration smoke — full review screen renders all panels
  // when given a populated outcome + salvage + repair fixture.
  it('PostBattleReviewScreen renders all six required panel surfaces', () => {
    render(
      <PostBattleReviewScreen
        outcome={makeOutcome()}
        salvageReport={makeSalvageReport()}
        repairTickets={[makeRepairTicket()]}
        contractName="Wolf Hunt"
      />,
    );
    expect(screen.getByTestId('post-battle-review-screen')).toBeInTheDocument();
    expect(screen.getByTestId('post-battle-header')).toBeInTheDocument();
    expect(screen.getByTestId('casualty-panel')).toBeInTheDocument();
    expect(screen.getByTestId('pilot-xp-panel')).toBeInTheDocument();
    expect(screen.getByTestId('salvage-panel')).toBeInTheDocument();
    expect(screen.getByTestId('contract-panel')).toBeInTheDocument();
    expect(screen.getByTestId('repair-preview-panel')).toBeInTheDocument();
  });

  it('PostBattleReviewScreen previews XP from the campaign options it is given', () => {
    render(
      <PostBattleReviewScreen
        outcome={makeOutcome()}
        campaignOptions={{
          ...createDefaultCampaignOptions(),
          scenarioXP: 3,
          killXPAward: 1,
          killsForXP: 1,
        }}
      />,
    );
    expect(screen.getByTestId('pilot-row-unit-player-1')).toHaveTextContent(
      'XP Gain: +4',
    );
  });

  // Task 11.7 (partial): a11y — wound tracker provides a non-visual
  // alternative via `aria-label`. Full screen-reader audit is deferred.
  it('PilotXpPanel wound tracker exposes an aria-label for screenreaders', () => {
    render(<PilotXpPanel outcome={makeOutcome()} />);
    const tracker = screen.getByTestId('pilot-wound-tracker-unit-player-1');
    expect(tracker).toHaveAttribute('aria-label', 'Wounds taken: 1 of 6');
  });

  // Spec scenario: Standalone skirmish (contractId = null) hides the
  // contract panel AND keeps the salvage panel rendering its empty state.
  it('PostBattleReviewScreen hides ContractPanel for standalone skirmishes', () => {
    render(
      <PostBattleReviewScreen
        outcome={makeOutcome({ contractId: null })}
        salvageReport={makeSalvageReport(true)}
        repairTickets={[]}
      />,
    );
    expect(screen.queryByTestId('contract-panel')).not.toBeInTheDocument();
    expect(screen.getByTestId('salvage-empty')).toBeInTheDocument();
  });
});
