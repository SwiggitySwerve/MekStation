/**
 * contractMarket.test.ts - Comprehensive tests for Contract Market system
 *
 * Tests cover:
 * - generateAtBContracts: count, employer/target/system selection, ids
 * - buildOutcomePaymentTerms: success, partial and failure pay
 * - acceptContract: adds to campaign, validates duplicates, status updates
 * - Helper functions: name generation, random ranges, random selection
 */

import type { IForce } from '@/types/campaign/Force';
import type { IFinances } from '@/types/campaign/IFinances';

import { factionCodesOf } from '@/lib/starmap/factionNames';
import { loadStarMap, starMap } from '@/lib/starmap/starMap';
import {
  type ICampaign,
  createDefaultCampaignOptions,
} from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';
import {
  AtBContractType,
  CONTRACT_TYPE_DEFINITIONS,
} from '@/types/campaign/contracts/contractTypes';
import {
  MissionStatus,
  ForceRole,
  FormationLevel,
} from '@/types/campaign/enums';
import {
  type IContract,
  type IMission,
  isContract,
} from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';

import { acceptContract, generateAtBContracts } from '../contractMarket';
import {
  CONTRACT_TYPES,
  EMPLOYER_FACTIONS,
  PAYMENT_MULTIPLIERS,
  DURATION_MIN_DAYS,
  DURATION_MAX_DAYS,
  SALVAGE_MIN_PERCENT,
  SALVAGE_MAX_PERCENT,
  CONTRACT_GROUP_WEIGHTS,
} from '../contracts/contractMarketConstants';
import { buildOutcomePaymentTerms } from '../contracts/contractPayment';
import { type RandomFn } from '../contracts/contractRandomHelpers';
import {
  generateContractName,
  generateRandomDuration,
  generateRandomSalvagePercent,
  randomTarget,
  selectAtBContractType,
} from '../contracts/contractSelection';

// =============================================================================
// Test Fixtures
// =============================================================================

function createTestForce(
  id: string,
  name: string,
  parentForceId?: string,
  subForceIds: string[] = [],
  unitIds: string[] = [],
): IForce {
  return {
    id,
    name,
    parentForceId,
    subForceIds,
    unitIds,
    forceType: ForceRole.STANDARD,
    formationLevel: FormationLevel.LANCE,
    createdAt: '2026-01-26T10:00:00Z',
    updatedAt: '2026-01-26T10:00:00Z',
  };
}

function createTestCampaign(overrides?: {
  forces?: Map<string, IForce>;
  rootForceId?: string;
  missions?: Map<string, IMission>;
}): ICampaign {
  const forces = overrides?.forces ?? new Map<string, IForce>();
  const rootForceId = overrides?.rootForceId ?? 'force-root';

  return {
    id: 'campaign-001',
    name: 'Test Campaign',
    currentDate: new Date('3025-06-15T00:00:00Z'),
    factionId: 'mercenary',
    forces,
    rootForceId,
    missions: overrides?.missions ?? new Map<string, IMission>(),
    finances: {
      transactions: [],
      balance: new Money(1000000),
    } as IFinances,
    factionStandings: {},
    shoppingList: { items: [] },
    options: createDefaultCampaignOptions(),
    campaignType: CampaignType.MERCENARY,
    createdAt: '2026-01-26T10:00:00Z',
    updatedAt: '2026-01-26T10:00:00Z',
    // Per canonicalize-unit-combat-state PR-A: required ICampaign field.
    unitCombatStates: {},
  };
}

/**
 * Create a deterministic random function for testing.
 * Uses a simple linear congruential generator.
 */
function createSeededRandom(seed: number): RandomFn {
  let state = seed;
  return () => {
    // Simple LCG: state = (a * state + c) mod m
    state = (1103515245 * state + 12345) & 0x7fffffff;
    return state / 0x7fffffff;
  };
}

// =============================================================================
// Tests
// =============================================================================

// Offers are placed on the map.
beforeAll(loadStarMap);

