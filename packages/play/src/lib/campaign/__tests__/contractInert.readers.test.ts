/**
 * S1b inert contracts (matrix row K): a contract this build cannot process
 * (rules above the READER level, or an unreadable version) is carried, shown,
 * and never acted on. Every reader asks ONE predicate, `isContractInert`.
 */
import * as fs from 'fs';
import * as path from 'path';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContract } from '@/types/campaign/Mission';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { selectActiveContracts } from '@/lib/campaign/campaignCommandSelectors';
import { createCampaign } from '@/types/campaign/Campaign';
import { LIFECYCLE_RULES_READER_MAX } from '@/types/campaign/ContractLifecycleRules';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { createPaymentTerms } from '@/types/campaign/PaymentTerms';
import {
  CombatEndReason,
  COMBAT_OUTCOME_VERSION,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import {
  locateAll,
  srcPath,
} from '../../../../../../scripts/lib/package-roots.cjs';
import { acceptContract } from '../contractMarket';
import { processContracts } from '../contractProcessing';
import { contractProcessor } from '../processors/contractProcessor';
import { applyContractDelta } from '../processors/postBattleProcessor.helpers';
import { applySalvage } from '../processors/salvageProcessor';

function contractWith(
  lifecycleRulesVersion: unknown,
  status = MissionStatus.ACTIVE,
): IContract {
  const base = createContract({
    id: 'contract-1',
    name: 'Inert Test',
    employerId: 'davion',
    targetId: 'liao',
    status,
    endDate: '3025-06-14',
    salvageRights: 'Integrated',
    paymentTerms: createPaymentTerms({
      basePayment: new Money(400),
      failurePayment: new Money(50),
      successPayment: new Money(600),
    }),
  });
  return lifecycleRulesVersion === undefined
    ? base
    : ({ ...base, lifecycleRulesVersion } as IContract);
}

function campaignFor(contract: IContract): ICampaign {
  return {
    ...createCampaign('Inert tests', 'mercenary', { startingFunds: 0 }),
    currentDate: new Date('3025-06-15T00:00:00Z'),
    missions: new Map([[contract.id, contract]]),
  };
}

function outcome(): ICombatOutcome {
  return {
    version: COMBAT_OUTCOME_VERSION,
    matchId: 'match-1',
    contractId: 'contract-1',
    scenarioId: null,
    endReason: CombatEndReason.Destruction,
    report: {
      version: 1,
      matchId: 'match-1',
      winner: GameSide.Player,
      reason: 'destruction',
      turnCount: 5,
      units: [],
      mvpUnitId: null,
      log: [],
    },
    unitDeltas: [],
    capturedAt: '3025-06-15T12:00:00Z',
  };
}

// Newer rules and an unreadable value are inert; absent and 1 are not.
const INERT = [
  ['newer rules', LIFECYCLE_RULES_READER_MAX + 1],
  ['a far-future version', 9],
  ['an unreadable string', 'two'],
  ['an unreadable zero', 0],
] as const;
const LEGACY = [
  ['absent', undefined],
  ['explicit 1', 1],
] as const;

describe.each(INERT)('an inert contract: %s', (_label, version) => {
  it('is not expired by the day pipeline (no status change, no event)', () => {
    const contract = contractWith(version);
    const campaign = campaignFor(contract);
    const result = processContracts(campaign);
    expect(result.events).toEqual([]);
    expect(result.missions.get('contract-1')).toBe(contract);
    const processed = contractProcessor.process(campaign, campaign.currentDate);
    expect(processed.events).toEqual([]);
    expect(processed.campaign?.missions.get('contract-1')).toBe(contract);
  });

  it('is not closed or paid from the fulfilled queue', () => {
    const contract = contractWith(version);
    const campaign = {
      ...campaignFor(contract),
      currentDate: new Date('3025-01-01T00:00:00Z'),
      pendingFulfilledContractIds: ['contract-1'],
    } as ICampaign;
    const processed = contractProcessor.process(campaign, campaign.currentDate);
    expect(processed.events).toEqual([]);
    expect(processed.campaign?.finances.balance.amount).toBe(
      campaign.finances.balance.amount,
    );
    expect(processed.campaign?.missions.get('contract-1')).toBe(contract);
  });

  it('takes no battle effect: applyContractDelta leaves it alone', () => {
    const contract = contractWith(version);
    const campaign = campaignFor(contract);
    const missions = new Map(campaign.missions);
    expect(applyContractDelta(campaign, missions, outcome())).toBeNull();
    expect(missions.get('contract-1')).toBe(contract);
  });

  it('is skipped by salvage allocation', () => {
    const campaign = campaignFor(contractWith(version));
    const result = applySalvage(outcome(), campaign);
    expect(result.summary.allocationCreated).toBe(false);
    expect(result.summary.skippedReason).toBe('inert-contract');
    expect(result.campaign.salvageAllocations ?? {}).toEqual({});
  });

  it('is not an active contract for scenario generation, morale or the dashboard', () => {
    const campaign = {
      ...campaignFor(contractWith(version)),
      currentDate: new Date('3025-01-01T00:00:00Z'),
    };
    expect(selectActiveContracts(campaign)).toEqual([]);
  });

  it('cannot be accepted from the market', () => {
    const offer = contractWith(version, MissionStatus.PENDING);
    const campaign = { ...campaignFor(offer), missions: new Map() };
    expect(() => acceptContract(campaign, offer)).toThrow(/inert|newer/i);
  });
});

describe.each(LEGACY)('control, a legacy contract: %s', (_label, version) => {
  it('is still expired, battle-effected and listed active', () => {
    const contract = contractWith(version);
    const campaign = campaignFor(contract);
    expect(processContracts(campaign).events).toHaveLength(1);
    expect(
      applyContractDelta(campaign, new Map(campaign.missions), outcome()),
    ).not.toBeNull();
    expect(
      selectActiveContracts({
        ...campaign,
        currentDate: new Date('3025-01-01T00:00:00Z'),
      }),
    ).toHaveLength(1);
    const offer = contractWith(version, MissionStatus.PENDING);
    expect(() =>
      acceptContract({ ...campaign, missions: new Map() }, offer),
    ).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// Census: every non-test source file that reads contracts by `isContract(` or
// by `MissionStatus.ACTIVE` either asks the predicate or is listed here with
// the reason it does not act on a contract.
// ---------------------------------------------------------------------------
const ALLOWED: Record<string, string> = {
  'types/campaign/Mission.ts': 'defines isContract',
  'types/campaign/Campaign.ts':
    'generic status filter (getMissionsByStatus); no caller acts on a contract through it',
  'types/campaign/enums/MissionStatus.ts': 'defines the status machine',
  'types/campaign/IDailyBattleAuditEntry.ts':
    'read-only audit of status transitions; never writes',
  'lib/campaign/persistence/missionSerialization.ts':
    'carries the contract through load/save unchanged (S1 opaque handling)',
  'lib/campaign/contracts/contractCompletion.ts':
    'pure owner with its own lifecycle policy',
  'lib/campaign/contracts/advanceContract.ts':
    'one contract of the day step; contractProcessor asks the predicate first',
  'lib/campaign/contracts/contractArrival.ts':
    'asks the rules owner, which knows no rule of a newer contract',
  'lib/campaign/contracts/journeyPay.ts':
    'plans the way to an offer as if it were signed; writes only the money of one just accepted',
  'lib/starmap/starmapTravelPreview.ts':
    'warns about leaving a contract; asks the rules owner; never writes',
  'lib/campaign/authority/signedContractBody.ts':
    'signs an accepted offer; the accept command refuses an inert one, and co-op refuses a campaign that holds one',
  'lib/campaign/encounter/battleOpponents.ts':
    'names the enemy of a mission its caller already launches; never writes',
  'lib/campaign/encounter/missionArrivals.ts':
    'when the units of a battle its caller launches arrive; never writes',
  'lib/campaign/contracts/interception.ts':
    'adds a battle beside one its caller launches; openBattles offers none of an inert contract',
  'lib/campaign/fastForward/fastForwardCombatRunner.ts':
    'reads the site of a battle the day offered; scenario generation offers only for selectActiveContracts',
  'lib/campaign/fastForward/fastForwardFixture.ts': 'test fixture builder',
  'stores/campaign/contractBattleActions.ts':
    'asks interdictionForces, which offers only for selectActiveContracts',
  'stores/campaign/rentFacilitiesAction.ts':
    'asks rentFacilities, which rents only for selectActiveContracts',
  'components/gameplay/post-battle/ContractPanel.tsx':
    'shows a badge for a status its caller read; never writes',
  'pages-modules/gameplay/campaigns/missionLaunchPage.launch.ts':
    'asks the rules owner, which knows no rule of a newer contract',
  'pages-modules/gameplay/campaigns/missionLaunchPage.coop.ts':
    'finds the recorded encounter a guest opens; the host launched it; never writes',
  'pages-modules/gameplay/campaigns/missionContractDisplay.ts':
    'finds the contract that offers a battle, for the words on the page; never writes',
  'lib/multiplayer/server/coopMissionAdmission.ts':
    'only refuses a battle already decided or waiting; openBattles offers none of an inert contract',
  'pages/gameplay/games/[id]/review.tsx':
    'asks the rules owner, which knows no rule of a newer contract',
};

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
      walk(full, out);
    } else if (
      /\.(ts|tsx)$/.test(entry.name) &&
      !/\.(test|spec)\.(ts|tsx)$/.test(entry.name) &&
      !entry.name.endsWith('.test-helpers.ts')
    ) {
      out.push(full);
    }
  }
  return out;
}

describe('one predicate owner (census)', () => {
  const root = process.cwd();
  const files = locateAll(root, 'src').flatMap((dir) =>
    walk(path.join(root, dir)),
  );
  /** A file by its path under whichever source root holds it. */
  const nameOf = (file: string): string =>
    srcPath(path.relative(root, file).split(path.sep).join('/')).slice(
      'src/'.length,
    );

  it('every contract reader asks isContractInert or is allow-listed with a reason', () => {
    const offenders: string[] = [];
    for (const file of files) {
      const rel = nameOf(file);
      const text = fs.readFileSync(file, 'utf8');
      if (!/isContract\(|MissionStatus\.ACTIVE/.test(text)) continue;
      if (/isContractInert|contractInertReason/.test(text)) continue;
      if (rel in ALLOWED) continue;
      offenders.push(rel);
    }
    expect(offenders).toEqual([]);
  });

  it('no file outside the owner compares the version against the reader level itself', () => {
    const offenders: string[] = [];
    for (const file of files) {
      const rel = nameOf(file);
      if (rel === 'types/campaign/ContractLifecycleRules.ts') continue;
      const text = fs.readFileSync(file, 'utf8');
      if (/LIFECYCLE_RULES_READER_MAX\s*[<>=]/.test(text)) offenders.push(rel);
      if (/>\s*LIFECYCLE_RULES_READER_MAX/.test(text)) offenders.push(rel);
    }
    expect(offenders).toEqual([]);
  });

  it('no file outside the owners decides inertness from a raw scan or the reader level', () => {
    // Callers holding a body ask `bodyHoldsInertContract`; callers holding a
    // contract ask `isContractInert`. A second copy of the rule (AGENTS.md
    // invariant 1) shows up as one of these. The two helper names match
    // anywhere, imports included, so an aliased import still trips it.
    const OWNERS = new Set([
      'types/campaign/ContractLifecycleRules.ts',
      'lib/campaign/persistence/lifecycleReaderGate.ts',
    ]);
    const offenders: string[] = [];
    for (const file of files) {
      const rel = nameOf(file);
      if (OWNERS.has(rel)) continue;
      const text = fs.readFileSync(file, 'utf8');
      if (
        /\bexceedsReaderLevel\b/.test(text) ||
        /\bscanLifecycleRequirement\b/.test(text) ||
        /\bscan\.unreadable\b/.test(text)
      ) {
        offenders.push(rel);
      }
    }
    expect(offenders).toEqual([]);
  });
});
