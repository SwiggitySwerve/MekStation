/** Capture the actual painted pixels in jsdom, which has no Canvas2D.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
export function withMiniatureCanvas(
  check: (frames: Uint8ClampedArray[]) => void,
): void {
  const frames: Uint8ClampedArray[] = [];
  const proto = HTMLCanvasElement.prototype;
  const context = Object.getOwnPropertyDescriptor(proto, 'getContext')!;
  const prior = Object.getOwnPropertyDescriptor(window, 'ImageData');
  const png = jest
    .spyOn(proto, 'toDataURL')
    .mockImplementation(() => 'data:image/png;base64,' + frames.length);
  try {
    Object.defineProperty(window, 'ImageData', {
      configurable: true,
      value: class {
        constructor(readonly data: Uint8ClampedArray) {}
      },
    });
    Object.defineProperty(proto, 'getContext', {
      configurable: true,
      value: (type: string) =>
        type === '2d'
          ? {
              putImageData: (image: ImageData) => frames.push(image.data),
            }
          : null,
    });
    check(frames);
  } finally {
    png.mockRestore();
    Object.defineProperty(proto, 'getContext', context);
    if (prior) Object.defineProperty(window, 'ImageData', prior);
    else Reflect.deleteProperty(window, 'ImageData');
  }
}
