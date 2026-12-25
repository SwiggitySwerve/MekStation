/**
 * PilotService — SPA editor (Phase 5 Wave 2a) unit tests.
 *
 * Covers `purchaseSPA` + `removeSPA` per `add-pilot-spa-editor-integration`
 * task list section 10. The repository is mocked in-memory so the tests
 * run without SQLite and validate the service logic + error codes
 * end-to-end.
 *
 * Scenarios pinned here:
 *   - Standard purchase deducts XP from the pool.
 *   - Insufficient XP rejects with the right error code.
 *   - Flaw purchase credits XP without inflating totalXpEarned.
 *   - Origin-only purchase outside creation flow is rejected.
 *   - Removal outside creation flow is rejected.
 *   - Removal inside creation flow refunds the recorded XP.
 */

import {
  type IPilot,
  type IPilotAbilityDesignation,
  type IPilotIdentity,
  PilotStatus,
  PilotType,
} from '@/types/pilot';

import { type IPilotOperationResult, PilotErrorCode } from '../PilotRepository';

// =============================================================================
// In-memory repository mock
// =============================================================================
//
// Hoisted alongside the existing PilotService.test mock so we don't have
// to duplicate the SQLiteService bootstrap. Implements only the methods
// `purchaseSPA` / `removeSPA` reach for.

const mockPilots = new Map<string, IPilot>();
let idCounter = 0;

const mockRepo = {
  create: jest.fn(
    (options: {
      identity: IPilotIdentity;
      type: PilotType;
      skills: { gunnery: number; piloting: number };
      startingXp?: number;
      abilityIds?: readonly string[];
    }): IPilotOperationResult => {
      const id = `pilot-${++idCounter}`;
      const now = new Date().toISOString();
      const pilot: IPilot = {
        id,
        name: options.identity.name,
        type: options.type,
        status: PilotStatus.Active,
        skills: options.skills,
        wounds: 0,
        abilities: (options.abilityIds || []).map((abilityId) => ({
          abilityId,
          acquiredDate: now,
        })),
        career: {
          missionsCompleted: 0,
          victories: 0,
          defeats: 0,
          draws: 0,
          totalKills: 0,
          killRecords: [],
          missionHistory: [],
          xp: options.startingXp ?? 0,
          totalXpEarned: options.startingXp ?? 0,
          rank: 'MechWarrior',
        },
        createdAt: now,
        updatedAt: now,
      };
      mockPilots.set(id, pilot);
      return { success: true, id };
    },
  ),

  getById: jest.fn((id: string): IPilot | null => mockPilots.get(id) ?? null),

  exists: jest.fn((id: string): boolean => mockPilots.has(id)),

  // Whether the stored records show a pilot still being created. The real
  // rule is proven over SQLite in purchaseAbilityCreationWindow.test.ts.
  isInCreation: jest.fn((_id: string): boolean => false),

  update: jest.fn(
    (id: string, updates: Partial<IPilot>): IPilotOperationResult => {
      const pilot = mockPilots.get(id);
      if (!pilot)
        return {
          success: false,
          error: 'not found',
          errorCode: PilotErrorCode.NotFound,
        };
      mockPilots.set(id, {
        ...pilot,
        ...updates,
        updatedAt: new Date().toISOString(),
      });
      return { success: true, id };
    },
  ),

  spendXp: jest.fn((pilotId: string, amount: number): IPilotOperationResult => {
    const pilot = mockPilots.get(pilotId);
    if (!pilot || !pilot.career)
      return {
        success: false,
        error: 'no career',
        errorCode: PilotErrorCode.NotFound,
      };
    if (pilot.career.xp < amount)
      return {
        success: false,
        error: `Insufficient XP. Have ${pilot.career.xp}, need ${amount}`,
        errorCode: PilotErrorCode.InsufficientXp,
      };
    mockPilots.set(pilotId, {
      ...pilot,
      career: { ...pilot.career, xp: pilot.career.xp - amount },
    });
    return { success: true, id: pilotId };
  }),

  // refundXp credits the spendable pool without touching totalXpEarned.
  refundXp: jest.fn(
    (pilotId: string, amount: number): IPilotOperationResult => {
      const pilot = mockPilots.get(pilotId);
      if (!pilot || !pilot.career)
        return {
          success: false,
          error: 'no career',
          errorCode: PilotErrorCode.NotFound,
        };
      mockPilots.set(pilotId, {
        ...pilot,
        career: { ...pilot.career, xp: pilot.career.xp + amount },
      });
      return { success: true, id: pilotId };
    },
  ),

  addAbility: jest.fn(
    (
      pilotId: string,
      abilityId: string,
      _gameId?: string,
      designation?: IPilotAbilityDesignation,
      xpSpent?: number,
    ): IPilotOperationResult => {
      const pilot = mockPilots.get(pilotId);
      if (!pilot)
        return {
          success: false,
          error: 'not found',
          errorCode: PilotErrorCode.NotFound,
        };
      mockPilots.set(pilotId, {
        ...pilot,
        abilities: [
          ...pilot.abilities,
          {
            abilityId,
            acquiredDate: new Date().toISOString(),
            designation,
            xpSpent,
          },
        ],
      });
      return { success: true, id: pilotId };
    },
  ),

  removeAbility: jest.fn(
    (pilotId: string, abilityId: string): IPilotOperationResult => {
      const pilot = mockPilots.get(pilotId);
      if (!pilot)
        return {
          success: false,
          error: 'not found',
          errorCode: PilotErrorCode.NotFound,
        };
      mockPilots.set(pilotId, {
        ...pilot,
        abilities: pilot.abilities.filter((a) => a.abilityId !== abilityId),
      });
      return { success: true, id: pilotId };
    },
  ),
};

