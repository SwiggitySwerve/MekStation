import type {
  EquipmentRegistryStatus,
  UseEquipmentRegistryResult,
} from '@/hooks/useEquipmentRegistry';

/**
 * A typed `useEquipmentRegistry()` result for hook mocks, so every mock carries
 * the `status` readers branch on. Use it from a mock factory:
 *
 *   jest.mock('@/hooks/useEquipmentRegistry', () => ({
 *     useEquipmentRegistry: () =>
 *       jest
 *         .requireActual('@/__tests__/helpers/equipmentRegistryHook.test-helpers')
 *         .equipmentRegistryHookResult('ready'),
 *   }));
 */
export function equipmentRegistryHookResult(
  status: EquipmentRegistryStatus,
  error: Error | null = status === 'failed'
    ? new Error("Can't load equipment data")
    : null,
): UseEquipmentRegistryResult {
  return {
    status,
    isReady: status === 'ready',
    error,
    recheckReady: jest.fn(),
    retry: jest.fn(),
  };
}
