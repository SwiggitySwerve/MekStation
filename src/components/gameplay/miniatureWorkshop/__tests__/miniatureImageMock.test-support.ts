/** The miniature image module with a fixed picture for any part list. */
export function miniatureImageMock() {
  return {
    ...jest.requireActual('../../tabletop/miniatureRendering/miniatureImage'),
    useMiniatureCanvas: () => true,
    useMiniatureImage: (parts?: readonly unknown[]) =>
      parts?.length
        ? {
            href: 'data:image/png;base64,AA==',
            x: -10,
            y: -48,
            width: 20,
            height: 48,
            outline: 'M0 0H10V10Z',
          }
        : undefined,
  };
}
