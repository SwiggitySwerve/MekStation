/**
 * Forces Store Tests
 *
 * Comprehensive test suite for useForcesStore with CRUD, queries,
 * persistence, and Map serialization coverage.
 */

import { ForceRole, FormationLevel } from '@/types/campaign/enums';
import { IForce } from '@/types/campaign/Force';

import { createForcesStore } from '../useForcesStore';

// =============================================================================
// Test Data Helpers
// =============================================================================

let forceIdCounter = 0;

const createTestForce = (overrides?: Partial<IForce>): IForce => {
  const id = `force-${Date.now()}-${forceIdCounter++}`;
  const now = new Date().toISOString();

  return {
    id,
    name: 'Test Force',
    parentForceId: undefined,
    subForceIds: [],
    unitIds: [],
    forceType: ForceRole.STANDARD,
    formationLevel: FormationLevel.LANCE,
    createdAt: now,
    updatedAt: now,
    ...overrides,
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

describe('useForcesStore', () => {
  let store: ReturnType<typeof createForcesStore>;

  beforeEach(() => {
    forceIdCounter = 0;
    localStorageMock.clear();
    store = createForcesStore('test-campaign');
  });

  // ===========================================================================
  // Store Creation
  // ===========================================================================

  // ===========================================================================
  // CRUD Operations
  // ===========================================================================

  describe('CRUD Operations', () => {
    describe('addForce', () => {
      it('should add force to Map', () => {
        const force = createTestForce({
          name: 'Alpha Lance',
          unitIds: ['mech-1', 'mech-2', 'mech-3', 'mech-4'],
          commanderId: 'person-commander',
        });
        store.getState().addForce(force);

        const retrieved = store.getState().getForce(force.id);
        expect(retrieved).toEqual(force);
        expect(store.getState().forces.size).toBe(1);
      });

      it('should handle duplicate IDs (overwrites)', () => {
        const force1 = createTestForce({ id: 'force-1', name: 'First' });
        const force2 = createTestForce({ id: 'force-1', name: 'Second' });

        store.getState().addForce(force1);
        store.getState().addForce(force2);

        const retrieved = store.getState().getForce('force-1');
        expect(retrieved?.name).toBe('Second');
        expect(store.getState().forces.size).toBe(1);
      });
    });

    describe('removeForce', () => {
      it('should remove force from Map', () => {
        const force = createTestForce();
        store.getState().addForce(force);
        expect(store.getState().forces.size).toBe(1);

        store.getState().removeForce(force.id);
        expect(store.getState().forces.size).toBe(0);
        expect(store.getState().getForce(force.id)).toBeUndefined();
      });

      it('should handle non-existent ID (no-op)', () => {
        const force = createTestForce();
        store.getState().addForce(force);

        store.getState().removeForce('non-existent-id');
        expect(store.getState().forces.size).toBe(1);
      });
    });

    describe('updateForce', () => {
      it('should update updatedAt timestamp', async () => {
        const force = createTestForce();
        const originalUpdatedAt = force.updatedAt;
        store.getState().addForce(force);

        // Wait 10ms to ensure timestamp changes
        await new Promise((resolve) => setTimeout(resolve, 10));
        store.getState().updateForce(force.id, { name: 'New Name' });

        const updated = store.getState().getForce(force.id);
        expect(updated?.updatedAt).not.toBe(originalUpdatedAt);
        expect(updated?.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      });

      it('should handle partial updates', () => {
        const force = createTestForce({
          name: 'Alpha Lance',
          forceType: ForceRole.STANDARD,
          formationLevel: FormationLevel.LANCE,
        });
        store.getState().addForce(force);

        store.getState().updateForce(force.id, { forceType: ForceRole.RECON });

        const updated = store.getState().getForce(force.id);
        expect(updated?.name).toBe('Alpha Lance');
        expect(updated?.forceType).toBe(ForceRole.RECON);
        expect(updated?.formationLevel).toBe(FormationLevel.LANCE);
      });

      it('should handle non-existent ID (no-op)', () => {
        const force = createTestForce();
        store.getState().addForce(force);

        store.getState().updateForce('non-existent-id', { name: 'New Name' });

        // Original force unchanged
        const retrieved = store.getState().getForce(force.id);
        expect(retrieved).toEqual(force);
      });
    });

    describe('getAllForces', () => {
      it('should return all forces as array', () => {
        const force1 = createTestForce({ name: 'Force 1' });
        const force2 = createTestForce({ name: 'Force 2' });

        store.getState().addForce(force1);
        store.getState().addForce(force2);

        const all = store.getState().getAllForces();
        expect(Array.isArray(all)).toBe(true);
        expect(all).toHaveLength(2);
        expect(all).toContainEqual(force1);
        expect(all).toContainEqual(force2);
      });
    });

    describe('clear', () => {
      it('should remove all forces', () => {
        const force1 = createTestForce();
        const force2 = createTestForce();
        const force3 = createTestForce();

        store.getState().addForce(force1);
        store.getState().addForce(force2);
        store.getState().addForce(force3);

        expect(store.getState().forces.size).toBe(3);

        store.getState().clear();

        expect(store.getState().forces.size).toBe(0);
        expect(store.getState().getAllForces()).toEqual([]);
      });
    });
  });

  // ===========================================================================
  // Query Methods
  // ===========================================================================

  describe('Query Methods', () => {
    describe('getSubForces', () => {
      it('should return sub-forces of a parent', () => {
        const parent = createTestForce({ id: 'parent', name: 'Parent' });
        const child1 = createTestForce({
          id: 'child-1',
          name: 'Child 1',
          parentForceId: 'parent',
        });
        const child2 = createTestForce({
          id: 'child-2',
          name: 'Child 2',
          parentForceId: 'parent',
        });
        const unrelated = createTestForce({
          id: 'unrelated',
          name: 'Unrelated',
        });

        store.getState().addForce(parent);
        store.getState().addForce(child1);
        store.getState().addForce(child2);
        store.getState().addForce(unrelated);

        const subForces = store.getState().getSubForces('parent');
        expect(subForces).toHaveLength(2);
        expect(subForces).toContainEqual(child1);
        expect(subForces).toContainEqual(child2);
      });
    });

    describe('getRootForce', () => {
      it('should return force with no parent', () => {
        const root = createTestForce({
          id: 'root',
          name: 'Root Force',
          parentForceId: undefined,
        });
        const child = createTestForce({
          id: 'child',
          name: 'Child Force',
          parentForceId: 'root',
        });

        store.getState().addForce(root);
        store.getState().addForce(child);

        const rootForce = store.getState().getRootForce();
        expect(rootForce).toEqual(root);
      });
    });
  });

  // ===========================================================================
  // Persistence
  // ===========================================================================

  describe('Persistence', () => {
    it('should include campaignId in storage key', () => {
      const store1 = createForcesStore('campaign-1');
      const store2 = createForcesStore('campaign-2');

      const force1 = createTestForce({ name: 'Campaign 1 Force' });
      const force2 = createTestForce({ name: 'Campaign 2 Force' });

      store1.getState().addForce(force1);
      store2.getState().addForce(force2);

      const stored1 = localStorageMock.getItem('forces-campaign-1');
      const stored2 = localStorageMock.getItem('forces-campaign-2');

      expect(stored1).toBeTruthy();
      expect(stored2).toBeTruthy();
      expect(stored1).not.toBe(stored2);
    });

    it('should serialize Map to array', () => {
      const force = createTestForce({ name: 'Test Force' });
      store.getState().addForce(force);

      const stored = localStorageMock.getItem('forces-test-campaign');
      const parsed = JSON.parse(stored!) as {
        state?: { forces?: [string, IForce][] };
      };

      expect(parsed.state?.forces).toBeDefined();
      expect(Array.isArray(parsed.state?.forces)).toBe(true);
      expect(parsed.state?.forces).toHaveLength(1);
      expect(parsed.state?.forces?.[0]).toEqual([force.id, expect.any(Object)]);
    });

    it('should deserialize array to Map', () => {
      const force = createTestForce({ name: 'Test Force' });
      store.getState().addForce(force);
      const second = createTestForce({ name: 'Second Force' });
      store.getState().addForce(second);

      // Create new store instance (simulates page reload)
      const newStore = createForcesStore('test-campaign');

      expect(newStore.getState().forces).toBeInstanceOf(Map);
      expect(newStore.getState().forces.size).toBe(2);
      expect(newStore.getState().getForce(second.id)?.name).toBe(second.name);

      const retrieved = newStore.getState().getForce(force.id);
      expect(retrieved).toBeDefined();
      expect(retrieved?.id).toBe(force.id);
      expect(retrieved?.name).toBe(force.name);
    });

    it('should persist empty Map correctly', () => {
      store.getState().clear();

      const stored = localStorageMock.getItem('forces-test-campaign');
      const parsed = JSON.parse(stored!) as {
        state?: { forces?: [string, IForce][] };
      };
      expect(parsed.state?.forces).toEqual([]);

      // Create new store instance
      const newStore = createForcesStore('test-campaign');
      expect(newStore.getState().forces.size).toBe(0);
    });
  });
});
