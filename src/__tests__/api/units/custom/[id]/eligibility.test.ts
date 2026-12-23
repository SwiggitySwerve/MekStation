/**
 * GET /api/units/custom/[id]/eligibility
 *
 * @spec openspec/changes/enable-saved-custom-unit-combat/specs/custom-unit-combat/spec.md
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';

import handler from '@/pages/api/units/custom/[id]/eligibility';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { readSavedDesignEligibility } from '@/services/units/savedDesignEligibility';

jest.mock('@/services/persistence/SQLiteService');
jest.mock('@/services/units/savedDesignEligibility');

const mockRead = readSavedDesignEligibility as jest.MockedFunction<
  typeof readSavedDesignEligibility
>;
const mockSQLite = getSQLiteService as jest.MockedFunction<
  typeof getSQLiteService
>;

const eligible = {
  designId: 'custom-1',
  name: 'Atlas AS7-X',
  unitType: 'BattleMech',
  currentVersion: 3,
  combat: { eligible: true as const, message: 'Ready.' },
  solo: { eligible: true as const, message: 'Can join.' },
};

function call(method: string, query: Record<string, unknown>) {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: method as 'GET',
    query,
  });
  handler(req, res);
  return res;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSQLite.mockReturnValue({
    initialize: jest.fn(),
  } as unknown as ReturnType<typeof getSQLiteService>);
});

it('returns the eligibility the service computed, uncached', () => {
  mockRead.mockReturnValue(eligible);
  const res = call('GET', { id: 'custom-1' });
  expect(res._getStatusCode()).toBe(200);
  expect(res._getJSONData()).toEqual(eligible);
  expect(res.getHeader('Cache-Control')).toBe('no-store');
  expect(mockRead).toHaveBeenCalledWith('custom-1');
});

it('returns 404 when the id is not a saved design', () => {
  mockRead.mockReturnValue(null);
  const res = call('GET', { id: 'atlas-as7-d' });
  expect(res._getStatusCode()).toBe(404);
  expect(res._getJSONData()).toEqual({ error: 'Saved design not found' });
});

it.each([[{}], [{ id: '' }], [{ id: ['a', 'b'] }]])(
  'refuses a missing or repeated id %p',
  (query) => {
    const res = call('GET', query);
    expect(res._getStatusCode()).toBe(400);
    expect(mockRead).not.toHaveBeenCalled();
  },
);

it('refuses other methods before reading', () => {
  const res = call('POST', { id: 'custom-1' });
  expect(res._getStatusCode()).toBe(405);
  expect(res.getHeader('Allow')).toEqual(['GET']);
  expect(mockRead).not.toHaveBeenCalled();
});

it('reports a database that will not open', () => {
  mockSQLite.mockReturnValue({
    initialize: () => {
      throw new Error('locked');
    },
  } as unknown as ReturnType<typeof getSQLiteService>);
  const res = call('GET', { id: 'custom-1' });
  expect(res._getStatusCode()).toBe(500);
  expect(mockRead).not.toHaveBeenCalled();
});

it('reports a failed check as a server error', () => {
  mockRead.mockImplementation(() => {
    throw new Error('boom');
  });
  const res = call('GET', { id: 'custom-1' });
  expect(res._getStatusCode()).toBe(500);
  expect(res._getJSONData()).toEqual({ error: 'boom' });
});