jest.mock('../PilotRepository', () => ({
  getPilotRepository: () => mockRepo,
  PilotErrorCode: {
    NotFound: 'NOT_FOUND',
    DuplicateName: 'DUPLICATE_NAME',
    ValidationError: 'VALIDATION_ERROR',
    DatabaseError: 'DATABASE_ERROR',
    InsufficientXp: 'INSUFFICIENT_XP',
  },
}));

import { getAllSPAs, isOfferedSPA } from '@/lib/spa';

// Import AFTER mock so PilotService binds to it.
import { PilotService, resetPilotService } from '../PilotService';

// =============================================================================
// Helpers
// =============================================================================

function makePilot(startingXp: number): IPilot {
  resetPilotService();
  const result = mockRepo.create({
    identity: { name: 'Test Pilot' },
    type: PilotType.Persistent,
    skills: { gunnery: 4, piloting: 5 },
    startingXp,
  });
  return mockPilots.get(result.id!)!;
}

// Pull the cheapest purchasable SPA so XP arithmetic stays predictable.
function getCheapPurchasable() {
  return getAllSPAs()
    .filter((s) => s.xpCost !== null && s.xpCost > 0 && !s.isOriginOnly)
    .filter((s) => !s.isFlaw)
    .filter((s) => isOfferedSPA(s) && !s.requiresDesignation)
    .sort((a, b) => (a.xpCost ?? 0) - (b.xpCost ?? 0))[0];
}

function getOriginOnly() {
  return getAllSPAs().find((s) => s.isOriginOnly && isOfferedSPA(s));
}

function getFlaw() {
  return getAllSPAs().find(
    (s) => s.isFlaw && s.xpCost !== null && s.xpCost < 0 && isOfferedSPA(s),
  );
}

beforeEach(() => {
  mockPilots.clear();
  idCounter = 0;
  jest.clearAllMocks();
  mockRepo.isInCreation.mockReturnValue(false);
});

