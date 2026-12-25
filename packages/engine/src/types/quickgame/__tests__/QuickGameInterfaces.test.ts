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
  });
});
