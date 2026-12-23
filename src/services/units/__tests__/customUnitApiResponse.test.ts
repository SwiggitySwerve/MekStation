/**
 * @spec openspec/specs/unit-services/spec.md
 * @spec openspec/changes/complete-designer-journey/specs/unit-services/spec.md
 */
import { parseUnitImportResponse } from '../customUnitApiResponse';
import { customUnitApiService } from '../CustomUnitApiService';

describe('reading a saved design for download', () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
  });

  it.each(['direct', 'wrapped'])(
    'rejects a %s response for the wrong id even with the same name and version',
    async (shape) => {
      const record = {
        id: 'custom-other',
        chassis: 'Atlas',
        variant: 'AS7-D',
        currentVersion: 2,
        parsedData: { id: 'custom-requested' },
      };
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => (shape === 'direct' ? record : { data: record }),
      });
      await expect(
        customUnitApiService.getById('custom-requested'),
      ).rejects.toThrow(/different saved design.*reload/i);
      await expect(
        customUnitApiService.getById(record.id),
      ).resolves.toMatchObject({
        id: record.id,
        currentVersion: 2,
      });
    },
  );
});

describe('parseUnitImportResponse', () => {
  it('keeps saved construction warnings apart from parser warnings', () => {
    expect(
      parseUnitImportResponse(
        {
          success: true,
          data: {
            unitId: 'custom-1',
            warnings: ['parser note'],
            constructionWarnings: ['Cruise MP must be at least 1', 7],
          },
        },
        true,
        201,
      ),
    ).toEqual({
      success: true,
      id: 'custom-1',
      version: 1,
      warnings: ['parser note'],
      constructionWarnings: ['Cruise MP must be at least 1'],
    });
  });

  it('omits construction warnings the route did not send', () => {
    expect(
      parseUnitImportResponse(
        { success: true, data: { unitId: 'custom-1' } },
        true,
        201,
      ),
    ).not.toHaveProperty('constructionWarnings');
  });
});
