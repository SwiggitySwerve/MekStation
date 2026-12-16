import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IEditableMech } from '@/services/construction/editableMech.types';
import type { IMechBVContext } from '@/services/construction/editableMechProjection';
import type { IUnitConfig } from '@/services/printing/recordsheet/types';

import { chassisDesign } from '@/services/construction/__tests__/editableMechProjection.chassis.test-helpers';
import { normalizeUnitConfiguration } from '@/services/units/unitLoaderService/normalizeUnitConfiguration';
import { useUnitStore } from '@/stores/useUnitStore';
import { createEmptyArmorAllocation } from '@/types/construction/ArmorAllocation';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { CockpitType } from '@/types/construction/CockpitType';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import {
  TechBaseMode,
  createDefaultComponentTechBases,
} from '@/types/construction/TechBaseConfiguration';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { PreviewTab } from '../PreviewTab';

let mockOwner = {};
let mockPreviewDrawing: unknown;
let mockToolbarDrawing: unknown;
let mockRegistryReady = false;
let mockRegistryError: Error | null = null;
const mockRegistryRetry = jest.fn();
let mockCanvasUnitConfig: IUnitConfig | undefined;
let mockToolbarUnitConfig: IUnitConfig | undefined;
let mockCalculatedMech: IEditableMech | undefined;

jest.mock('@/hooks/useEquipmentRegistry', () => ({
  useEquipmentRegistry: () => ({
    status: mockRegistryReady
      ? 'ready'
      : mockRegistryError
        ? 'failed'
        : 'loading',
    isReady: mockRegistryReady,
    error: mockRegistryError,
    retry: mockRegistryRetry,
  }),
}));

jest.mock('@/services/construction/CalculationService', () => ({
  getCalculationService: () => ({
    calculateBattleValue: (mech: IEditableMech) => {
      mockCalculatedMech = mech;
      return mockRegistryReady ? 1234 : 0;
    },
  }),
}));

jest.mock('@/stores/useUnitStore', () => ({
  useUnitStore: jest.fn(),
  useUnitStoreApi: () => mockOwner,
}));

jest.mock('../../preview/PreviewTabFrame', () => ({
  PreviewTabFrame: ({
    children,
    onDrawDots,
    onUsePublished,
  }: {
    children: React.ReactNode;
    onDrawDots?: () => void;
    onUsePublished?: () => void;
  }) => (
    <>
      {onDrawDots && <button onClick={onDrawDots}>Draw dots</button>}
      {onUsePublished && (
        <button onClick={onUsePublished}>Use published dots</button>
      )}
      {children}
    </>
  ),
}));

jest.mock('../../preview/RecordSheetCanvasPreview', () => ({
  useRecordSheetToolbarActions: (
    unitConfig: IUnitConfig,
    _size: unknown,
    _set: unknown,
    service: unknown,
  ) => {
    mockToolbarDrawing = service;
    mockToolbarUnitConfig = unitConfig;
    return {
      onExportPDF: jest.fn(),
      onPrint: jest.fn(),
      paperSize: 'letter',
      onPaperSizeChange: jest.fn(),
    };
  },
}));

jest.mock('../../preview/RecordSheetPreview', () => ({
  RecordSheetPreview: ({
    unitConfig,
    service,
  }: {
    unitConfig: IUnitConfig;
    service?: unknown;
  }) => {
    mockPreviewDrawing = service;
    mockCanvasUnitConfig = unitConfig;
    return <div data-testid="preview-bv">{unitConfig.battleValue}</div>;
  },
}));

const storeState = {
  name: 'Atlas AS7-D',
  chassis: 'Atlas',
  model: 'AS7-D',
  tonnage: 100,
  techBase: TechBase.INNER_SPHERE,
  techBaseMode: TechBaseMode.INNER_SPHERE,
  componentTechBases: createDefaultComponentTechBases(TechBase.INNER_SPHERE),
  bvContext: undefined as IMechBVContext | undefined,
  rulesLevel: RulesLevel.STANDARD,
  year: 3025,
  role: 'Juggernaut',
  configuration: MechConfiguration.BIPED,
  engineType: EngineType.STANDARD,
  engineRating: 300,
  gyroType: GyroType.STANDARD,
  internalStructureType: InternalStructureType.STANDARD,
  cockpitType: CockpitType.STANDARD,
  armorType: ArmorTypeEnum.STANDARD,
  armorAllocation: createEmptyArmorAllocation(),
  heatSinkType: HeatSinkType.SINGLE,
  heatSinkCount: 10,
  enhancement: null,
  jumpMP: 0,
  equipment: [],
};

