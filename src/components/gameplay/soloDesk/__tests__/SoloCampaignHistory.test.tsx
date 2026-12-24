/**
 * Mission history reads saved reports as plain language: counts agree with
 * their nouns, saved codes become labels, and a zero recovered value is
 * explained only when the wreck was destroyed.
 */
import { render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import type {
  ISalvageCandidate,
  ISalvageReport,
} from '@/types/campaign/Salvage';
import type { SerializedCampaignRosterMissionRecord } from '@/types/campaign/SerializedCampaign';
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';
import type { SoloSettlementReceipt } from '@/types/campaign/SoloSettlement';
import type { IHouseRuleReview } from '@/utils/gameplay/houseRules';

import { DamageLevel } from '@/types/campaign/Salvage';

import { SoloCampaignHistory } from '../SoloCampaignHistory';

function mission(
  id: string,
  turnsPlayed: number | undefined,
  result: SerializedCampaignRosterMissionRecord['result'] = 'victory',
): SerializedCampaignRosterMissionRecord {
  return {
    id,
    missionNumber: 1,
    name: 'Mission ' + id,
    result,
    gameSessionId: 'match-' + id,
    campaignId: 'c-1',
    deployedUnitIds: [],
    turnsPlayed,
  };
}

function receipt(matchId: string): SoloSettlementReceipt {
  return {
    campaignId: 'c-1',
    matchId,
    appliedAt: '3025-02-01T00:00:00.000Z',
    result: 'victory',
    payment: 100_000,
    salvageValue: 0,
    repairTickets: 0,
    pilotIds: [],
    unitIds: [],
  };
}

function candidate(extra: Partial<ISalvageCandidate>): ISalvageCandidate {
  return {
    source: 'unit',
    unitId: 'u-enemy',
    designation: 'Locust LCT-1V',
    destroyedFromBattle: 'match-a',
    finalStatus: 'destroyed',
    damageLevel: DamageLevel.Destroyed,
    originalValue: 1_000_000,
    recoveredValue: 0,
    recoveryPercentage: 0,
    repairCostEstimate: 0,
    disposition: 'mercenary',
    status: 'awarded',
    ...extra,
  };
}

function report(
  matchId: string,
  candidates: readonly ISalvageCandidate[],
): ISalvageReport {
  return {
    matchId,
    contractId: null,
    candidates,
    totalValueEmployer: 0,
    totalValueMercenary: 0,
    hostileTerritoryPenalty: 0,
  };
}

function desk(
  missions: readonly SerializedCampaignRosterMissionRecord[],
  salvage: Record<string, ISalvageReport>,
): ISoloOperationDesk {
  return {
    campaignId: 'c-1',
    name: 'Iron Watch',
    currentDate: '3025-02-02T00:00:00.000Z',
    balance: 0,
    head: { kind: 'snapshot', version: 1 },
    rules: {} as IHouseRuleReview,
    offers: [],
    operation: null,
    units: [],
    pilots: [],
    forces: [],
    missions,
    repairs: [],
    transactions: [],
    salvage,
    receipts: missions.map((m) => receipt('match-' + m.id)),
  };
}

function missionRow(name: string): HTMLElement {
  const heading = screen.getByRole('heading', { name, level: 3 });
  return heading.closest('li') as HTMLElement;
}

describe('SoloCampaignHistory', () => {
  it('agrees salvage counts with their nouns', () => {
    render(
      <SoloCampaignHistory
        busy={false}
        onOpen={() => undefined}
        desk={desk([mission('a', 1), mission('b', 3)], {
          'match-a': report('match-a', [candidate({})]),
          'match-b': report('match-b', [
            candidate({ unitId: 'u-1' }),
            candidate({ unitId: 'u-2' }),
          ]),
        })}
      />,
    );
    const one = missionRow('Mission a');
    expect(within(one).getByText('Salvage · 1 item')).toBeInTheDocument();
    const two = missionRow('Mission b');
    expect(within(two).getByText('Salvage · 2 items')).toBeInTheDocument();
  });

  it('reads the recorded turn as the turn the battle ended on', () => {
    // Settlement records the report's turn number: a two-turn battle that
    // stops when turn 3 begins records 3, as the battle review shows it.
    render(
      <SoloCampaignHistory
        busy={false}
        onOpen={() => undefined}
        desk={desk([mission('a', 3, 'draw'), mission('b', 1)], {})}
      />,
    );
    const draw = missionRow('Mission a');
    expect(draw).toHaveTextContent(/^Draw Mission a Ended on turn 3(?!\d)/);
    expect(draw).not.toHaveTextContent(/\d turns?\b/);
    const first = missionRow('Mission b');
    expect(first).toHaveTextContent(/^Victory Mission b Ended on turn 1(?!\d)/);
    expect(
      within(first).getByRole('button', { name: 'Replay Mission b' }),
    ).toBeEnabled();
  });

  it('labels saved status and share codes instead of showing them raw', () => {
    render(
      <SoloCampaignHistory
        busy={false}
        onOpen={() => undefined}
        desk={desk([mission('a', 2)], {
          'match-a': report('match-a', [
            candidate({
              finalStatus: 'crippled',
              damageLevel: DamageLevel.Heavy,
              recoveredValue: 250_000,
              recoveryPercentage: 0.25,
              disposition: 'auction-employer',
            }),
          ]),
        })}
      />,
    );
    const item = within(missionRow('Mission a')).getByRole('listitem');
    expect(item).toHaveTextContent('Crippled');
    expect(
      within(item).getByTitle('Crippled').querySelector('[data-icon-name]'),
    ).toHaveAttribute('data-icon-name', 'crippled');
    expect(item).toHaveTextContent('Employer share (auction)');
    expect(item).not.toHaveTextContent('auction-employer');
    expect(item).not.toHaveTextContent('crippled');
    expect(item).not.toHaveTextContent(/no recoverable value/i);
  });

  it('explains a zero value only for a wreck destroyed beyond recovery', () => {
    render(
      <SoloCampaignHistory
        busy={false}
        onOpen={() => undefined}
        desk={desk([mission('a', 2)], {
          'match-a': report('match-a', [
            candidate({ unitId: 'u-wreck' }),
            candidate({
              unitId: 'u-free',
              finalStatus: 'intact',
              damageLevel: DamageLevel.Intact,
              originalValue: 0,
              recoveryPercentage: 1,
            }),
          ]),
        })}
      />,
    );
    const [wreck, free] = within(missionRow('Mission a')).getAllByRole(
      'listitem',
    );
    expect(wreck).toHaveTextContent('Destroyed');
    expect(wreck).toHaveTextContent('Company share');
    expect(wreck).toHaveTextContent(
      'No recoverable value: destroyed beyond salvage',
    );
    expect(free).toHaveTextContent('Intact');
    expect(
      within(free).getByTitle('Intact').querySelector('[data-icon-name]'),
    ).toHaveAttribute('data-icon-name', 'check-circle');
    expect(free).not.toHaveTextContent(/no recoverable value/i);
  });

  it('keeps an older report readable when it carries unknown or missing codes', () => {
    const legacy = {
      ...candidate({}),
      finalStatus: 'vaporised',
      disposition: undefined,
      damageLevel: undefined,
    } as unknown as ISalvageCandidate;
    render(
      <SoloCampaignHistory
        busy={false}
        onOpen={() => undefined}
        desk={desk([mission('a', undefined)], {
          'match-a': report('match-a', [legacy]),
        })}
      />,
    );
    const row = missionRow('Mission a');
    expect(row).toHaveTextContent(/^Victory Mission a/);
    expect(row).not.toHaveTextContent('turn');
    const item = within(row).getByRole('listitem');
    expect(item).toHaveTextContent('Locust LCT-1V · vaporised');
    expect(item).not.toHaveTextContent('undefined');
    expect(item).not.toHaveTextContent(/no recoverable value/i);
  });
});
