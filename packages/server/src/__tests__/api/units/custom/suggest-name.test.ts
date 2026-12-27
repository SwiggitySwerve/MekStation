/**
 * Tests for Suggest Clone Name API
 *
 * POST /api/units/custom/suggest-name
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';

import handler from '@/pages/api/units/custom/suggest-name';

// Response types for type-safe assertions
interface ErrorResponse {
  error: string;
}

interface SuggestNameResponse {
  suggestedChassis: string;
  suggestedVariant: string;
}

// Mock SQLiteService
jest.mock('@/services/persistence/SQLiteService', () => ({
  getSQLiteService: jest.fn(() => ({
    initialize: jest.fn(),
    isInitialized: jest.fn().mockReturnValue(true),
  })),
}));

// Mock UnitRepository
const mockSuggestCloneName = jest.fn();

jest.mock('@/services/units/UnitRepository', () => ({
  getUnitRepository: jest.fn(() => ({
    suggestCloneName: mockSuggestCloneName,
  })),
}));

describe('POST /api/units/custom/suggest-name', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSuggestCloneName.mockReturnValue({
      suggestedChassis: 'Atlas',
      suggestedVariant: 'AS7-D Custom',
    });
  });

  it('should return 405 for non-POST methods', async () => {
    const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
      method: 'GET',
    });

    await handler(req, res);

    expect(res._getStatusCode()).toBe(405);
    expect(res._getJSONData()).toEqual({ error: 'Method GET Not Allowed' });
  });

  it.each([
    ['chassis', { variant: 'AS7-D' }],
    ['variant', { chassis: 'Atlas' }],
  ])('should return 400 if %s is missing', async (_field, body) => {
    const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
      method: 'POST',
      body,
    });

    await handler(req, res);

    expect(res._getStatusCode()).toBe(400);
    expect((res._getJSONData() as ErrorResponse).error).toContain(
      'Missing required fields',
    );
  });

  it('should return the suggested name', async () => {
    const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
      method: 'POST',
      body: { chassis: 'Atlas', variant: 'AS7-D' },
    });

    await handler(req, res);

    expect(res._getStatusCode()).toBe(200);
    expect(res._getJSONData() as SuggestNameResponse).toEqual({
      suggestedChassis: 'Atlas',
      suggestedVariant: 'AS7-D Custom',
    });
  });

  it('should return a numbered suggestion', async () => {
    mockSuggestCloneName.mockReturnValue({
      suggestedChassis: 'Atlas',
      suggestedVariant: 'AS7-D (2)',
    });

    const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
      method: 'POST',
      body: { chassis: 'Atlas', variant: 'AS7-D' },
    });

    await handler(req, res);

    expect(res._getStatusCode()).toBe(200);
    expect(res._getJSONData() as SuggestNameResponse).toEqual({
      suggestedChassis: 'Atlas',
      suggestedVariant: 'AS7-D (2)',
    });
  });

  it('should handle repository errors', async () => {
    mockSuggestCloneName.mockImplementation(() => {
      throw new Error('Database error');
    });

    const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
      method: 'POST',
      body: { chassis: 'Atlas', variant: 'AS7-D' },
    });

    await handler(req, res);

    expect(res._getStatusCode()).toBe(500);
    expect((res._getJSONData() as ErrorResponse).error).toBe('Database error');
  });

  it('should call suggestCloneName with correct parameters', async () => {
    const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
      method: 'POST',
      body: { chassis: 'Timber Wolf', variant: 'Prime' },
    });

    await handler(req, res);

    expect(mockSuggestCloneName).toHaveBeenCalledWith('Timber Wolf', 'Prime');
  });
});
