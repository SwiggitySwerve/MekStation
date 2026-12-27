import type { NextApiRequest, NextApiResponse } from 'next';

/**
 * Tests for /api/equipment/catalog endpoint
 */
import { createMocks } from 'node-mocks-http';

import handler from '@/pages/api/equipment/catalog';

import { parseSuccessResponse, parseErrorResponse } from '../apiTestHelpers';

// Mock the equipment lookup service. The route calls the getter only inside the
// handler, after `mockLookupService` is set.
const mockLookupService = {
  initialize: jest.fn().mockResolvedValue(undefined),
  getAllEquipment: jest.fn(),
  getAllWeapons: jest.fn(),
  getAllAmmunition: jest.fn(),
  getDataSource: jest.fn().mockReturnValue('json'),
};
jest.mock('@/services/equipment/EquipmentLookupService', () => ({
  getEquipmentLookupService: () => mockLookupService,
}));

const mockGetAllEquipment = mockLookupService.getAllEquipment;
const mockGetAllWeapons = mockLookupService.getAllWeapons;
const mockGetAllAmmunition = mockLookupService.getAllAmmunition;

describe('/api/equipment/catalog', () => {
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

  describe('GET all equipment', () => {
    it('should return all equipment when no type specified', async () => {
      const mockEquipment = [
        { id: 'medium-laser', name: 'Medium Laser', category: 'weapon' },
        { id: 'srm-ammo', name: 'SRM Ammo', category: 'ammunition' },
        { id: 'heat-sink', name: 'Heat Sink', category: 'equipment' },
      ];
      mockGetAllEquipment.mockReturnValue(mockEquipment);

      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'GET',
        query: {},
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(200);
      const data = parseSuccessResponse(res);
      expect(data.success).toBe(true);
      expect(data.data).toEqual(mockEquipment);
      expect(data.count).toBe(3);
      expect(mockGetAllEquipment).toHaveBeenCalled();
    });
  });

  describe('GET countOnly', () => {
    it.each(['true', '1'])(
      'returns the count of the full list without the items for %s',
      async (countOnly) => {
        mockGetAllEquipment.mockReturnValue([
          { id: 'medium-laser', name: 'Medium Laser' },
          { id: 'heat-sink', name: 'Heat Sink' },
        ]);
        const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
          method: 'GET',
          query: { countOnly },
        });

        await handler(req, res);

        expect(res._getStatusCode()).toBe(200);
        const data = parseSuccessResponse(res);
        expect(data.count).toBe(2);
        expect(data).not.toHaveProperty('data');
      },
    );

    it('rejects an invalid value', async () => {
      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'GET',
        query: { countOnly: 'yes' },
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(400);
      expect(parseErrorResponse(res).error).toBe('Invalid countOnly parameter');
    });
  });

  describe.each([
    [
      'weapons',
      mockGetAllWeapons,
      [
        { id: 'medium-laser', name: 'Medium Laser' },
        { id: 'ppc', name: 'PPC' },
      ],
    ],
    [
      'ammunition',
      mockGetAllAmmunition,
      [
        { id: 'srm-ammo', name: 'SRM Ammo' },
        { id: 'lrm-ammo', name: 'LRM Ammo' },
      ],
    ],
  ])('GET %s only', (type, mockGetList, items) => {
    it(`should return only ${type} when type=${type}`, async () => {
      mockGetList.mockReturnValue(items);

      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'GET',
        query: { type },
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(200);
      const data = parseSuccessResponse(res);
      expect(data.success).toBe(true);
      expect(data.data).toEqual(items);
      expect(data.count).toBe(2);
      expect(mockGetList).toHaveBeenCalled();
      expect(mockGetAllEquipment).not.toHaveBeenCalled();
    });
  });

  describe('Search filtering', () => {
    it('should filter by search term', async () => {
      const mockEquipment = [
        { id: 'medium-laser', name: 'Medium Laser' },
        { id: 'large-laser', name: 'Large Laser' },
        { id: 'ppc', name: 'PPC' },
      ];
      mockGetAllEquipment.mockReturnValue(mockEquipment);

      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'GET',
        query: { search: 'laser' },
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(200);
      const data = parseSuccessResponse<Array<{ id: string; name: string }>>(
        res,
      );
      expect(data.success).toBe(true);
      expect(data.data).toHaveLength(2);
      expect(data.data).toEqual([
        { id: 'medium-laser', name: 'Medium Laser' },
        { id: 'large-laser', name: 'Large Laser' },
      ]);
      expect(data.count).toBe(2);
    });

    it('should be case-insensitive in search', async () => {
      const mockEquipment = [
        { id: 'medium-laser', name: 'Medium Laser' },
        { id: 'ppc', name: 'PPC' },
      ];
      mockGetAllEquipment.mockReturnValue(mockEquipment);

      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'GET',
        query: { search: 'LASER' },
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(200);
      const data = parseSuccessResponse<Array<{ id: string; name: string }>>(
        res,
      );
      expect(data.data).toHaveLength(1);
      expect(data.data?.[0].name).toBe('Medium Laser');
    });

    it('should combine type and search filters', async () => {
      const mockWeapons = [
        { id: 'medium-laser', name: 'Medium Laser' },
        { id: 'large-laser', name: 'Large Laser' },
        { id: 'ppc', name: 'PPC' },
      ];
      mockGetAllWeapons.mockReturnValue(mockWeapons);

      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'GET',
        query: { type: 'weapons', search: 'laser' },
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(200);
      const data = parseSuccessResponse(res);
      expect(data.data).toHaveLength(2);
      expect(mockGetAllWeapons).toHaveBeenCalled();
    });
  });

  describe('Error handling', () => {
    it('should return 500 on service error', async () => {
      mockGetAllEquipment.mockImplementation(() => {
        throw new Error('Service unavailable');
      });

      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'GET',
        query: {},
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(500);
      const data = parseErrorResponse(res);
      expect(data.success).toBe(false);
      expect(data.error).toBe('Service unavailable');
    });
  });
});
