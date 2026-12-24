/**
 * The star map: drag, wheel, pinch and keyboard to move, press to choose a
 * system. Moving it draws the canvas again and renders nothing in React.
 */

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import type {
  IStarmapDisplaySystem,
  IStarmapView,
  StarmapDisplayProps,
} from './StarmapDisplay.model';

import { drawStarmap, type IStarmapScene } from './starmapCanvas';
import {
  StarmapFactionLegend,
  StarmapZoomControls,
} from './StarmapDisplay.controls';
import {
  centreOn,
  LOCAL_ZOOM,
  overviewOf,
  panBy,
  routeView,
  systemAt,
  systemsInJump,
  ZOOM_STEP,
  zoomAt,
} from './StarmapDisplay.model';
import { realmsOf } from './starmapRealms';
import { MOUSE_REACH, useStarmapPointer } from './useStarmapPointer';

interface IStageSize {
  readonly width: number;
  readonly height: number;
}

const ARROW_STEP = 80;
const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [ARROW_STEP, 0],
  ArrowRight: [-ARROW_STEP, 0],
  ArrowUp: [0, ARROW_STEP],
  ArrowDown: [0, -ARROW_STEP],
};

/** The container's size once it has one, and the screen's pixel density. */
function useStageSize(
  containerRef: React.RefObject<HTMLDivElement | null>,
): IStageSize | null {
  const [size, setSize] = useState<IStageSize | null>(null);
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const measure = (): void => {
      const { clientWidth: width, clientHeight: height } = container;
      if (width <= 0 || height <= 0) return;
      setSize((now) =>
        now?.width === width && now.height === height ? now : { width, height },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, [containerRef]);
  return size;
}

export function StarmapDisplay({
  systems,
  legend = [],
  selectedSystem,
  currentSystem,
  route,
  jumpRangeLy,
  systemAnnotations,
  onSystemClick,
  onSystemHover,
  className = '',
}: StarmapDisplayProps): React.ReactElement {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = useStageSize(containerRef);
  const viewRef = useRef<IStarmapView | null>(null);
  const isMovedByPlayer = useRef(false);
  const frameRef = useRef(0);
  const [zoom, setZoom] = useState(1);
  const [hovered, setHovered] = useState<IStarmapDisplaySystem | null>(null);
  const [legendOpen, setLegendOpen] = useState(false);

  const scene = useMemo<IStarmapScene>(
    () => ({
      systems: [...systems].sort(
        (a, b) =>
          Number(b.isCapital ?? false) - Number(a.isCapital ?? false) ||
          (b.population ?? 0) - (a.population ?? 0),
      ),
      currentSystem,
      hoveredSystem: null,
      realms: realmsOf(systems),
      inJump: systemsInJump(systems, selectedSystem, jumpRangeLy),
      jumpRangeLy,
      route,
      selectedSystem,
      systemAnnotations,
    }),
    [
      systems,
      currentSystem,
      jumpRangeLy,
      route,
      selectedSystem,
      systemAnnotations,
    ],
  );

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    const view = viewRef.current;
    if (!canvas || !ctx || !size || !view) return;
    const density = window.devicePixelRatio || 1;
    const width = Math.round(size.width * density);
    const height = Math.round(size.height * density);
    // Setting the size clears the canvas and is slow, so only on a change.
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    ctx.setTransform(density, 0, 0, density, 0, 0);
    drawStarmap(
      ctx,
      { ...scene, hoveredSystem: hovered?.id ?? null },
      view,
      size,
    );
    canvas.dataset.view = [view.zoom, view.x, view.y].join(' ');
  }, [scene, hovered, size]);

  const drawRef = useRef(draw);
  /** Many moves in one frame draw once. */
  const requestDraw = useCallback(() => {
    if (frameRef.current) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0;
      drawRef.current();
    });
  }, []);

  const show = useCallback(
    (view: IStarmapView) => {
      viewRef.current = view;
      setZoom(view.zoom);
      requestDraw();
    },
    [requestDraw],
  );

  const homeView = useCallback(
    (stage: IStageSize): IStarmapView => {
      const home =
        systems.find(({ id }) => id === currentSystem) ??
        systems.find(({ id }) => id === selectedSystem);
      return home
        ? centreOn(home.position, LOCAL_ZOOM, stage)
        : overviewOf(systems, stage);
    },
    [systems, currentSystem, selectedSystem],
  );

  // Until the player moves the map it follows the company and the screen.
  useEffect(() => {
    if (!size || (isMovedByPlayer.current && viewRef.current)) return;
    show(homeView(size));
  }, [homeView, show, size]);

  // A destination chosen by name may be off the screen: show the way there.
  useEffect(() => {
    const view = viewRef.current;
    const target = scene.systems.find(({ id }) => id === selectedSystem);
    if (!size || !view || !target) return;
    const x = target.position.x * view.zoom + view.x;
    const y = target.position.y * view.zoom + view.y;
    if (x >= 0 && x <= size.width && y >= 0 && y <= size.height) return;
    isMovedByPlayer.current = true;
    show(
      scene.route?.length
        ? routeView(scene.route, size)
        : centreOn(target.position, view.zoom, size),
    );
    // Only a new choice moves the map, never a pan away from the old one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSystem]);

  useEffect(() => {
    drawRef.current = draw;
    requestDraw();
  }, [draw, requestDraw]);

  useEffect(
    () => () => {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = 0;
    },
    [],
  );

  const move = useCallback(
    (view: IStarmapView) => {
      isMovedByPlayer.current = true;
      show(view);
    },
    [show],
  );

  const point = useCallback(
    (system: IStarmapDisplaySystem | null) => {
      if (system?.id === hovered?.id) return;
      setHovered(system);
      onSystemHover?.(system?.id ?? null);
    },
    [hovered, onSystemHover],
  );

  const currentView = (): IStarmapView =>
    viewRef.current ?? { zoom: 1, x: 0, y: 0 };
  const handlers = {
    getView: currentView,
    setView: move,
    onPress: (at: { x: number; y: number }, reach: number) => {
      const system = systemAt(systems, currentView(), at, reach);
      if (system) onSystemClick?.(system.id);
    },
    onPoint: (at: { x: number; y: number } | null) =>
      point((at && systemAt(systems, currentView(), at, MOUSE_REACH)) || null),
  };
  const handlersRef = useRef(handlers);
  useEffect(() => {
    handlersRef.current = handlers;
  });
  useStarmapPointer(canvasRef, handlersRef, size !== null);

  const zoomBy = (factor: number): void => {
    if (!size) return;
    const view = currentView();
    move(
      zoomAt(view, view.zoom * factor, {
        x: size.width / 2,
        y: size.height / 2,
      }),
    );
  };
  const showOverview = (): void => {
    if (size) move(overviewOf(systems, size));
  };
  const showHome = (): void => {
    if (!size) return;
    isMovedByPlayer.current = false;
    show(homeView(size));
  };

  const handleKeyDown = (event: React.KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const arrow = ARROWS[event.key];
    if (arrow) move(panBy(currentView(), arrow[0], arrow[1]));
    else if (event.key === '+' || event.key === '=') zoomBy(ZOOM_STEP);
    else if (event.key === '-') zoomBy(1 / ZOOM_STEP);
    else if (event.key === '0') showOverview();
    else if (event.key === 'Home') showHome();
    else return;
    event.preventDefault();
  };

  return (
    <div
      className={`flex flex-col overflow-hidden bg-slate-900 ${className}`}
      style={{ width: '100%', height: '100%' }}
    >
      <div ref={containerRef} className="relative min-h-0 flex-1">
        {size ? (
          <canvas
            ref={canvasRef}
            role="application"
            aria-label="Star map. Arrow keys move it, plus and minus zoom, 0 shows the overview, Home goes to the current location. Choose a destination by name in the Destination box."
            tabIndex={0}
            onKeyDown={handleKeyDown}
            className="focus-visible:outline-accent absolute inset-0 touch-none select-none focus-visible:outline-2 focus-visible:-outline-offset-2"
            style={{
              width: size.width,
              height: size.height,
              cursor: hovered ? 'pointer' : 'grab',
            }}
            data-testid="starmap-canvas"
          />
        ) : null}

        <StarmapFactionLegend
          entries={legend}
          isOpen={legendOpen}
          onToggle={setLegendOpen}
        />
        <StarmapZoomControls
          zoom={zoom}
          onZoomIn={() => zoomBy(ZOOM_STEP)}
          onZoomOut={() => zoomBy(1 / ZOOM_STEP)}
          onOverview={showOverview}
          onResetView={showHome}
        />
      </div>
    </div>
  );
}
