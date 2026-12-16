import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import type { IRecordSheetUnitInput } from '@/services/printing/recordsheet/dispatchTarget';

import { ServiceError } from '@/services/common/errors';
import { PaperSize } from '@/types/printing';

import { PreviewTabFrame } from '../PreviewTabFrame';
import {
  printUnitRecordSheet,
  RecordSheetCanvasPreview,
  useRecordSheetCanvasRenderer,
} from '../RecordSheetCanvasPreview';

type PendingRender = {
  canvas: HTMLCanvasElement;
  id: string;
  resolve: () => void;
  reject: (error: Error) => void;
};

const pendingRenders: PendingRender[] = [];

const mockExtractData = jest.fn((unit: { id: string }) => ({
  unitType: 'mech' as const,
  id: unit.id,
}));
const mockRenderPreview = jest.fn(
  (canvas: HTMLCanvasElement, data: { id: string }) =>
    new Promise<void>((resolve, reject) => {
      pendingRenders.push({
        canvas,
        id: data.id,
        reject,
        resolve: () => {
          canvas.width = data.id === 'old' ? 111 : 222;
          canvas.height = 50;
          resolve();
        },
      });
    }),
);
const mockPrintRecordSheet = jest.fn(async () => undefined);
const mockPrint = jest.fn();
const mockExportPDF = jest.fn(async () => undefined);

jest.mock('@/services/printing/RecordSheetService', () => ({
  getRecordSheetService: () => ({
    extractData: mockExtractData,
    renderPreview: mockRenderPreview,
    printRecordSheet: mockPrintRecordSheet,
    print: mockPrint,
    exportPDF: mockExportPDF,
  }),
}));

function unit(id: string): IRecordSheetUnitInput {
  return { id } as IRecordSheetUnitInput;
}

function RendererHarness({
  unitObject,
}: {
  unitObject: IRecordSheetUnitInput;
}): React.ReactElement {
  const drawing = useRecordSheetCanvasRenderer({
    unitObject,
    paperSize: PaperSize.LETTER,
    errorMessage: 'Error rendering test record sheet preview:',
  });

  return <canvas ref={drawing.canvasRef} data-testid="preview-canvas" />;
}

function PreviewWithRenderer({
  unitObject,
}: {
  unitObject: IRecordSheetUnitInput;
}): React.ReactElement {
  const drawing = useRecordSheetCanvasRenderer({
    unitObject,
    paperSize: PaperSize.LETTER,
    errorMessage: 'Error rendering test record sheet preview:',
  });

  return (
    <RecordSheetCanvasPreview
      {...drawing}
      testId="sheet-canvas"
      width={612}
      height={792}
      scale={0.8}
    />
  );
}

