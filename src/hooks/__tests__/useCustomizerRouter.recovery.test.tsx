import { renderHook } from '@testing-library/react';
import { useRouter } from 'next/router';

import {
  useCustomizerRouter,
  type CustomizerRouteTabId,
} from '@/hooks/useCustomizerRouter';

jest.mock('next/router', () => ({ useRouter: jest.fn() }));

const UNIT_ID = '1d1f3290-748c-469c-a534-79e9dd09a115';
const SECOND_UNIT_ID = '2e2a4301-859d-470d-b645-80f0ee10b226';

function mockRouter(overrides: Record<string, unknown> = {}) {
  const push = jest.fn();
  const replace = jest.fn();
  jest.mocked(useRouter).mockReturnValue({
    query: {},
    asPath: '/customizer/[[...slug]]',
    pathname: '/customizer/[[...slug]]',
    isReady: false,
    push,
    replace,
    ...overrides,
  } as unknown as ReturnType<typeof useRouter>);
  return { push, replace };
}

describe('customizer route recovery', () => {
  afterEach(() => {
    window.history.replaceState({}, '', '/');
    jest.clearAllMocks();
  });

  it('recovers the real deep link when the production router exposes its route template', () => {
    window.history.replaceState({}, '', `/customizer/${UNIT_ID}/structure`);
    mockRouter();
    const { result } = renderHook(() => useCustomizerRouter());
    expect(result.current).toMatchObject({
      unitId: UNIT_ID,
      tabId: 'structure',
      hasExplicitTab: true,
      isValid: true,
      isIndex: false,
      isReady: true,
    });
  });

  it('distinguishes an omitted tab from an explicit Structure tab', () => {
    window.history.replaceState(
      {},
      '',
      '/customizer/' + UNIT_ID + '/structure',
    );
    mockRouter({
      query: { slug: [UNIT_ID, 'structure'] },
      asPath: '/customizer/' + UNIT_ID + '/structure',
      isReady: true,
    });
    const explicit = renderHook(() => useCustomizerRouter());
    expect(explicit.result.current.hasExplicitTab).toBe(true);

    window.history.replaceState({}, '', '/customizer/' + UNIT_ID);
    mockRouter({
      query: { slug: [UNIT_ID] },
      asPath: '/customizer/' + UNIT_ID,
      isReady: true,
    });
    const omitted = renderHook(() => useCustomizerRouter());
    expect(omitted.result.current.hasExplicitTab).toBe(false);

    window.history.replaceState({}, '', '/customizer/' + UNIT_ID + '/armor');
    mockRouter({
      query: { slug: [UNIT_ID, 'armor'] },
      asPath: '/customizer/' + UNIT_ID + '/armor',
      isReady: true,
    });
    const explicitNonDefault = renderHook(() => useCustomizerRouter());
    expect(explicitNonDefault.result.current).toMatchObject({
      tabId: 'armor',
      hasExplicitTab: true,
    });

    window.history.replaceState(
      {},
      '',
      '/customizer/' + UNIT_ID + '/not-a-tab',
    );
    mockRouter({
      query: { slug: [UNIT_ID, 'not-a-tab'] },
      asPath: '/customizer/' + UNIT_ID + '/not-a-tab',
      isReady: true,
    });
    const invalid = renderHook(() => useCustomizerRouter());
    expect(invalid.result.current).toMatchObject({
      tabId: 'structure',
      hasExplicitTab: false,
      isValid: true,
    });
  });

  it('keeps the customizer index usable after missing-unit recovery', () => {
    window.history.replaceState({}, '', '/customizer');
    mockRouter();
    const { result } = renderHook(() => useCustomizerRouter());
    expect(result.current).toMatchObject({
      unitId: null,
      isValid: true,
      isIndex: true,
      isReady: true,
    });
  });

  it('ignores a template slug in favor of the concrete browser route', () => {
    window.history.replaceState({}, '', `/customizer/${UNIT_ID}/armor`);
    mockRouter({ query: { slug: ['[[...slug]]'] } });
    const { result } = renderHook(() => useCustomizerRouter());
    expect(result.current).toMatchObject({
      unitId: UNIT_ID,
      tabId: 'armor',
      isValid: true,
    });
  });

  it('continues to reject genuinely malformed unit IDs', () => {
    window.history.replaceState({}, '', '/customizer/not-a-unit/structure');
    mockRouter();
    const { result } = renderHook(() => useCustomizerRouter());
    expect(result.current).toMatchObject({
      unitId: null,
      isValid: false,
      isIndex: false,
    });
  });

  it('uses a concrete router destination during a shallow tab transition', () => {
    window.history.replaceState({}, '', `/customizer/${UNIT_ID}/structure`);
    mockRouter({
      asPath: `/customizer/${UNIT_ID}/armor`,
      query: { slug: [UNIT_ID, 'armor'] },
      isReady: true,
    });
    const { result } = renderHook(() => useCustomizerRouter());
    expect(result.current).toMatchObject({
      unitId: UNIT_ID,
      tabId: 'armor',
      isValid: true,
    });
  });
});