describe('PreviewTab', () => {
  it('keeps local drawing with the open editor through edits and tab switches, never the saved id', () => {
    const original = (mockOwner = {});
    const { rerender, unmount } = render(<PreviewTab />);
    fireEvent.click(screen.getByRole('button', { name: 'Draw dots' }));
    expect(mockToolbarDrawing).toBeDefined();
    storeState.role = 'Brawler';
    rerender(<PreviewTab />);
    expect(mockCanvasUnitConfig?.role).toBe('Brawler');
    expect(mockPreviewDrawing).toBeDefined();
    expect(mockToolbarDrawing).toBe(mockPreviewDrawing);
    unmount();
    const other = render(<PreviewTab />);
    expect(mockPreviewDrawing).toBeDefined();
    mockOwner = {};
    other.rerender(<PreviewTab />);
    expect(mockToolbarDrawing).toBeUndefined();
    mockOwner = original;
    other.rerender(<PreviewTab />);
    fireEvent.click(screen.getByRole('button', { name: 'Use published dots' }));
    expect(mockPreviewDrawing).toBeUndefined();
    expect(mockToolbarDrawing).toBeUndefined();
  });
  it('updates the shared preview/export role when Fluff changes', () => {
    const { rerender } = render(<PreviewTab />);
    expect(mockCanvasUnitConfig).toMatchObject({ role: 'Juggernaut' });
    storeState.role = 'Brawler';
    rerender(<PreviewTab />);
    expect(mockCanvasUnitConfig).toMatchObject({ role: 'Brawler' });
    expect(mockCanvasUnitConfig).toBe(mockToolbarUnitConfig);
  });
  beforeEach(() => {
    mockOwner = {};
    storeState.techBaseMode = TechBaseMode.INNER_SPHERE;
    storeState.componentTechBases = createDefaultComponentTechBases(
      TechBase.INNER_SPHERE,
    );
    storeState.bvContext = undefined;
    mockCalculatedMech = undefined;
    storeState.role = 'Juggernaut';
    mockRegistryReady = false;
    mockRegistryError = null;
    mockRegistryRetry.mockReset();
    mockCanvasUnitConfig = undefined;
    mockToolbarUnitConfig = undefined;
    (useUnitStore as unknown as jest.Mock).mockImplementation(
      (selector: (state: typeof storeState) => unknown) => selector(storeState),
    );
  });

  it('shares one projection with canvas and toolbar and refreshes on registry readiness', () => {
    const { rerender } = render(<PreviewTab />);

    expect(screen.getByTestId('preview-bv')).toBeEmptyDOMElement();
    expect(mockCanvasUnitConfig?.battleValue).toBeUndefined();
    expect(mockCanvasUnitConfig).toBe(mockToolbarUnitConfig);

    mockRegistryReady = true;
    rerender(<PreviewTab />);

    expect(screen.getByTestId('preview-bv')).toHaveTextContent('1234');
    expect(mockCanvasUnitConfig).toBe(mockToolbarUnitConfig);
  });

  it('shows unavailable alert with retry when equipment catalog fails to load', () => {
    mockRegistryReady = false;
    mockRegistryError = new Error('weapons/energy-ppc.json failed');
    render(<PreviewTab />);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Record sheet preview unavailable');
    expect(alert).toHaveTextContent("Can't load equipment data");
    expect(alert).not.toHaveTextContent('weapons/energy-ppc.json failed');
    expect(screen.queryByTestId('preview-bv')).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Retry equipment catalog' }),
    );
    expect(mockRegistryRetry).toHaveBeenCalledTimes(1);
  });

  it('forwards chassis provenance and refreshes Preview on a chassis-only edit', () => {
    const normalized = normalizeUnitConfiguration(chassisDesign('CLAN'), []);
    storeState.techBaseMode = TechBaseMode.MIXED;
    storeState.componentTechBases = normalized.componentTechBases;
    storeState.bvContext = normalized.bvContext;
    mockRegistryReady = true;
    const { rerender } = render(<PreviewTab />);
    expect(mockCalculatedMech?.chassisTechBase).toBe(TechBase.CLAN);
    expect(mockCalculatedMech?.techBaseMode).toBe(TechBaseMode.MIXED);
    // The projection input comes from the one owner, so Preview carries the same bvContext the
    // status bar projects. (Was `toBeUndefined()`: a #3316 scope choice that the 4,263-unit
    // measurement showed to be a defect.)
    expect(mockCalculatedMech?.bvContext).toBe(normalized.bvContext);
    storeState.componentTechBases = {
      ...storeState.componentTechBases,
      chassis: TechBase.INNER_SPHERE,
    };
    rerender(<PreviewTab />);
    expect(mockCalculatedMech?.chassisTechBase).toBe(TechBase.INNER_SPHERE);
  });
});
