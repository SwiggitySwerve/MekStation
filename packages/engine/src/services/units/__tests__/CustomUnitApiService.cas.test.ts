/**
 * CustomUnitApiService.save forwards the overwrite's base version and maps a
 * version conflict to a typed result instead of a generic failure.
 */
import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import { CustomUnitApiService } from '@/services/units/CustomUnitApiService';

jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({ getIndex: jest.fn() }),
}));

const unit = {
  id: 'custom-1',
  chassis: 'Atlas',
  variant: 'AS7-X',
} as IFullUnit;

function respond(status: number, body: unknown): void {
  jest.mocked(global.fetch).mockResolvedValueOnce({
    ok: status >= 200 && status < 300,
    status,
    statusText: String(status),
    json: async () => body,
  } as Response);
}

function sentBody(): Record<string, unknown> {
  const init = jest.mocked(global.fetch).mock.calls[0][1];
  return JSON.parse(String(init?.body)) as Record<string, unknown>;
}

beforeEach(() => {
  global.fetch = jest.fn();
});

describe('CustomUnitApiService.save baseVersion', () => {
  it('sends baseVersion and returns the new version when it matches', async () => {
    respond(200, { success: true, data: { id: 'custom-1', version: 4 } });
    await expect(
      new CustomUnitApiService().save('custom-1', unit, undefined, 3),
    ).resolves.toEqual({ success: true, id: 'custom-1', version: 4 });
    expect(sentBody()).toEqual({ data: unit, baseVersion: 3 });
  });

  it('omits baseVersion from the body when the caller has none', async () => {
    respond(200, { success: true, data: { id: 'custom-1', version: 2 } });
    await new CustomUnitApiService().save('custom-1', unit, 'notes');
    expect(sentBody()).toEqual({ data: unit, notes: 'notes' });
    expect(sentBody()).not.toHaveProperty('baseVersion');
  });

  it('maps a 409 to a conflict result carrying the current version', async () => {
    respond(409, {
      success: false,
      kind: 'conflict',
      currentVersion: 5,
      error: {
        message: 'Unit changed',
        errorCode: 'VERSION_CONFLICT',
        currentVersion: 5,
      },
    });
    await expect(
      new CustomUnitApiService().save('custom-1', unit, undefined, 3),
    ).resolves.toEqual({
      success: false,
      error: 'Unit changed',
      conflict: { currentVersion: 5 },
    });
  });

  it('keeps a 409 without a usable version a plain failure', async () => {
    respond(409, { error: { message: 'Conflict' } });
    await expect(
      new CustomUnitApiService().save('custom-1', unit, undefined, 3),
    ).resolves.toEqual({ success: false, error: 'Conflict' });
  });
});

describe('CustomUnitApiService.revert baseVersion', () => {
  it('sends the base version the page was showing', async () => {
    respond(200, { success: true, data: { id: 'custom-1', version: 4 } });
    await new CustomUnitApiService().revert('custom-1', 1, undefined, 3);
    expect(sentBody()).toEqual({ baseVersion: 3 });
  });

  it('keeps the conflict code and the current version of a 409', async () => {
    respond(409, {
      success: false,
      kind: 'conflict',
      currentVersion: 5,
      error: { message: 'Unit changed', errorCode: 'VERSION_CONFLICT' },
    });
    await expect(
      new CustomUnitApiService().revert('custom-1', 1, undefined, 3),
    ).resolves.toEqual({
      success: false,
      error: {
        message: 'Unit changed',
        errorCode: 'VERSION_CONFLICT',
        currentVersion: 5,
      },
    });
  });
});
