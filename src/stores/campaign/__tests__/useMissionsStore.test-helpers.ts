/**
 * Missions Store Tests
 *
 * Comprehensive test suite for useMissionsStore with CRUD,
 * query methods, scenario management, and persistence coverage.
 */

import type { IScenario } from '@/types/campaign/Scenario';

import { MissionStatus } from '@/types/campaign/enums';
import { ScenarioStatus } from '@/types/campaign/enums/ScenarioStatus';
import {
  IMission,
  IContract,
  createMission,
  createContract,
} from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';

import { createMissionsStore } from '../useMissionsStore';

// =============================================================================
// Test Data Helpers
// =============================================================================

let missionIdCounter = 0;
let scenarioIdCounter = 0;

const createTestMission = (overrides?: Partial<IMission>): IMission => {
  const id = `mission-${Date.now()}-${missionIdCounter++}`;
  const now = new Date().toISOString();

  return {
    id,
    name: 'Test Mission',
    status: MissionStatus.PENDING,
    type: 'mission',
    systemId: 'Unknown System',
    scenarioIds: [],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
};

const createTestContract = (overrides?: {
  id?: string;
  name?: string;
  employerId?: string;
  targetId?: string;
  status?: MissionStatus;
  systemId?: string;
  description?: string;
}): IContract => {
  return createContract({
    id: overrides?.id ?? `contract-${Date.now()}-${missionIdCounter++}`,
    name: overrides?.name ?? 'Test Contract',
    employerId: overrides?.employerId ?? 'davion',
    targetId: overrides?.targetId ?? 'liao',
    status: overrides?.status,
    systemId: overrides?.systemId,
    description: overrides?.description,
  });
};

const createTestScenario = (overrides?: {
  id?: string;
  name?: string;
  missionId?: string;
  status?: ScenarioStatus;
  terrainType?: string;
}): IScenario => {
  const now = new Date().toISOString();
  return {
    id: overrides?.id ?? `scenario-${Date.now()}-${scenarioIdCounter++}`,
    name: overrides?.name ?? 'Test Scenario',
    missionId: overrides?.missionId ?? 'mission-1',
    status: overrides?.status ?? ScenarioStatus.PENDING,
    deployedForceIds: [],
    objectives: [],
    terrainType: overrides?.terrainType ?? 'Plains',
    mapSize: { width: 30, height: 20 },
    opponentForceDescription: 'Unknown forces',
    createdAt: now,
    updatedAt: now,
  };
};

// =============================================================================
// Mock localStorage for persistence tests
// =============================================================================

const localStorageMock = (() => {
  let store: Record<string, string> = {};

  return {
    getItem: (key: string) => store[key] || null,
    setItem: (key: string, value: string) => {
      store[key] = value;
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    },
  };
})();

Object.defineProperty(window, 'localStorage', {
  value: localStorageMock,
});

// =============================================================================
// Tests
// =============================================================================

describe('useMissionsStore', () => {
  let store: ReturnType<typeof createMissionsStore>;

  beforeEach(() => {
    missionIdCounter = 0;
    scenarioIdCounter = 0;
    localStorageMock.clear();
    store = createMissionsStore('test-campaign');
    store.getState().clear();
  });

  // ===========================================================================
  // Store Creation
  // ===========================================================================

  // ===========================================================================
  // CRUD Operations
  // ===========================================================================

  describe('CRUD Operations', () => {
    describe('addMission', () => {
      it('should add mission to Map', () => {
        const mission = createTestMission({
          name: 'Raid Mission',
          status: MissionStatus.ACTIVE,
          description: 'A detailed mission description',
          startDate: '3025-06-15',
          endDate: '3025-06-30',
          briefing: 'Mission briefing text',
        });
        store.getState().addMission(mission);

        const retrieved = store.getState().getMission(mission.id);
        expect(retrieved).toEqual(mission);
        expect(store.getState().missions.size).toBe(1);
      });

      it('should handle duplicate IDs (overwrites)', () => {
        const mission1 = createTestMission({ id: 'mission-1', name: 'First' });
        const mission2 = createTestMission({ id: 'mission-1', name: 'Second' });

        store.getState().addMission(mission1);
        store.getState().addMission(mission2);

        const retrieved = store.getState().getMission('mission-1');
        expect(retrieved?.name).toBe('Second');
        expect(store.getState().missions.size).toBe(1);
      });
    });

    describe('getAllMissions', () => {
      it('should return all missions as array', () => {
        const mission1 = createTestMission({ name: 'Mission 1' });
        const mission2 = createTestMission({ name: 'Mission 2' });

        store.getState().addMission(mission1);
        store.getState().addMission(mission2);

        const all = store.getState().getAllMissions();
        expect(Array.isArray(all)).toBe(true);
        expect(all).toHaveLength(2);
        expect(all).toContainEqual(mission1);
        expect(all).toContainEqual(mission2);
      });
    });

    describe('clear', () => {
      it('should remove all missions', () => {
        const mission1 = createTestMission();
        const mission2 = createTestMission();
        const mission3 = createTestMission();

        store.getState().addMission(mission1);
        store.getState().addMission(mission2);
        store.getState().addMission(mission3);

        expect(store.getState().missions.size).toBe(3);

        store.getState().clear();

        expect(store.getState().missions.size).toBe(0);
        expect(store.getState().getAllMissions()).toEqual([]);
      });
    });
  });

  // ===========================================================================
  // Persistence
  // ===========================================================================

  describe('Persistence', () => {
    it('should include campaignId in storage key', () => {
      const store1 = createMissionsStore('campaign-1');
      const store2 = createMissionsStore('campaign-2');

      const mission1 = createTestMission({ name: 'Campaign 1 Mission' });
      const mission2 = createTestMission({ name: 'Campaign 2 Mission' });

      store1.getState().addMission(mission1);
      store2.getState().addMission(mission2);

      const stored1 = localStorageMock.getItem('missions-campaign-1');
      const stored2 = localStorageMock.getItem('missions-campaign-2');

      expect(stored1).toBeTruthy();
      expect(stored2).toBeTruthy();
      expect(stored1).not.toBe(stored2);
    });

    it('should serialize missions Map to array', () => {
      const mission = createTestMission({ name: 'Test Mission' });
      store.getState().addMission(mission);

      const stored = localStorageMock.getItem('missions-test-campaign');
      const parsed = JSON.parse(stored!) as {
        state?: {
          missions?: [string, IMission][];
          scenarios?: [string, IScenario][];
        };
      };

      expect(parsed.state?.missions).toBeDefined();
      expect(Array.isArray(parsed.state?.missions)).toBe(true);
      expect(parsed.state?.missions).toHaveLength(1);
      expect(parsed.state?.missions?.[0]).toEqual([
        mission.id,
        expect.any(Object),
      ]);
    });

    it('should deserialize array to Map', () => {
      const mission = createTestMission({ name: 'Test Mission' });
      store.getState().addMission(mission);
      const second = createTestMission({ name: 'Second Mission' });
      store.getState().addMission(second);

      // Create new store instance (simulates page reload)
      const newStore = createMissionsStore('test-campaign');

      expect(newStore.getState().missions).toBeInstanceOf(Map);
      expect(newStore.getState().missions.size).toBe(2);
      expect(newStore.getState().getMission(second.id)?.name).toBe(second.name);

      const retrieved = newStore.getState().getMission(mission.id);
      expect(retrieved).toBeDefined();
      expect(retrieved?.id).toBe(mission.id);
      expect(retrieved?.name).toBe(mission.name);
    });

    it('should rehydrate persisted contract payment terms as Money values', () => {
      const contract = createTestContract({ name: 'Reloaded Contract' });
      store.getState().addMission(contract);

      const stored = localStorageMock.getItem('missions-test-campaign');
      const raw = JSON.parse(stored!) as {
        state?: { missions?: [string, IContract][] };
      };
      expect(
        raw.state?.missions?.[0]?.[1].paymentTerms.basePayment,
      ).not.toBeInstanceOf(Money);

      const newStore = createMissionsStore('test-campaign');
      const retrieved = newStore
        .getState()
        .getMission(contract.id) as IContract;

      expect(retrieved.paymentTerms.basePayment).toBeInstanceOf(Money);
      expect(retrieved.paymentTerms.basePayment.format()).toContain('C-bills');
      expect(retrieved.paymentTerms.successPayment).toBeInstanceOf(Money);
      expect(retrieved.paymentTerms.transportPayment).toBeInstanceOf(Money);
    });

    it('should persist empty Map correctly', () => {
      store.getState().clear();

      const stored = localStorageMock.getItem('missions-test-campaign');
      const parsed = JSON.parse(stored!) as {
        state?: { missions?: [string, IMission][] };
      };
      expect(parsed.state?.missions).toEqual([]);

      // Create new store instance
      const newStore = createMissionsStore('test-campaign');
      expect(newStore.getState().missions.size).toBe(0);
    });

    it('should persist scenarios to localStorage', () => {
      const scenario = createTestScenario({ name: 'Persisted Scenario' });
      store.setState({ scenarios: new Map([[scenario.id, scenario]]) });

      const stored = localStorageMock.getItem('missions-test-campaign');
      const parsed = JSON.parse(stored!) as {
        state?: { scenarios?: [string, IScenario][] };
      };

      expect(parsed.state?.scenarios).toBeDefined();
      expect(Array.isArray(parsed.state?.scenarios)).toBe(true);
      expect(parsed.state?.scenarios).toHaveLength(1);
    });

    it('should deserialize scenarios on reload', () => {
      const scenario = createTestScenario({ name: 'Persisted Scenario' });
      store.setState({ scenarios: new Map([[scenario.id, scenario]]) });

      const newStore = createMissionsStore('test-campaign');

      expect(newStore.getState().scenarios).toBeInstanceOf(Map);
      expect(newStore.getState().scenarios.size).toBe(1);

      const retrieved = newStore.getState().scenarios.get(scenario.id);
      expect(retrieved).toBeDefined();
      expect(retrieved?.name).toBe('Persisted Scenario');
    });
  });

  // ===========================================================================
  // Edge Cases
  // ===========================================================================

  describe('Edge Cases', () => {
    it('should use createMission factory function', () => {
      const mission = createMission({
        id: 'factory-mission',
        name: 'Factory Created Mission',
        status: MissionStatus.ACTIVE,
      });

      store.getState().addMission(mission);

      const retrieved = store.getState().getMission('factory-mission');
      expect(retrieved).toBeDefined();
      expect(retrieved?.name).toBe('Factory Created Mission');
      expect(retrieved?.status).toBe(MissionStatus.ACTIVE);
      expect(retrieved?.createdAt).toBeDefined();
      expect(retrieved?.updatedAt).toBeDefined();
    });

    it('should clear missions without affecting scenarios', () => {
      const mission = createTestMission();
      const scenario = createTestScenario();

      store.getState().addMission(mission);
      store.setState({ scenarios: new Map([[scenario.id, scenario]]) });

      store.getState().clear();

      expect(store.getState().missions.size).toBe(0);
      expect(store.getState().scenarios.size).toBe(1);
    });
  });
});
