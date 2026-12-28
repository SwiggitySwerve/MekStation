import type { IRecordSheetHeader } from '@/types/printing';

/** Stands in for `fetch`; importing this module installs it. */
export const mockFetch = jest.fn();
global.fetch = mockFetch;

/** Mock a successful template fetch returning `svg`. */
export function mockTemplateOk(svg: string) {
  mockFetch.mockResolvedValue({
    ok: true,
    text: () => Promise.resolve(svg),
    headers: new Headers({ 'content-type': 'image/svg+xml' }),
  });
}

/** Mock a hard asset failure — every source returns 404. */
export function mockTemplateFail() {
  mockFetch.mockResolvedValue({ ok: false, status: 404 });
}

export function header(
  tonnage: number,
  overrides: Partial<IRecordSheetHeader> = {},
): IRecordSheetHeader {
  return {
    unitName: 'Fixture',
    chassis: 'Fixture',
    model: 'FX-1',
    tonnage,
    techBase: 'Inner Sphere',
    rulesLevel: 'Standard',
    era: 'Test',
    role: 'Striker',
    battleValue: 1000,
    cost: 1_000_000,
    ...overrides,
  };
}