describe('customizer URL sync', () => {
  afterEach(() => {
    window.history.replaceState({}, '', '/');
    jest.clearAllMocks();
  });

  it('rejects invalid destinations and replaces the index without losing refit parameters', () => {
    const { push, replace } = mockRouter({
      asPath: '/customizer?mode=campaign-refit&campaignId=c-1',
      query: { mode: 'campaign-refit', campaignId: 'c-1' },
      isReady: true,
    });
    const { result } = renderHook(() => useCustomizerRouter());
    result.current.syncUrl('not-a-uuid', 'armor');
    result.current.syncUrl(UNIT_ID, 'not-a-tab' as CustomizerRouteTabId);
    expect(replace).not.toHaveBeenCalled();
    result.current.syncUrl(UNIT_ID, 'armor');
    expect(push).not.toHaveBeenCalled();
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith(
      `/customizer/${UNIT_ID}/armor?mode=campaign-refit&campaignId=c-1`,
      undefined,
      { shallow: true },
    );
  });

  it('uses the new campaign query even when the unit and tab stay the same', () => {
    const route = (campaignId: string) =>
      mockRouter({
        asPath: `/customizer/${UNIT_ID}/armor?campaignId=${campaignId}`,
        query: { slug: [UNIT_ID, 'armor'], campaignId },
        isReady: true,
      });
    const before = route('c-1');
    const { result, rerender } = renderHook(() => useCustomizerRouter());
    const after = route('c-2');
    rerender();

    result.current.syncUrl(UNIT_ID, 'weapons');
    expect(before.push).not.toHaveBeenCalled();
    expect(after.replace).not.toHaveBeenCalled();
    expect(after.push).toHaveBeenCalledWith(
      `/customizer/${UNIT_ID}/weapons?campaignId=c-2`,
      undefined,
      { shallow: true },
    );
  });

  it('tracks unit and tab changes with a stable router during deep-link recovery', () => {
    window.history.replaceState({}, '', '/customizer');
    const { push, replace } = mockRouter();
    const { result, rerender } = renderHook(() => useCustomizerRouter());

    for (const [unit, tab] of [
      [UNIT_ID, 'structure'],
      [SECOND_UNIT_ID, 'structure'],
      [SECOND_UNIT_ID, 'armor'],
    ] as const) {
      window.history.replaceState({}, '', `/customizer/${unit}/${tab}`);
      rerender();
      result.current.syncUrl(unit, tab);
      expect(push).not.toHaveBeenCalled();
      expect(replace).not.toHaveBeenCalled();
    }

    result.current.syncUrl(UNIT_ID, 'armor');
    expect(push).toHaveBeenCalledWith(
      `/customizer/${UNIT_ID}/armor`,
      undefined,
      { shallow: true },
    );
    expect(replace).not.toHaveBeenCalled();
  });

  it('keeps the same callback when the default tab becomes explicit', () => {
    window.history.replaceState({}, '', `/customizer/${UNIT_ID}`);
    mockRouter();
    const { result, rerender } = renderHook(() => useCustomizerRouter());
    expect(result.current.hasExplicitTab).toBe(false);
    const initialSyncUrl = result.current.syncUrl;

    window.history.replaceState({}, '', `/customizer/${UNIT_ID}/structure`);
    rerender();
    expect(result.current.hasExplicitTab).toBe(true);
    expect(result.current.syncUrl).toBe(initialSyncUrl);

    window.history.replaceState(
      {},
      '',
      `/customizer/${UNIT_ID}/structure?ref=1`,
    );
    rerender();
    expect(result.current.syncUrl).toBe(initialSyncUrl);
  });
});
