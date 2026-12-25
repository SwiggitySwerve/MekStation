/**
 * Tests for the createScenario factory.
 */

import { ScenarioStatus } from '../enums/ScenarioStatus';
import { type IObjective, createScenario } from '../Scenario';

// =============================================================================
// Test Fixtures
// =============================================================================

function createTestObjective(overrides?: Partial<IObjective>): IObjective {
  return {
    id: 'obj-001',
    description: 'Destroy enemy command lance',
    type: 'Destroy',
    completed: false,
    required: true,
    ...overrides,
  };
}

describe('Scenario System', () => {
  describe('Factory Functions', () => {
    describe('createScenario', () => {
      it('should create scenario with required fields', () => {
        const scenario = createScenario({
          id: 'scenario-001',
          name: 'Supply Depot Raid',
          missionId: 'mission-001',
        });

        expect(scenario.id).toBe('scenario-001');
        expect(scenario.name).toBe('Supply Depot Raid');
        expect(scenario.missionId).toBe('mission-001');
        expect(scenario.status).toBe(ScenarioStatus.PENDING);
        expect(scenario.deployedForceIds).toEqual([]);
        expect(scenario.objectives).toEqual([]);
        expect(scenario.terrainType).toBe('Plains');
        expect(scenario.mapSize).toEqual({ width: 30, height: 20 });
        expect(scenario.opponentForceDescription).toBe('Unknown forces');
      });

      it('should set timestamps', () => {
        const before = new Date().toISOString();
        const scenario = createScenario({
          id: 'test',
          name: 'Test',
          missionId: 'mission-001',
        });
        const after = new Date().toISOString();

        expect(scenario.createdAt >= before).toBe(true);
        expect(scenario.createdAt <= after).toBe(true);
        expect(scenario.updatedAt).toBe(scenario.createdAt);
      });

      it('should accept optional fields', () => {
        const obj = createTestObjective();
        const scenario = createScenario({
          id: 'scenario-001',
          name: 'Test',
          missionId: 'mission-001',
          status: ScenarioStatus.CURRENT,
          deployedForceIds: ['force-1'],
          objectives: [obj],
          terrainType: 'Desert',
          mapSize: { width: 50, height: 40 },
          opponentForceDescription: 'Heavy lance',
          date: '3025-06-20',
          report: 'After-action report',
        });

        expect(scenario.status).toBe(ScenarioStatus.CURRENT);
        expect(scenario.deployedForceIds).toEqual(['force-1']);
        expect(scenario.objectives).toHaveLength(1);
        expect(scenario.terrainType).toBe('Desert');
        expect(scenario.mapSize).toEqual({ width: 50, height: 40 });
        expect(scenario.opponentForceDescription).toBe('Heavy lance');
        expect(scenario.date).toBe('3025-06-20');
        expect(scenario.report).toBe('After-action report');
      });

      it('should create independent instances', () => {
        const s1 = createScenario({ id: 's1', name: 'S1', missionId: 'm1' });
        const s2 = createScenario({ id: 's2', name: 'S2', missionId: 'm1' });

        expect(s1).not.toBe(s2);
        expect(s1.id).not.toBe(s2.id);
      });
    });
  });
});
