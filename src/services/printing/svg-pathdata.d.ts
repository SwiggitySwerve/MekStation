// v6.0.3 ships declarations but omits them from its exports map. Let bundler
// resolution use the published class until the package exposes a types entry.
declare module 'svg-pathdata' {
  export const SVGPathData: typeof import('../../../node_modules/svg-pathdata/lib/SVGPathData').SVGPathData;
}
