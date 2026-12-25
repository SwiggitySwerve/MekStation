/**
 * PaymentTerms.test.ts - Comprehensive tests for PaymentTerms entity
 *
 * Tests cover:
 * - IPaymentTerms interface structure
 * - calculateTotalPayout helper (all outcomes)
 * - createDefaultPaymentTerms / createPaymentTerms factories
 */

import { Money } from '../Money';
import {
  type IPaymentTerms,
  calculateTotalPayout,
  createDefaultPaymentTerms,
  createPaymentTerms,
} from '../PaymentTerms';

// =============================================================================
// Test Fixtures
// =============================================================================

function createTestTerms(overrides?: Partial<IPaymentTerms>): IPaymentTerms {
  return {
    basePayment: new Money(500000),
    successPayment: new Money(250000),
    partialPayment: new Money(100000),
    failurePayment: new Money(0),
    salvagePercent: 50,
    transportPayment: new Money(75000),
    supportPayment: new Money(25000),
    ...overrides,
  };
}

// =============================================================================
// IPaymentTerms Interface Tests
// =============================================================================

describe('PaymentTerms System', () => {
  describe('calculateTotalPayout', () => {
    it('should calculate success payout correctly', () => {
      const terms = createTestTerms();
      const payout = calculateTotalPayout(terms, 'success');

      // base(500000) + success(250000) + transport(75000) + support(25000) = 850000
      expect(payout.amount).toBe(850000);
    });

    it('should calculate partial payout correctly', () => {
      const terms = createTestTerms();
      const payout = calculateTotalPayout(terms, 'partial');

      // base(500000) + partial(100000) + transport(75000) + support(25000) = 700000
      expect(payout.amount).toBe(700000);
    });

    it('should calculate failure payout correctly', () => {
      const terms = createTestTerms();
      const payout = calculateTotalPayout(terms, 'failure');

      // base(500000) + failure(0) + transport(75000) + support(25000) = 600000
      expect(payout.amount).toBe(600000);
    });

    it('should handle all-zero terms', () => {
      const terms = createDefaultPaymentTerms();
      const payout = calculateTotalPayout(terms, 'success');

      expect(payout.amount).toBe(0);
    });

    it('should handle terms with only base payment', () => {
      const terms = createPaymentTerms({
        basePayment: new Money(1000000),
      });
      const payout = calculateTotalPayout(terms, 'success');

      expect(payout.amount).toBe(1000000);
    });

    it('should handle terms with failure payment', () => {
      const terms = createTestTerms({
        failurePayment: new Money(50000),
      });
      const payout = calculateTotalPayout(terms, 'failure');

      // base(500000) + failure(50000) + transport(75000) + support(25000) = 650000
      expect(payout.amount).toBe(650000);
    });

    it('should always include transport and support', () => {
      const terms = createPaymentTerms({
        transportPayment: new Money(100000),
        supportPayment: new Money(50000),
      });

      const successPayout = calculateTotalPayout(terms, 'success');
      const failurePayout = calculateTotalPayout(terms, 'failure');

      // Both should include transport + support = 150000
      expect(successPayout.amount).toBe(150000);
      expect(failurePayout.amount).toBe(150000);
    });
  });
});