describe('PilotService.createRandom', () => {
  it('never rolls an ability no battle can run yet', () => {
    const service = new PilotService();
    for (let step = 0; step < 100; step++) {
      const rolls = [0, step / 100];
      service.createRandom(
        { name: `Random ${step}` },
        () => rolls.shift() ?? 0,
        { gunnery: 4, piloting: 5 },
      );
    }

    const rolled = Array.from(mockPilots.values()).flatMap((pilot) =>
      pilot.abilities.map((ability) => ability.abilityId),
    );
    expect(rolled.length).toBeGreaterThan(0);
    expect(
      getAllSPAs().filter((s) => rolled.includes(s.id) && !isOfferedSPA(s)),
    ).toEqual([]);
  });
});

// =============================================================================
// purchaseSPA
// =============================================================================

describe('PilotService.purchaseSPA', () => {
  it.each([
    ['iron-man', 'iron_man'],
    ['iron-will', 'iron_man'],
    ['iron_will', 'iron-man'],
    ['iron_man', 'iron-man'],
  ])(
    'rejects owned %s when purchasing %s without changing saved data or XP',
    (storedId, requestedId) => {
      const pilot = makePilot(500);
      const saved: IPilot = {
        ...pilot,
        abilities: [
          { abilityId: storedId, acquiredDate: '2026-01-01', xpSpent: 17 },
          { abilityId: 'unknown-saved-option', acquiredDate: '2026-01-02' },
        ],
      };
      mockPilots.set(pilot.id, saved);

      const result = new PilotService().purchaseSPA(pilot.id, requestedId);

      expect(result).toEqual(
        expect.objectContaining({
          success: false,
          errorCode: PilotErrorCode.ValidationError,
          error: expect.stringContaining('Pilot already has SPA:'),
        }),
      );
      expect(mockRepo.spendXp).not.toHaveBeenCalled();
      expect(mockRepo.refundXp).not.toHaveBeenCalled();
      expect(mockRepo.addAbility).not.toHaveBeenCalled();
      expect(mockPilots.get(pilot.id)).toEqual(saved);
    },
  );

  it('stores the canonical id on a new legacy-alias purchase and retains unknown saved rows', () => {
    const pilot = makePilot(500);
    const unknown = {
      abilityId: 'unknown-saved-option',
      acquiredDate: '2026-01-02',
    };
    mockPilots.set(pilot.id, { ...pilot, abilities: [unknown] });

    const result = new PilotService().purchaseSPA(pilot.id, 'iron-man');

    expect(result.success).toBe(true);
    expect(mockPilots.get(pilot.id)?.abilities).toEqual([
      unknown,
      expect.objectContaining({ abilityId: 'iron_man' }),
    ]);
  });

  it('debits XP from the pilot pool on a standard purchase', () => {
    const spa = getCheapPurchasable();
    expect(spa).toBeDefined();
    const cost = spa.xpCost!;
    const pilot = makePilot(cost + 50);
    const service = new PilotService();

    const result = service.purchaseSPA(pilot.id, spa.id);

    expect(result.success).toBe(true);
    const updated = mockPilots.get(pilot.id)!;
    expect(updated.career!.xp).toBe(50);
    expect(updated.abilities.some((a) => a.abilityId === spa.id)).toBe(true);
  });

  it('rejects when the pilot lacks the required XP', () => {
    const spa = getCheapPurchasable();
    const cost = spa.xpCost!;
    // One XP short of affordable.
    const pilot = makePilot(cost - 1);
    const service = new PilotService();

    const result = service.purchaseSPA(pilot.id, spa.id);

    expect(result.success).toBe(false);
    expect(result.errorCode).toBe(PilotErrorCode.InsufficientXp);
    expect(mockPilots.get(pilot.id)!.abilities).toHaveLength(0);
  });

  it('credits XP when purchasing a flaw inside the creation flow', () => {
    mockRepo.isInCreation.mockReturnValue(true);
    const flaw = getFlaw();
    expect(flaw).toBeDefined();
    const grant = Math.abs(flaw!.xpCost!);
    const pilot = makePilot(0);
    const service = new PilotService();

    const result = service.purchaseSPA(pilot.id, flaw!.id);

    expect(result.success).toBe(true);
    const updated = mockPilots.get(pilot.id)!;
    expect(updated.career!.xp).toBe(grant);
    // totalXpEarned MUST remain at the original starting value — flaws
    // grant spendable XP but aren't lifetime-earned XP.
    expect(updated.career!.totalXpEarned).toBe(0);
  });

  it('rejects flaw purchase outside the creation flow', () => {
    const flaw = getFlaw();
    const pilot = makePilot(0);
    const service = new PilotService();

    const result = service.purchaseSPA(pilot.id, flaw!.id);

    expect(result.success).toBe(false);
    expect(result.errorCode).toBe(PilotErrorCode.ValidationError);
    expect(result.error).toMatch(/creation/i);
  });

  it('rejects origin-only entries when not in the creation flow', () => {
    const origin = getOriginOnly();
    expect(origin).toBeDefined();
    const pilot = makePilot(500);
    const service = new PilotService();

    const result = service.purchaseSPA(pilot.id, origin!.id);

    expect(result.success).toBe(false);
    expect(result.errorCode).toBe(PilotErrorCode.ValidationError);
    expect(result.error).toMatch(/creation/i);
  });

  it('accepts origin-only entries inside the creation flow', () => {
    mockRepo.isInCreation.mockReturnValue(true);
    const origin = getOriginOnly();
    const pilot = makePilot(500);
    const service = new PilotService();

    const result = service.purchaseSPA(pilot.id, origin!.id);

    expect(result.success).toBe(true);
    expect(
      mockPilots
        .get(pilot.id)!
        .abilities.some((a) => a.abilityId === origin!.id),
    ).toBe(true);
  });

  it('persists the designation payload alongside the ability', () => {
    // Pick a designation-aware SPA (Weapon Specialist) so the
    // type-mismatch guard in purchaseSPA approves the payload.
    const spa = getAllSPAs().find((s) => s.id === 'weapon_specialist')!;
    expect(spa).toBeDefined();
    const pilot = makePilot(500);
    const service = new PilotService();
    const designation: IPilotAbilityDesignation = {
      kind: 'weapon_type',
      weaponTypeId: 'ppc',
      displayLabel: 'PPC',
    };

    const result = service.purchaseSPA(pilot.id, spa.id, { designation });

    expect(result.success).toBe(true);
    const ref = mockPilots
      .get(pilot.id)!
      .abilities.find((a) => a.abilityId === spa.id);
    expect(ref?.designation).toEqual(designation);
  });

  // -------------------------------------------------------------------
  // Wave 2b — designation validation
  // -------------------------------------------------------------------

  it('rejects purchase of a designation-required SPA without a designation', () => {
    const spa = getAllSPAs().find((s) => s.id === 'weapon_specialist')!;
    const pilot = makePilot(500);
    const service = new PilotService();

    const result = service.purchaseSPA(pilot.id, spa.id);

    expect(result.success).toBe(false);
    expect(result.errorCode).toBe(PilotErrorCode.ValidationError);
    expect(result.error).toMatch(/Designation required/i);
  });

  it('rejects a designation whose kind does not match the SPA type', () => {
    const spa = getAllSPAs().find((s) => s.id === 'weapon_specialist')!;
    const pilot = makePilot(500);
    const service = new PilotService();
    const wrongKind: IPilotAbilityDesignation = {
      kind: 'range_bracket',
      bracket: 'short',
      displayLabel: 'Short',
    };

    const result = service.purchaseSPA(pilot.id, spa.id, {
      designation: wrongKind,
    });

    expect(result.success).toBe(false);
    expect(result.errorCode).toBe(PilotErrorCode.ValidationError);
    expect(result.error).toMatch(/Designation type mismatch/i);
  });
});