describe('record sheet preview async rendering and print', () => {
  beforeEach(() => {
    pendingRenders.length = 0;
    mockExtractData.mockClear();
    mockRenderPreview.mockClear();
    mockPrintRecordSheet.mockClear();
    mockPrint.mockClear();
    mockExportPDF.mockClear();
  });

  it('does not let an older render overwrite a newer one', async () => {
    const { rerender } = render(<RendererHarness unitObject={unit('old')} />);

    await waitFor(() => expect(pendingRenders).toHaveLength(1));
    rerender(<RendererHarness unitObject={unit('new')} />);
    await waitFor(() => expect(pendingRenders).toHaveLength(2));

    await act(async () => {
      pendingRenders[1]?.resolve();
    });
    await act(async () => {
      pendingRenders[0]?.resolve();
    });

    expect(screen.getByTestId('preview-canvas')).toHaveProperty('width', 222);
  });

  /** @spec openspec/specs/record-sheet-export/spec.md */
  it('explains a failed drawing and retries the same draft without a page reload', async () => {
    const user = userEvent.setup();
    render(<PreviewWithRenderer unitObject={unit('draft')} />);
    await act(async () =>
      pendingRenders[0].reject(
        new ServiceError('HTTP 503', 'DIAGRAM_UNAVAILABLE', {
          diagram: 'armor',
        }),
      ),
    );
    expect(screen.getByRole('alert').textContent).toContain(
      'Could not load the armor diagram',
    );
    expect(
      screen.getByTestId('sheet-canvas').closest('[aria-hidden="true"]'),
    ).not.toBeNull();
    await user.click(
      screen.getByRole('button', { name: 'Retry paper preview' }),
    );
    expect(pendingRenders.map((r) => r.id)).toEqual(['draft', 'draft']);
    await act(async () => pendingRenders[1].resolve());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(
      screen.getByTestId('sheet-canvas').closest('[aria-hidden="true"]'),
    ).toBeNull();
    expect(screen.getByTestId('sheet-canvas')).toHaveProperty('width', 222);
  });

  it.each([
    [
      new ServiceError(
        'Failed to fetch /record-sheets/templates_us',
        'ASSET_LOAD_ERROR',
      ),
      'Paper template unavailable. Check your connection and retry.',
      true,
      true,
    ],
    [
      new ServiceError('HTTP 503', 'DIAGRAM_UNAVAILABLE', { diagram: 'armor' }),
      'Could not load the armor diagram.',
      true,
      true,
    ],
    [
      new ServiceError('Expected 32 paths', 'DIAGRAM_INVALID', {
        diagram: 'structure',
      }),
      'The structure diagram is incomplete.',
      true,
      false,
    ],
    [
      new Error('Unexpected biped transform isPipsHD'),
      'Could not draw the record sheet.',
      false,
      true,
    ],
  ] as const)(
    'contains failures in one row and distinguishes a failed canvas from a shared diagram (%s)',
    async (error, summary, blocked, retryable) => {
      const user = userEvent.setup();
      const unitObject = unit('draft');
      render(
        <PreviewTabFrame
          toolbarActions={{
            readSheet: () => null,
            onExportPDF: mockExportPDF,
            onPrint: mockPrintRecordSheet,
            paperSize: PaperSize.LETTER,
            onPaperSizeChange: jest.fn(),
          }}
        >
          <PreviewWithRenderer unitObject={unitObject} />
        </PreviewTabFrame>,
      );
      await act(async () => pendingRenders[0].reject(error));
      expect(screen.getByRole('alert').textContent).toContain(summary);
      expect(screen.getByRole('alert').textContent).not.toContain(
        error.message,
      );
      const pdf = screen.getByRole('button', { name: 'Download PDF' });
      const print = screen.getByRole('button', { name: 'Print' });
      expect(pdf).toHaveProperty('disabled', blocked);
      expect(print).toHaveProperty('disabled', blocked);
      expect(
        screen.getByRole('combobox', { name: 'Paper Size' }),
      ).toHaveProperty('disabled', false);
      await user.click(pdf);
      expect(mockExportPDF).toHaveBeenCalledTimes(blocked ? 0 : 1);
      expect(screen.getAllByRole('alert')).toHaveLength(1);
      const retry = screen.queryByRole('button', {
        name: 'Retry paper preview',
      });
      expect(Boolean(retry)).toBe(retryable);
      if (retry) {
        await user.click(retry);
        await act(async () => pendingRenders[1].resolve());
        expect(screen.queryByRole('alert')).toBeNull();
        expect(pdf).toHaveProperty('disabled', false);
      }
    },
  );

  it('does not report an obsolete failure on the new sheet', async () => {
    const { rerender } = render(
      <PreviewWithRenderer unitObject={unit('old')} />,
    );
    rerender(<PreviewWithRenderer unitObject={unit('new')} />);
    await act(async () => pendingRenders[1].resolve());
    await act(async () => pendingRenders[0].reject(new Error('Old failure')));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByTestId('sheet-canvas')).toHaveProperty('width', 222);
  });

  it('does not commit a render after unmount', async () => {
    const { container, unmount } = render(
      <RendererHarness unitObject={unit('old')} />,
    );
    const canvas = container.querySelector('canvas');
    expect(canvas).not.toBeNull();
    const widthBefore = canvas?.width;

    await waitFor(() => expect(pendingRenders).toHaveLength(1));
    unmount();

    await act(async () => {
      pendingRenders[0]?.resolve();
    });

    expect(canvas?.width).toBe(widthBefore);
  });

  it('does not regenerate the sheet when only zoom changes', async () => {
    const user = userEvent.setup();
    render(<PreviewWithRenderer unitObject={unit('live')} />);

    await waitFor(() => expect(mockRenderPreview).toHaveBeenCalledTimes(1));

    await user.click(screen.getByRole('button', { name: 'Zoom in' }));
    await user.click(screen.getByRole('button', { name: 'Zoom options' }));
    await user.click(screen.getByRole('menuitemradio', { name: 'Fit Width' }));

    expect(mockRenderPreview).toHaveBeenCalledTimes(1);
  });

  it('calls printRecordSheet after synchronous extractData', async () => {
    const order: string[] = [];
    mockExtractData.mockImplementation((input: { id: string }) => {
      order.push('extractData');
      return { unitType: 'mech' as const, id: input.id };
    });
    mockPrintRecordSheet.mockImplementation(async () => {
      order.push('printRecordSheet');
    });
    mockRenderPreview.mockImplementation(async () => {
      order.push('renderPreview');
    });
    mockPrint.mockImplementation(() => {
      order.push('print');
    });

    await printUnitRecordSheet(unit('print-me'), PaperSize.A4);

    expect(order).toEqual(['extractData', 'printRecordSheet']);
    expect(mockPrintRecordSheet).toHaveBeenCalledWith(
      { unitType: 'mech', id: 'print-me' },
      PaperSize.A4,
    );
    expect(mockRenderPreview).not.toHaveBeenCalled();
    expect(mockPrint).not.toHaveBeenCalled();
  });
});
