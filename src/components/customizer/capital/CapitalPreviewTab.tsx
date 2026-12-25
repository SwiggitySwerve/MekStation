import Image from 'next/image';
import React, { useContext, useEffect, useState } from 'react';

import type { ICapitalShipView } from '@/services/units/unitLoaderService/capitalShipView';

import { ServiceError } from '@/services/core/errors';
import { type ICapitalRecordSheetData } from '@/services/printing/recordsheet/dataExtractors.capital';
import { getRecordSheetService } from '@/services/printing/RecordSheetService';
import { loadUnitDefinition } from '@/services/units/unitLoaderService/loadUnitDefinition';
import { PaperSize, PAPER_DIMENSIONS } from '@/types/printing';
import { logger } from '@/utils/logger';

import { PreviewTabFrame } from '../preview/PreviewTabFrame';
import { RecordSheetActionError } from '../preview/RecordSheetActionError';
import {
  recordSheetIssue,
  type IRecordSheetIssue,
} from '../preview/recordSheetIssue';
import { RecordSheetPreviewZoomContext } from '../preview/useRecordSheetPreviewZoom';

interface ICapitalPages {
  readonly data: ICapitalRecordSheetData;
  readonly paperSize: PaperSize;
  readonly pages: readonly string[];
}

/** Mount only for Paper. A failed template must leave the reading view and its data intact. */
function CapitalPages({
  data,
  paperSize,
  rendered,
  onRender,
}: {
  data: ICapitalRecordSheetData;
  paperSize: PaperSize;
  rendered?: ICapitalPages;
  onRender: (pages: ICapitalPages) => void;
}) {
  const zoom = useContext(RecordSheetPreviewZoomContext);
  const [failure, setFailure] = useState<IRecordSheetIssue>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (rendered) return;
    let active = true;
    void getRecordSheetService()
      .getSVGPages(data, paperSize)
      .then(
        (pages) => {
          if (active) onRender({ data, paperSize, pages });
        },
        (error: unknown) => {
          if (!active) return;
          logger.warn('Could not draw capital record sheet', error);
          setFailure(recordSheetIssue(error, 'paper'));
        },
      );
    return () => {
      active = false;
    };
  }, [data, paperSize, rendered, onRender, attempt]);
  return (
    <div
      ref={zoom?.containerRef}
      className="h-full min-h-0 overflow-auto"
      data-testid="capital-record-sheet-pages"
    >
      {failure && !rendered ? (
        <div className="p-3">
          <RecordSheetActionError
            issue={failure}
            retryLabel="Try Again: Paper Preview"
            onRetry={() => {
              setFailure(undefined);
              setAttempt((value) => value + 1);
            }}
          />
        </div>
      ) : !rendered ? (
        <p role="status" className="text-text-theme-secondary p-4">
          Loading capital record sheet...
        </p>
      ) : null}
      <div className="mx-auto flex w-max min-w-full flex-col items-center gap-4 p-2">
        {rendered?.pages.map((svg, index) => (
          <Image
            className="bg-white shadow-lg"
            width={PAPER_DIMENSIONS[paperSize].width}
            height={PAPER_DIMENSIONS[paperSize].height}
            key={index}
            alt={`${rendered.data.header.unitName} record sheet page ${index + 1}`}
            src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`}
            style={{
              width: PAPER_DIMENSIONS[paperSize].width * (zoom?.zoom ?? 1),
              height: 'auto',
            }}
          />
        ))}
      </div>
    </div>
  );
}

/** Capital views remain immutable; preview and exports share one sheet payload. */
export function CapitalPreviewTab({
  view,
  paperSize: forcedPaper,
  className = '',
}: {
  view: ICapitalShipView | null;
  paperSize?: PaperSize;
  className?: string;
}): React.ReactElement {
  const [selectedPaper, setPaperSize] = useState(PaperSize.LETTER);
  const paperSize = forcedPaper ?? selectedPaper;
  const key = `${view?.sourceDefinition?.source ?? 'canonical'}:${view?.sourceDefinition?.id ?? view?.sourceId}:${view?.sourceDefinition?.version ?? ''}`;
  const [rendered, setRendered] = useState<ICapitalPages>();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    data?: ICapitalRecordSheetData;
    issue?: IRecordSheetIssue;
  }>({ key: '' });
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        if (!view)
          throw new ServiceError(
            'No capital unit selected',
            'SHEET_UNIT_UNAVAILABLE',
          );
        const loaded = await loadUnitDefinition(
          'capital',
          view.sourceDefinition?.id ?? view.sourceId,
          view.sourceDefinition?.source ?? 'canonical',
        );
        if (!loaded.success)
          throw new ServiceError(loaded.error, 'SHEET_UNIT_UNAVAILABLE');
        const data = getRecordSheetService().extractCapitalData(
          loaded.definition,
        );
        if (active) setResult({ key, data });
      } catch (error) {
        if (!active) return;
        logger.warn('Could not load capital unit for Preview', error);
        setResult({ key, issue: recordSheetIssue(error, 'quick') });
      }
    })();
    return () => {
      active = false;
    };
  }, [key, view, attempt]);
  const current = result.key === key ? result : undefined;
  const activePaper =
    rendered &&
    rendered.data === current?.data &&
    rendered.paperSize === paperSize
      ? rendered
      : undefined;
  const data = current?.data;
  const actions = React.useMemo(
    () =>
      data && {
        readSheet: () => data,
        paperSize,
        onPaperSizeChange: setPaperSize,
        onExportPDF: () =>
          getRecordSheetService().exportPDF(data, {
            paperSize,
            includePilotData: false,
          }),
        onPrint: () =>
          getRecordSheetService().printRecordSheet(data, paperSize),
      },
    [data, paperSize],
  );
  if (!data || !actions)
    return (
      <div
        data-testid="capital-preview-tab"
        className={`min-h-0 overflow-auto p-3 ${className}`}
      >
        {current?.issue ? (
          <RecordSheetActionError
            issue={current.issue}
            retryLabel="Try Again: Load Unit"
            onRetry={() => {
              setResult({ key: '' });
              setAttempt((value) => value + 1);
            }}
          />
        ) : (
          <p role="status">Loading capital record sheet…</p>
        )}
      </div>
    );
  return (
    <PreviewTabFrame
      className={className}
      testId="capital-preview-tab"
      pageCount={activePaper?.pages.length ?? 0}
      toolbarActions={actions}
    >
      <CapitalPages
        key={`${key}-${paperSize}`}
        data={data}
        rendered={activePaper}
        onRender={setRendered}
        paperSize={paperSize}
      />
    </PreviewTabFrame>
  );
}