// =============================================================================
// getPilotDesignation (Wave 2b)
// =============================================================================

describe('PilotService.getPilotDesignation', () => {
  it('returns the stored designation for an owned SPA', () => {
    const spa = getAllSPAs().find((s) => s.id === 'weapon_specialist')!;
    const pilot = makePilot(500);
    const service = new PilotService();
    const designation: IPilotAbilityDesignation = {
      kind: 'weapon_type',
      weaponTypeId: 'gauss_rifle',
      displayLabel: 'Gauss Rifle',
    };
    service.purchaseSPA(pilot.id, spa.id, { designation });

    const updated = mockPilots.get(pilot.id)!;
    const got = service.getPilotDesignation(updated, 'weapon_specialist');
    expect(got).toEqual(designation);
  });

  it('returns undefined when the pilot does not own the SPA', () => {
    const pilot = makePilot(0);
    const service = new PilotService();
    expect(
      service.getPilotDesignation(pilot, 'weapon_specialist'),
    ).toBeUndefined();
  });

  it('resolves a legacy alias id to the canonical SPA', () => {
    const spa = getAllSPAs().find((s) => s.id === 'weapon_specialist')!;
    const pilot = makePilot(500);
    const service = new PilotService();
    service.purchaseSPA(pilot.id, spa.id, {
      designation: {
        kind: 'weapon_type',
        weaponTypeId: 'ppc',
        displayLabel: 'PPC',
      },
    });

    const updated = mockPilots.get(pilot.id)!;
    // 'weapon-specialist' is a legacy alias for 'weapon_specialist' —
    // both should resolve to the same row.
    const fromLegacy = service.getPilotDesignation(
      updated,
      'weapon-specialist',
    );
    const fromCanonical = service.getPilotDesignation(
      updated,
      'weapon_specialist',
    );
    expect(fromLegacy).toBeDefined();
    expect(fromLegacy).toEqual(fromCanonical);
  });
});

