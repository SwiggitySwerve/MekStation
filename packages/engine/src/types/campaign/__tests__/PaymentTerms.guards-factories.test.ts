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
  describe('createDefaultPaymentTerms', () => {
    it('should create terms with all zero values', () => {
      const terms = createDefaultPaymentTerms();

      expect(terms.basePayment.amount).toBe(0);
      expect(terms.successPayment.amount).toBe(0);
      expect(terms.partialPayment.amount).toBe(0);
      expect(terms.failurePayment.amount).toBe(0);
      expect(terms.salvagePercent).toBe(0);
      expect(terms.transportPayment.amount).toBe(0);
      expect(terms.supportPayment.amount).toBe(0);
    });

    it('should create new instance each time', () => {
      const terms1 = createDefaultPaymentTerms();
      const terms2 = createDefaultPaymentTerms();

      expect(terms1).not.toBe(terms2);
    });
  });

  describe('createPaymentTerms', () => {
    it('should create terms with specified values', () => {
      const terms = createPaymentTerms({
        basePayment: new Money(500000),
        successPayment: new Money(250000),
        salvagePercent: 50,
      });

      expect(terms.basePayment.amount).toBe(500000);
      expect(terms.successPayment.amount).toBe(250000);
      expect(terms.salvagePercent).toBe(50);
    });

    it('should default missing fields to zero', () => {
      const terms = createPaymentTerms({
        basePayment: new Money(500000),
      });

      expect(terms.basePayment.amount).toBe(500000);
      expect(terms.successPayment.amount).toBe(0);
      expect(terms.partialPayment.amount).toBe(0);
      expect(terms.failurePayment.amount).toBe(0);
      expect(terms.salvagePercent).toBe(0);
      expect(terms.transportPayment.amount).toBe(0);
      expect(terms.supportPayment.amount).toBe(0);
    });

    it('should create terms with no arguments', () => {
      const terms = createPaymentTerms();

      expect(terms.basePayment.amount).toBe(0);
      expect(terms.salvagePercent).toBe(0);
    });

    it('should create terms with all fields specified', () => {
      const terms = createPaymentTerms({
        basePayment: new Money(500000),
        successPayment: new Money(250000),
        partialPayment: new Money(100000),
        failurePayment: new Money(50000),
        salvagePercent: 75,
        transportPayment: new Money(80000),
        supportPayment: new Money(30000),
      });

      expect(terms.basePayment.amount).toBe(500000);
      expect(terms.successPayment.amount).toBe(250000);
      expect(terms.partialPayment.amount).toBe(100000);
      expect(terms.failurePayment.amount).toBe(50000);
      expect(terms.salvagePercent).toBe(75);
      expect(terms.transportPayment.amount).toBe(80000);
      expect(terms.supportPayment.amount).toBe(30000);
    });
  });

  describe('Integration', () => {
    it('should calculate payout difference between outcomes', () => {
      const terms = createTestTerms();

      const successPayout = calculateTotalPayout(terms, 'success');
      const partialPayout = calculateTotalPayout(terms, 'partial');
      const failurePayout = calculateTotalPayout(terms, 'failure');

      expect(successPayout.amount).toBeGreaterThan(partialPayout.amount);
      expect(partialPayout.amount).toBeGreaterThan(failurePayout.amount);
    });

    it('should handle realistic contract scenario', () => {
      const terms = createPaymentTerms({
        basePayment: new Money(2000000),
        successPayment: new Money(1000000),
        partialPayment: new Money(500000),
        failurePayment: new Money(200000),
        salvagePercent: 40,
        transportPayment: new Money(300000),
        supportPayment: new Money(100000),
      });

      // Success: 2000000 + 1000000 + 300000 + 100000 = 3400000
      expect(calculateTotalPayout(terms, 'success').amount).toBe(3400000);

      // Partial: 2000000 + 500000 + 300000 + 100000 = 2900000
      expect(calculateTotalPayout(terms, 'partial').amount).toBe(2900000);

      // Failure: 2000000 + 200000 + 300000 + 100000 = 2600000
      expect(calculateTotalPayout(terms, 'failure').amount).toBe(2600000);
    });
  });
});
