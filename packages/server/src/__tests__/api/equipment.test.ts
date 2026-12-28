import type { NextApiRequest, NextApiResponse } from 'next';

/**
 * Tests for /api/equipment endpoint
 */
import { createMocks } from 'node-mocks-http';

import handler from '@/pages/api/equipment';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';

import { parseSuccessResponse, parseErrorResponse } from './apiTestHelpers';

// Mock the equipment lookup service
jest.mock('@/services/equipment/EquipmentLookupService', () => {
  const _mock_equipmentLookupService = {
    initialize: jest.fn(),
    getById: jest.fn(),
    query: jest.fn(),
  };
  return {
    getEquipmentLookupService: () => _mock_equipmentLookupService,
  };
});

const mockGetById = getEquipmentLookupService().getById as jest.Mock;
const mockQuery = getEquipmentLookupService().query as jest.Mock;

describe('/api/equipment', () => {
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
      const data = parseErrorResponse(res);
      expect(data.success).toBe(false);
      expect(data.error).toContain('Method not allowed');
    });
  });

  describe('GET by ID', () => {
    it('should return equipment when found by ID', async () => {
      const mockEquipment = {
        id: 'medium-laser',
        name: 'Medium Laser',
        category: EquipmentCategory.ENERGY_WEAPON,
      };
      mockGetById.mockReturnValue(mockEquipment);

      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'GET',
        query: { id: 'medium-laser' },
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(200);
      const data = parseSuccessResponse(res);
      expect(data.success).toBe(true);
      expect(data.data).toEqual(mockEquipment);
    });

    it('should return 404 when equipment not found', async () => {
      mockGetById.mockReturnValue(null);

      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'GET',
        query: { id: 'non-existent' },
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(404);
      const data = parseErrorResponse(res);
      expect(data.success).toBe(false);
      expect(data.error).toContain('Equipment not found');
    });
  });

  describe('GET with query parameters', () => {
    it('should query equipment without filters', async () => {
      const mockEquipment = [
        { id: 'medium-laser', name: 'Medium Laser' },
        { id: 'ppc', name: 'PPC' },
      ];
      mockQuery.mockReturnValue(mockEquipment);

      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'GET',
        query: {},
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(200);
      const data = parseSuccessResponse(res);
      expect(data.success).toBe(true);
      expect(data.data).toEqual(mockEquipment);
      expect(data.count).toBe(2);
    });

    it.each([
      [
        'rules level',
        { rulesLevel: RulesLevel.STANDARD },
        { rulesLevel: RulesLevel.STANDARD },
      ],
      ['search term', { search: 'laser' }, { nameQuery: 'laser' }],
      ['maxWeight', { maxWeight: '5.5' }, { maxWeight: 5.5 }],
      ['maxSlots', { maxSlots: '3' }, { maxSlots: 3 }],
    ])('should filter by %s', async (_label, query, criteria) => {
      mockQuery.mockReturnValue([]);

      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'GET',
        query,
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(200);
      expect(mockQuery).toHaveBeenCalledWith(expect.objectContaining(criteria));
    });

    it('should combine multiple filters', async () => {
      mockQuery.mockReturnValue([]);

      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'GET',
        query: {
          category: EquipmentCategory.BALLISTIC_WEAPON,
          techBase: TechBase.INNER_SPHERE,
          year: '3050',
        },
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(200);
      expect(mockQuery).toHaveBeenCalledWith({
        category: EquipmentCategory.BALLISTIC_WEAPON,
        techBase: TechBase.INNER_SPHERE,
        year: 3050,
      });
    });

    it.each([
      ['category', { category: 'INVALID_CATEGORY' }],
      ['techBase', { techBase: 'INVALID_TECH' }],
      ['rulesLevel', { rulesLevel: 'INVALID_LEVEL' }],
    ])('should ignore invalid %s values', async (_label, query) => {
      mockQuery.mockReturnValue([]);

      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'GET',
        query,
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(200);
      expect(mockQuery).toHaveBeenCalledWith({});
    });

    it('should handle invalid year values', async () => {
      mockQuery.mockReturnValue([]);

      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'GET',
        query: { year: 'not-a-number' },
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(200);
      expect(mockQuery).toHaveBeenCalledWith({
        year: undefined,
      });
    });
  });

  describe('Error handling', () => {
    it('should return 500 on service error', async () => {
      mockQuery.mockImplementation(() => {
        throw new Error('Database connection failed');
      });

      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'GET',
        query: {},
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(500);
      const data = parseErrorResponse(res);
      expect(data.success).toBe(false);
      expect(data.error).toBe('Database connection failed');
    });

    it('should handle non-Error exceptions', async () => {
      mockQuery.mockImplementation(() => {
        throw 'Unknown error';
      });

      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'GET',
        query: {},
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(500);
      const data = parseErrorResponse(res);
      expect(data.success).toBe(false);
      expect(data.error).toBe('Internal server error');
    });
  });
});
