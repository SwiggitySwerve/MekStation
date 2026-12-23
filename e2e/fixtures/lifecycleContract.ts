/**
 * A contract stamped with contract rules version 2, in its stored (JSON) form,
 * for specs that write it to the server and check who may read it back (S1b).
 *
 * The serialized shape of `stagedContract()` in
 * `packages/engine/src/lib/campaign/contracts/__tests__/contractCompletion.fixtures.ts`; e2e
 * modules may not import app modules, so the stored form is written out here.
 */
export function storedContractRulesV2(): Record<string, unknown> {
  return {
    id: 'contract-s1',
    name: 'S1',
    type: 'contract',
    status: 'Active',
    systemId: 'terra',
    scenarioIds: [],
    employerId: 'davion',
    targetId: 'liao',
    salvageRights: 'None',
    commandRights: 'Independent',
    startDate: '3025-01-01T00:00:00.000Z',
    endDate: '3025-04-01T00:00:00.000Z',
    createdAt: '3025-01-01T00:00:00.000Z',
    updatedAt: '3025-01-01T00:00:00.000Z',
    paymentTerms: {
      basePayment: 100.01,
      successPayment: 0.71,
      partialPayment: 0.37,
      failurePayment: 0.11,
      salvagePercent: 0,
      transportPayment: 0.05,
      supportPayment: 0.03,
    },
    lifecycleRulesVersion: 2,
    lifecycle: {
      termDays: 90,
      results: [],
      installments: { paidThrough: 0, creditedCents: 0 },
    },
  };
}