// =============================================================================
// removeSPA
// =============================================================================

describe('PilotService.removeSPA', () => {
  it('rejects removal outside the creation flow', () => {
    const spa = getCheapPurchasable();
    const cost = spa.xpCost!;
    const pilot = makePilot(cost);
    const service = new PilotService();

    service.purchaseSPA(pilot.id, spa.id);
    const result = service.removeSPA(pilot.id, spa.id);

    expect(result.success).toBe(false);
    expect(result.errorCode).toBe(PilotErrorCode.ValidationError);
    // The ability must remain on the pilot — removal was rejected.
    expect(
      mockPilots.get(pilot.id)!.abilities.some((a) => a.abilityId === spa.id),
    ).toBe(true);
  });

  it('refunds the recorded XP when removing inside the creation flow', () => {
    mockRepo.isInCreation.mockReturnValue(true);
    const spa = getCheapPurchasable();
    const cost = spa.xpCost!;
    const pilot = makePilot(cost + 100);
    const service = new PilotService();

    service.purchaseSPA(pilot.id, spa.id);
    expect(mockPilots.get(pilot.id)!.career!.xp).toBe(100);

    const result = service.removeSPA(pilot.id, spa.id);

    expect(result.success).toBe(true);
    // XP should be back to (initial - cost) + cost = initial.
    expect(mockPilots.get(pilot.id)!.career!.xp).toBe(cost + 100);
    expect(mockPilots.get(pilot.id)!.abilities).toHaveLength(0);
  });

  it('claws back credit when removing a flaw inside the creation flow', () => {
    mockRepo.isInCreation.mockReturnValue(true);
    const flaw = getFlaw();
    const grant = Math.abs(flaw!.xpCost!);
    const pilot = makePilot(0);
    const service = new PilotService();

    service.purchaseSPA(pilot.id, flaw!.id);
    expect(mockPilots.get(pilot.id)!.career!.xp).toBe(grant);

    const result = service.removeSPA(pilot.id, flaw!.id);

    expect(result.success).toBe(true);
    expect(mockPilots.get(pilot.id)!.career!.xp).toBe(0);
  });
});
