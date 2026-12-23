/** Wide-display fixtures use the inline inspector. Phone sheets use real Chromium.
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
