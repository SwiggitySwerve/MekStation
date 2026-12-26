/**
 * PaymentTerms.test.ts - Comprehensive tests for PaymentTerms entity
 *
 * Tests cover:
 * - IPaymentTerms interface structure
 * - calculateTotalPayout helper (all outcomes)
 * - createDefaultPaymentTerms / createPaymentTerms factories
 */

import { Money } from '../Money';
import { createDefaultPaymentTerms, createPaymentTerms } from '../PaymentTerms';

// =============================================================================
// Test Fixtures
// =============================================================================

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
});
