/** Wide-display fixtures use the inline inspector. Phone sheets use real Chromium.
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
export function wideDemoViewport() {
  const matchMedia = window.matchMedia;
  beforeEach(() => {
    window.matchMedia = (query) => ({
      ...matchMedia(query),
      matches: query.includes('min-width') && query.includes('min-height'),
    });
  });
  afterEach(() => {
    window.matchMedia = matchMedia;
  });
}
