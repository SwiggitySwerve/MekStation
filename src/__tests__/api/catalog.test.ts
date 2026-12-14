import type { NextApiRequest, NextApiResponse } from 'next';

/**
 * Tests for /api/catalog endpoint
 */
import { createMocks } from 'node-mocks-http';

import type { IUnitMetadata } from '@/types/unit/BattleMechInterfaces';

import handler from '@/pages/api/catalog';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';

interface ApiResponse {
  success: boolean;
  data?: Array<IUnitMetadata & { bv?: number }>;
  error?: string;
  count?: number;
}

// Mock the server Node canonical unit service
jest.mock('@/services/units/NodeCanonicalUnitService', () => {
  const _mock_nodeCanonicalUnitService = {
    getIndexWithBV: jest.fn(),
  };
  return {
    getNodeCanonicalUnitService: () => _mock_nodeCanonicalUnitService,
  };
});

const mockGetIndexWithBV = getNodeCanonicalUnitService()
  .getIndexWithBV as jest.Mock;

describe('/api/catalog', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('GET method validation', () => {
    it('should reject non-GET requests', async () => {
      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'POST',
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(405);
      const data = JSON.parse(res._getData() as string) as {
        success: boolean;
        error: string;
      };
      expect(data.success).toBe(false);
      expect(data.error).toContain('Method not allowed');
    });

    it('should reject PUT requests', async () => {
      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'PUT',
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(405);
    });
  });

  describe('GET full catalog', () => {
    it('should return full unit index', async () => {
      const mockIndex = [
        {
          id: '1',
          name: 'Atlas AS7-D',
          chassis: 'Atlas',
          variant: 'AS7-D',
          bv: 1897,
        },
        {
          id: '2',
          name: 'Locust LCT-1V',
          chassis: 'Locust',
          variant: 'LCT-1V',
          bv: 0,
        },
      ];
      mockGetIndexWithBV.mockResolvedValue(mockIndex);

      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'GET',
        query: {},
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(200);
      expect(mockGetIndexWithBV).toHaveBeenCalledWith({
        family: 'battlemechs',
      });
      const data = JSON.parse(res._getData() as string) as {
        success: boolean;
        data: unknown[];
        count: number;
      };
      expect(data.success).toBe(true);
      expect(data.data).toEqual(mockIndex);
      expect(data.count).toBe(2);
    });

    it('should return BV-enriched index for non-mech families', async () => {
      const mockIndex = [
        {
          id: 'ac-2-carrier',
          family: 'vehicles',
          name: 'AC/2 Carrier ',
          chassis: 'AC/2 Carrier',
          variant: '',
          bv: 416,
        },
      ];
      mockGetIndexWithBV.mockResolvedValue(mockIndex);

      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'GET',
        query: { family: 'vehicles' },
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(200);
      expect(mockGetIndexWithBV).toHaveBeenCalledWith({ family: 'vehicles' });
      const data = JSON.parse(res._getData() as string) as ApiResponse;
      expect(data.success).toBe(true);
      expect(data.data).toEqual(mockIndex);
      expect(data.count).toBe(1);
    });
  });

  describe('GET with search', () => {
    it('should filter by name', async () => {
      const mockIndex = [
        { id: '1', name: 'Atlas AS7-D', chassis: 'Atlas', variant: 'AS7-D' },
        {
          id: '2',
          name: 'Locust LCT-1V',
          chassis: 'Locust',
          variant: 'LCT-1V',
        },
        {
          id: '3',
          name: 'Marauder MAD-3R',
          chassis: 'Marauder',
          variant: 'MAD-3R',
        },
      ];
      mockGetIndexWithBV.mockResolvedValue(mockIndex);

      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'GET',
        query: { search: 'atlas' },
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(200);
      const data = JSON.parse(res._getData() as string) as ApiResponse;
      expect(data.count).toBe(1);
      expect(data.data?.[0].chassis).toBe('Atlas');
    });

    it('should be case-insensitive', async () => {
      const mockIndex = [
        { id: '1', name: 'Atlas AS7-D', chassis: 'Atlas', variant: 'AS7-D' },
      ];
      mockGetIndexWithBV.mockResolvedValue(mockIndex);

      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'GET',
        query: { search: 'ATLAS' },
      });

      await handler(req, res);

      const data = JSON.parse(res._getData() as string) as ApiResponse;
      expect(data.count).toBe(1);
    });

    it('should search by chassis', async () => {
      const mockIndex = [
        { id: '1', name: 'Atlas AS7-D', chassis: 'Atlas', variant: 'AS7-D' },
        { id: '2', name: 'Atlas AS7-K', chassis: 'Atlas', variant: 'AS7-K' },
        {
          id: '3',
          name: 'Marauder MAD-3R',
          chassis: 'Marauder',
          variant: 'MAD-3R',
        },
      ];
      mockGetIndexWithBV.mockResolvedValue(mockIndex);

      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'GET',
        query: { search: 'atlas' },
      });

      await handler(req, res);

      const data = JSON.parse(res._getData() as string) as ApiResponse;
      expect(data.count).toBe(2);
    });

    it('should search by variant', async () => {
      const mockIndex = [
        { id: '1', name: 'Atlas AS7-D', chassis: 'Atlas', variant: 'AS7-D' },
        {
          id: '2',
          name: 'Marauder MAD-3R',
          chassis: 'Marauder',
          variant: 'MAD-3R',
        },
      ];
      mockGetIndexWithBV.mockResolvedValue(mockIndex);

      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'GET',
        query: { search: 'MAD' },
      });

      await handler(req, res);

      const data = JSON.parse(res._getData() as string) as ApiResponse;
      expect(data.count).toBe(1);
      expect(data.data?.[0].variant).toBe('MAD-3R');
    });

    it('should return empty array when no matches', async () => {
      const mockIndex = [
        { id: '1', name: 'Atlas AS7-D', chassis: 'Atlas', variant: 'AS7-D' },
      ];
      mockGetIndexWithBV.mockResolvedValue(mockIndex);

      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'GET',
        query: { search: 'nonexistent' },
      });

      await handler(req, res);

      const data = JSON.parse(res._getData() as string) as ApiResponse;
      expect(data.count).toBe(0);
      expect(data.data).toHaveLength(0);
    });
  });

  describe('Error handling', () => {
    it('should return 500 on service error', async () => {
      mockGetIndexWithBV.mockRejectedValue(new Error('Service unavailable'));

      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'GET',
        query: {},
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(500);
      const data = JSON.parse(res._getData() as string) as ApiResponse;
      expect(data.success).toBe(false);
      expect(data.error).toBe('Service unavailable');
    });

    it('should handle non-Error exceptions', async () => {
      mockGetIndexWithBV.mockRejectedValue('Unknown error');

      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'GET',
        query: {},
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(500);
      const data = JSON.parse(res._getData() as string) as ApiResponse;
      expect(data.error).toBe('Internal server error');
    });
  });
});
