/**
 * Quick Game Interfaces Tests
 * Tests for quick game type definitions and factory functions.
 */

import { createQuickGameInstance } from '../QuickGameInterfaces';

describe('createQuickGameInstance', () => {
  describe('scenario config year field', () => {
    it('should set default year to 3025 (Late Succession Wars)', () => {
      const instance = createQuickGameInstance();

      expect(instance.scenarioConfig.year).toBe(3025);
    });

    it('should create instance with all required scenario config fields', () => {
      const instance = createQuickGameInstance();

      expect(instance.scenarioConfig).toHaveProperty('difficulty');
      expect(instance.scenarioConfig).toHaveProperty('modifierCount');
      expect(instance.scenarioConfig).toHaveProperty('allowNegativeModifiers');
      expect(instance.scenarioConfig).toHaveProperty('year');
    });

    it('should have year field with correct default value', () => {
      const instance = createQuickGameInstance();

      expect(typeof instance.scenarioConfig.year).toBe('number');
      expect(instance.scenarioConfig.year).toEqual(3025);
    });
  });
});