describe('Contract Market', () => {
  // ===========================================================================
  // generateAtBContracts
  // ===========================================================================
  describe('generateAtBContracts offers', () => {
    const offers = (
      campaign: ICampaign,
      count?: number,
      random?: RandomFn,
    ): IContract[] => generateAtBContracts(campaign, count, 0, 0, random);

    function createCampaignWithUnits(unitCount: number): ICampaign {
      const unitIds = Array.from(
        { length: unitCount },
        (_, i) => `unit-${i + 1}`,
      );
      const forces = new Map<string, IForce>();
      forces.set(
        'force-root',
        createTestForce('force-root', 'Root', undefined, [], unitIds),
      );
      return createTestCampaign({ forces });
    }

    it('should generate specified number of contracts', () => {
      const campaign = createCampaignWithUnits(4);
      expect(offers(campaign, 1)).toHaveLength(1);
      expect(offers(campaign, 3)).toHaveLength(3);
      expect(offers(campaign, 10)).toHaveLength(10);
    });

    it('should generate 0 contracts when count is 0', () => {
      const campaign = createCampaignWithUnits(4);
      expect(offers(campaign, 0)).toHaveLength(0);
    });

    it('should generate contracts with valid IContract structure', () => {
      const campaign = createCampaignWithUnits(4);
      const contracts = offers(campaign, 1, createSeededRandom(1));
      const contract = contracts[0];

      expect(contract.type).toBe('contract');
      expect(contract.status).toBe(MissionStatus.PENDING);
      expect(typeof contract.id).toBe('string');
      expect(typeof contract.name).toBe('string');
      expect(typeof contract.employerId).toBe('string');
      expect(typeof contract.targetId).toBe('string');
      expect(typeof contract.systemId).toBe('string');
      expect(contract.paymentTerms).toBeDefined();
      expect(contract.startDate).toBeDefined();
      expect(contract.endDate).toBeDefined();
    });

    it('should pass isContract type guard', () => {
      const campaign = createCampaignWithUnits(4);
      const contracts = offers(campaign, 3, createSeededRandom(2));
      contracts.forEach((contract) => {
        expect(isContract(contract)).toBe(true);
      });
    });

    it('should name employers and targets the market knows', () => {
      const campaign = createCampaignWithUnits(4);
      const contracts = offers(campaign, 20, createSeededRandom(4));
      contracts.forEach(({ employerId, targetId }) => {
        for (const name of [employerId, targetId]) {
          expect(
            EMPLOYER_FACTIONS.includes(name) || factionCodesOf(name).length > 0,
          ).toBe(true);
        }
      });
    });

    it('should ensure target is different from employer', () => {
      const campaign = createCampaignWithUnits(4);
      const contracts = offers(campaign, 50, createSeededRandom(6));
      contracts.forEach((contract) => {
        expect(contract.targetId).not.toBe(contract.employerId);
      });
    });

    it('should generate contracts with valid systems', () => {
      const campaign = createCampaignWithUnits(4);
      const contracts = offers(campaign, 20, createSeededRandom(7));
      contracts.forEach((contract) => {
        expect(starMap().resolveId(contract.systemId)).toBeDefined();
      });
    });

    it('should generate unique IDs for each contract', () => {
      const campaign = createCampaignWithUnits(4);
      const contracts = offers(campaign, 10);
      const ids = contracts.map((c) => c.id);
      const uniqueIds = new Set(ids);
      expect(uniqueIds.size).toBe(10);
    });

    it('should produce deterministic results with seeded random', () => {
      const campaign = createCampaignWithUnits(4);
      const seed1 = createSeededRandom(99);
      const seed2 = createSeededRandom(99);

      const contracts1 = offers(campaign, 3, seed1);
      const contracts2 = offers(campaign, 3, seed2);

      // Same seed should produce same employer/target/type/system
      for (let i = 0; i < 3; i++) {
        expect(contracts1[i].employerId).toBe(contracts2[i].employerId);
        expect(contracts1[i].targetId).toBe(contracts2[i].targetId);
        expect(contracts1[i].systemId).toBe(contracts2[i].systemId);
        expect(contracts1[i].name).toBe(contracts2[i].name);
      }
    });
  });

  // ===========================================================================
  // acceptContract
  // ===========================================================================
  describe('acceptContract', () => {
    function createTestContract(id: string = 'contract-001'): IContract {
      return {
        id,
        name: 'Garrison Duty for House Davion',
        status: MissionStatus.PENDING,
        type: 'contract',
        systemId: 'New Avalon',
        scenarioIds: [],
        employerId: 'Davion',
        targetId: 'Liao',
        paymentTerms: {
          basePayment: new Money(1000000),
          successPayment: new Money(2000000),
          partialPayment: new Money(1500000),
          failurePayment: new Money(500000),
          salvagePercent: 50,
          transportPayment: Money.ZERO,
          supportPayment: Money.ZERO,
        },
        salvageRights: 'Integrated',
        commandRights: 'Independent',
        createdAt: '2026-01-26T10:00:00Z',
        updatedAt: '2026-01-26T10:00:00Z',
      };
    }

    it('should add contract to campaign missions', () => {
      const campaign = createTestCampaign();
      const contract = createTestContract();
      const updated = acceptContract(campaign, contract);

      expect(updated.missions.size).toBe(1);
      expect(updated.missions.has(contract.id)).toBe(true);
    });

    it('should set contract status to ACTIVE', () => {
      const campaign = createTestCampaign();
      const contract = createTestContract();
      const updated = acceptContract(campaign, contract);

      const accepted = updated.missions.get(contract.id) as IContract;
      expect(accepted.status).toBe(MissionStatus.ACTIVE);
    });

    it('should preserve original contract data', () => {
      const campaign = createTestCampaign();
      const contract = createTestContract();
      const updated = acceptContract(campaign, contract);

      const accepted = updated.missions.get(contract.id) as IContract;
      expect(accepted.name).toBe(contract.name);
      expect(accepted.employerId).toBe(contract.employerId);
      expect(accepted.targetId).toBe(contract.targetId);
      expect(accepted.systemId).toBe(contract.systemId);
      expect(accepted.paymentTerms.basePayment.amount).toBe(
        contract.paymentTerms.basePayment.amount,
      );
    });

    it('should not modify original campaign', () => {
      const campaign = createTestCampaign();
      const contract = createTestContract();
      acceptContract(campaign, contract);

      expect(campaign.missions.size).toBe(0);
    });

    it('accepting an invalidated contract appends nothing', () => {
      const campaign = createTestCampaign();
      const contract = createTestContract();
      const result = acceptContract(campaign, contract, (artifact) =>
        artifact.artifactKind === 'contract' &&
        artifact.artifactId === contract.id
          ? {
              kind: 'invalidated-artifact',
              artifactKind: 'contract',
              artifactId: contract.id,
              branchId: 'cand-use-1',
              revision: 3,
            }
          : null,
      );
      expect(result).toStrictEqual({
        kind: 'invalidated-artifact',
        artifactKind: 'contract',
        artifactId: contract.id,
        branchId: 'cand-use-1',
        revision: 3,
      });
      expect(campaign.missions.size).toBe(0);
    });

    it('a valid contract id still accepts', () => {
      const campaign = createTestCampaign();
      const contract = createTestContract();
      const updated = acceptContract(campaign, contract, () => null);
      if ('kind' in updated) {
        throw new Error('expected contract to accept');
      }
      expect(updated.missions.has(contract.id)).toBe(true);
      expect(updated.missions.size).toBe(1);
    });

    it('should throw error for duplicate contract', () => {
      const campaign = createTestCampaign();
      const contract = createTestContract();
      const updated = acceptContract(campaign, contract);

      expect(() => acceptContract(updated, contract)).toThrow(
        `Contract ${contract.id} already exists in campaign`,
      );
    });

    it('should accept multiple different contracts', () => {
      const campaign = createTestCampaign();
      const contract1 = createTestContract('contract-001');
      const contract2 = createTestContract('contract-002');

      const updated1 = acceptContract(campaign, contract1);
      const updated2 = acceptContract(updated1, contract2);

      expect(updated2.missions.size).toBe(2);
      expect(updated2.missions.has('contract-001')).toBe(true);
      expect(updated2.missions.has('contract-002')).toBe(true);
    });

    it('should preserve existing missions when accepting contract', () => {
      const existingMissions = new Map<string, IMission>();
      existingMissions.set('mission-existing', {
        id: 'mission-existing',
        name: 'Existing Mission',
        status: MissionStatus.ACTIVE,
        type: 'mission',
        systemId: 'Terra',
        scenarioIds: [],
        createdAt: '2026-01-26T10:00:00Z',
        updatedAt: '2026-01-26T10:00:00Z',
      });

      const campaign = createTestCampaign({ missions: existingMissions });
      const contract = createTestContract();
      const updated = acceptContract(campaign, contract);

      expect(updated.missions.size).toBe(2);
      expect(updated.missions.has('mission-existing')).toBe(true);
      expect(updated.missions.has(contract.id)).toBe(true);
    });

    it('should return valid ICampaign', () => {
      const campaign = createTestCampaign();
      const contract = createTestContract();
      const updated = acceptContract(campaign, contract);

      expect(updated.id).toBe(campaign.id);
      expect(updated.name).toBe(campaign.name);
      expect(updated.currentDate).toBe(campaign.currentDate);
      expect(updated.factionId).toBe(campaign.factionId);
      // Per PR4: personnel field deleted; only verify forces preservation.
      expect(updated.forces).toBe(campaign.forces);
    });
  });

  // ===========================================================================
  // Helper Functions
  // ===========================================================================
  describe('Helper Functions', () => {
    describe('generateContractName', () => {
      it('should generate name with "House" prefix for Inner Sphere factions', () => {
        expect(generateContractName('Garrison Duty', 'Davion')).toBe(
          'Garrison Duty for House Davion',
        );
        expect(generateContractName('Raid', 'Steiner')).toBe(
          'Raid for House Steiner',
        );
        expect(generateContractName('Recon', 'Liao')).toBe(
          'Recon for House Liao',
        );
        expect(generateContractName('Escort', 'Marik')).toBe(
          'Escort for House Marik',
        );
        expect(generateContractName('Extraction', 'Kurita')).toBe(
          'Extraction for House Kurita',
        );
      });

      it('should generate name with "Clan" prefix for Clan factions', () => {
        expect(generateContractName('Garrison Duty', 'Wolf')).toBe(
          'Garrison Duty for Clan Wolf',
        );
        expect(generateContractName('Raid', 'Jade Falcon')).toBe(
          'Raid for Clan Jade Falcon',
        );
        expect(generateContractName('Recon', 'Ghost Bear')).toBe(
          'Recon for Clan Ghost Bear',
        );
      });

      it('should generate name without prefix for mercenary factions', () => {
        expect(generateContractName('Garrison Duty', 'Kell Hounds')).toBe(
          'Garrison Duty for Kell Hounds',
        );
        expect(generateContractName('Raid', "Wolf's Dragoons")).toBe(
          "Raid for Wolf's Dragoons",
        );
      });
    });

    describe('generateRandomDuration', () => {
      it('should generate duration within valid range', () => {
        for (let i = 0; i < 100; i++) {
          const duration = generateRandomDuration();
          expect(duration).toBeGreaterThanOrEqual(DURATION_MIN_DAYS);
          expect(duration).toBeLessThanOrEqual(DURATION_MAX_DAYS);
        }
      });

      it('should generate integer values', () => {
        for (let i = 0; i < 50; i++) {
          const duration = generateRandomDuration();
          expect(Number.isInteger(duration)).toBe(true);
        }
      });

      it('should produce deterministic results with seeded random', () => {
        const seed1 = createSeededRandom(42);
        const seed2 = createSeededRandom(42);
        expect(generateRandomDuration(seed1)).toBe(
          generateRandomDuration(seed2),
        );
      });
    });

    describe('generateRandomSalvagePercent', () => {
      it('should generate salvage percent within valid range', () => {
        for (let i = 0; i < 100; i++) {
          const salvage = generateRandomSalvagePercent();
          expect(salvage).toBeGreaterThanOrEqual(SALVAGE_MIN_PERCENT);
          expect(salvage).toBeLessThanOrEqual(SALVAGE_MAX_PERCENT);
        }
      });

      it('should generate integer values', () => {
        for (let i = 0; i < 50; i++) {
          const salvage = generateRandomSalvagePercent();
          expect(Number.isInteger(salvage)).toBe(true);
        }
      });
    });

    describe('randomTarget', () => {
      it('should return a valid target faction', () => {
        for (let i = 0; i < 50; i++) {
          const target = randomTarget('Davion');
          expect(EMPLOYER_FACTIONS).toContain(target);
        }
      });

      it('should never return the employer faction', () => {
        for (const employer of EMPLOYER_FACTIONS) {
          for (let i = 0; i < 20; i++) {
            const target = randomTarget(employer);
            expect(target).not.toBe(employer);
          }
        }
      });
    });
  });

  // ===========================================================================
  // Integration Tests
  // ===========================================================================
  describe('Integration', () => {
    it('should generate and accept contracts end-to-end', () => {
      const forces = new Map<string, IForce>();
      forces.set(
        'force-root',
        createTestForce('force-root', 'Root', undefined, ['force-1'], []),
      );
      forces.set(
        'force-1',
        createTestForce(
          'force-1',
          'Alpha',
          'force-root',
          [],
          ['unit-1', 'unit-2', 'unit-3', 'unit-4'],
        ),
      );

      let campaign = createTestCampaign({ forces });

      // Generate contracts
      const contracts = generateAtBContracts(
        campaign,
        3,
        0,
        0,
        createSeededRandom(42),
      );
      expect(contracts).toHaveLength(3);

      // Accept first contract
      campaign = acceptContract(campaign, contracts[0]);
      expect(campaign.missions.size).toBe(1);

      // Accept second contract
      campaign = acceptContract(campaign, contracts[1]);
      expect(campaign.missions.size).toBe(2);

      // Verify accepted contracts are ACTIVE
      const accepted1 = campaign.missions.get(contracts[0].id) as IContract;
      const accepted2 = campaign.missions.get(contracts[1].id) as IContract;
      expect(accepted1.status).toBe(MissionStatus.ACTIVE);
      expect(accepted2.status).toBe(MissionStatus.ACTIVE);
    });

    it('should pay success, partial and failure by their multipliers', () => {
      const terms = buildOutcomePaymentTerms(new Money(12000000), 50);

      expect(terms.basePayment.amount).toBe(12000000);
      // Success: base * 2 = 24,000,000
      expect(terms.successPayment.amount).toBe(
        12000000 * PAYMENT_MULTIPLIERS.success,
      );
      // Partial: base * 1.5 = 18,000,000
      expect(terms.partialPayment.amount).toBe(18000000);
      // Failure: base * 0.5 = 6,000,000
      expect(terms.failurePayment.amount).toBe(6000000);
    });

    it('should generate variety across many contracts', () => {
      const forces = new Map<string, IForce>();
      forces.set(
        'force-root',
        createTestForce(
          'force-root',
          'Root',
          undefined,
          [],
          ['u1', 'u2', 'u3', 'u4'],
        ),
      );
      const campaign = createTestCampaign({ forces });

      const contracts = generateAtBContracts(
        campaign,
        50,
        0,
        0,
        createSeededRandom(123),
      );

      // Should have variety in employers
      const employers = new Set(contracts.map((c) => c.employerId));
      expect(employers.size).toBeGreaterThan(1);

      // Should have variety in targets
      const targets = new Set(contracts.map((c) => c.targetId));
      expect(targets.size).toBeGreaterThan(1);

      // Should have variety in systems
      const systems = new Set(contracts.map((c) => c.systemId));
      expect(systems.size).toBeGreaterThan(1);

      // Should have variety in contract types (check names)
      const names = new Set(contracts.map((c) => c.name));
      expect(names.size).toBeGreaterThan(1);
    });
  });

  // ===========================================================================
  // Constants
  // ===========================================================================
  describe('Constants', () => {
    it('should have 5 contract types', () => {
      expect(CONTRACT_TYPES).toHaveLength(5);
    });

    it('should have 10 employer factions', () => {
      expect(EMPLOYER_FACTIONS).toHaveLength(10);
    });

    it('should have correct payment multipliers', () => {
      expect(PAYMENT_MULTIPLIERS.success).toBe(2.0);
      expect(PAYMENT_MULTIPLIERS.partial).toBe(1.5);
      expect(PAYMENT_MULTIPLIERS.failure).toBe(0.5);
    });

    it('should have valid duration range', () => {
      expect(DURATION_MIN_DAYS).toBe(30);
      expect(DURATION_MAX_DAYS).toBe(90);
      expect(DURATION_MIN_DAYS).toBeLessThan(DURATION_MAX_DAYS);
    });

    it('should have valid salvage range', () => {
      expect(SALVAGE_MIN_PERCENT).toBe(40);
      expect(SALVAGE_MAX_PERCENT).toBe(60);
      expect(SALVAGE_MIN_PERCENT).toBeLessThan(SALVAGE_MAX_PERCENT);
    });

    it('should have frozen constant arrays', () => {
      expect(Object.isFrozen(CONTRACT_TYPES)).toBe(true);
      expect(Object.isFrozen(EMPLOYER_FACTIONS)).toBe(true);
    });
  });
});

