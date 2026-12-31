/**
 * What the browser reports about its own work, a little after it was done:
 * long blocks, long frames, loaded files and the requests of a loading page.
 */
import type { ActionPart, ISpan } from './actionParts';

interface ILongFrame extends PerformanceEntry {
  readonly styleAndLayoutStart?: number;
  readonly scripts?: readonly PerformanceEntry[];
}

interface IBrowserReports {
  /** The reports between `start` and `end`; blocks in milliseconds. */
  readonly take: (
    start: number,
    end: number,
  ) => { readonly spans: readonly ISpan[]; readonly blocks: readonly number[] };
}

const KEPT_REPORTS = 1000;

/** `began`: from then on requests are timed as they are made, not here. */
export function readBrowserReports(began: number): IBrowserReports {
  let spans: ISpan[] = [];
  let blocks: { readonly start: number; readonly end: number }[] = [];

  const report = (part: ActionPart, start: number, end: number) => {
    spans = [...spans, { part, start, end }].slice(-KEPT_REPORTS);
  };

  const readers: Readonly<
    Record<string, (entry: PerformanceEntry, end: number) => void>
  > = {
    longtask: ({ startTime: start }, end) => {
      blocks = [...blocks, { start, end }].slice(-KEPT_REPORTS);
    },
    // Only frames of 50 ms and more: the drawing of a short one is in `screen`.
    'long-animation-frame': (entry, end) => {
      const { styleAndLayoutStart, scripts = [] } = entry as ILongFrame;
      if (styleAndLayoutStart) report('draw', styleAndLayoutStart, end);
      for (const { startTime, duration } of scripts)
        report('screen', startTime, startTime + duration);
    },
    resource: (entry, end) => {
      const { name, startTime, initiatorType } =
        entry as PerformanceResourceTiming;
      if (/\.(js|css)(\?|$)/.test(name)) report('code', startTime, end);
      else if (initiatorType === 'fetch' && startTime < began)
        report('server', startTime, end);
    },
    navigation: (entry) =>
      report('server', 0, (entry as PerformanceNavigationTiming).responseEnd),
  };

  const observers = Object.entries(readers)
    .filter(([type]) => PerformanceObserver.supportedEntryTypes.includes(type))
    .map(([type, reader]) => {
      const read = (entries: PerformanceEntryList) =>
        entries.forEach((entry) =>
          reader(entry, entry.startTime + entry.duration),
        );
      const observer = new PerformanceObserver((list) =>
        read(list.getEntries()),
      );
      observer.observe({ type, buffered: true });
      return { observer, read };
    });

  return {
    take: (start, end) => {
      for (const { observer, read } of observers) read(observer.takeRecords());
      // Records can overlap: a press during a freeze, an update during a press.
      // Each keeps what it sat through, so both can count the same block.
      return {
        // A file that was loading before the press is not what it waits for.
        spans: spans.filter(
          (span) => span.part !== 'code' || span.start >= start,
        ),
        blocks: blocks
          .filter((block) => block.end > start && block.start < end)
          .map((block) => block.end - block.start),
      };
    },
  };
}