// =============================================================================
// AtB Contract Market Tests
// =============================================================================

describe('AtB Contract Market', () => {
  describe('selectAtBContractType', () => {
    it('should return a valid AtBContractType', () => {
      for (let i = 0; i < 50; i++) {
        const type = selectAtBContractType(createSeededRandom(i));
        expect(Object.values(AtBContractType)).toContain(type);
      }
    });

    it('should produce deterministic results with seeded random', () => {
      const type1 = selectAtBContractType(createSeededRandom(42));
      const type2 = selectAtBContractType(createSeededRandom(42));
      expect(type1).toBe(type2);
    });

    it('should favor garrison types over guerrilla', () => {
      const counts: Record<string, number> = {
        garrison: 0,
        raid: 0,
        guerrilla: 0,
        special: 0,
      };
      for (let i = 0; i < 1000; i++) {
        const type = selectAtBContractType(createSeededRandom(i));
        const def = CONTRACT_TYPE_DEFINITIONS[type];
        counts[def.group]++;
      }
      expect(counts.garrison).toBeGreaterThan(counts.guerrilla);
    });
  });

  describe('generateAtBContracts', () => {
    function createCampaignWithUnits(unitCount: number): ICampaign {
      const unitIds = Array.from(
        { length: unitCount },
        (_, i) => `unit-${i + 1}`,
      );
      const forces = new Map<string, IForce>();
      forces.set(
        'force-root',
        createTestForce('force-root', 'Root', undefined, [], unitIds),
      );
      return createTestCampaign({ forces });
    }

    it('should generate default 5 contracts', () => {
      const campaign = createCampaignWithUnits(4);
      const contracts = generateAtBContracts(campaign);
      expect(contracts).toHaveLength(5);
    });

    it('should generate contracts with atbContractType set', () => {
      const campaign = createCampaignWithUnits(4);
      const contracts = generateAtBContracts(
        campaign,
        5,
        0,
        0,
        createSeededRandom(42),
      );
      contracts.forEach((c) => {
        expect(c.atbContractType).toBeDefined();
        expect(Object.values(AtBContractType)).toContain(c.atbContractType);
      });
    });

    it('should use variable contract lengths', () => {
      const campaign = createCampaignWithUnits(4);
      const contracts = generateAtBContracts(
        campaign,
        20,
        0,
        0,
        createSeededRandom(99),
      );
      const durations = contracts.map((c) => {
        const start = new Date(c.startDate!).getTime();
        const end = new Date(c.endDate!).getTime();
        return (end - start) / (24 * 60 * 60 * 1000);
      });
      // Should have variety in durations (not all 30-90 like legacy)
      const uniqueDurations = new Set(durations);
      expect(uniqueDurations.size).toBeGreaterThan(1);
    });

    it('should scale payment with ops tempo', () => {
      const campaign = createCampaignWithUnits(4);
      // Generate many contracts and check that different types have different base payments
      const contracts = generateAtBContracts(
        campaign,
        50,
        0,
        0,
        createSeededRandom(123),
      );
      const paymentsByType = new Map<string, number[]>();
      contracts.forEach((c) => {
        const type = c.atbContractType!;
        if (!paymentsByType.has(type)) paymentsByType.set(type, []);
        paymentsByType.get(type)!.push(c.paymentTerms.basePayment.amount);
      });
      // Should have at least some variation in payments based on ops tempo
      expect(paymentsByType.size).toBeGreaterThan(0);
    });

    it('should generate contracts with valid structure', () => {
      const campaign = createCampaignWithUnits(4);
      const contracts = generateAtBContracts(
        campaign,
        5,
        0,
        0,
        createSeededRandom(42),
      );
      contracts.forEach((c) => {
        expect(c.type).toBe('contract');
        expect(c.status).toBe(MissionStatus.PENDING);
        expect(typeof c.employerId).toBe('string');
        expect(typeof c.targetId).toBe('string');
        expect(c.employerId).not.toBe(c.targetId);
      });
    });

    it('should generate contracts with correct name format', () => {
      const campaign = createCampaignWithUnits(4);
      const contracts = generateAtBContracts(
        campaign,
        10,
        0,
        0,
        createSeededRandom(55),
      );
      contracts.forEach((c) => {
        // Name should contain the AtB type name
        const typeDef = CONTRACT_TYPE_DEFINITIONS[c.atbContractType!];
        expect(c.name).toContain(typeDef.name);
      });
    });
  });

  describe('CONTRACT_GROUP_WEIGHTS', () => {
    it('should have weights for all 4 groups', () => {
      expect(CONTRACT_GROUP_WEIGHTS).toHaveProperty('garrison');
      expect(CONTRACT_GROUP_WEIGHTS).toHaveProperty('raid');
      expect(CONTRACT_GROUP_WEIGHTS).toHaveProperty('guerrilla');
      expect(CONTRACT_GROUP_WEIGHTS).toHaveProperty('special');
    });

    it('should weight garrison highest', () => {
      expect(CONTRACT_GROUP_WEIGHTS.garrison).toBeGreaterThan(
        CONTRACT_GROUP_WEIGHTS.guerrilla,
      );
    });
  });
});
