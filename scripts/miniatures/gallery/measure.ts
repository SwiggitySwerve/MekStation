/**
 * Rehearse the same stock, custom and damaged assemblies on each real mesh.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { type ICustomWeaponPlacement } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { withCoverPlates } from '@/components/gameplay/miniatureAssets/coverPlate';
import { partsFromSurfaces } from '@/components/gameplay/miniatureAssets/decode';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  ChassisSource,
  HardpointFacing,
  hardpointTableErrors,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  omittedSectionsForLocations,
  SectionId,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { isArmLocation } from '@/types/construction/mechConfigHelpers';

import type { IHangingGun } from '../hangingGuns';
import type { IBarrelAxis } from './barrelAxis';
import type { IHeldAssembly } from './heldAssembly';
import type { IHeldTool } from './heldTool';
import type { IGalleryJob } from './inputs';
import type { IArtistStock } from './stockPieces';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { assembleCustomMount, segmentBodySurfaces } from '../meshMemory';
import {
  checkPointsSurface,
  mergePoints,
  readPointsFile,
} from '../mounts/points';
import { fitArcherHeadRearSeat } from './archerHeadRearSeat';
import { fitArcherSecondarySeat } from './archerSecondarySeats';
import { fitArmPlug } from './armPlug';
import { fitArmRail } from './armRail';
import { fitAssassinPods, type IAssassinPod } from './assassinPods';
import { fitBarrels } from './barrels';
import { fitBaySideRails } from './baySideRails';
import { pinBlackjackTorsos, pinBlackjackShoulders } from './blackjack';
import { fitBladeArm } from './bladeArm';
import { fitBlankShoulders } from './blankShoulders';
import { fitCabLasers } from './cabLasers';
import { fitCheekBank, type ICheekBank } from './cheekBank';
import { fitChestCollars, type IChestCollars } from './chestCollars';
import { fitChestDoors } from './chestDoors';
import { fitClawArms } from './clawArms';
import { fitClintLaser } from './clintOutlets';
import { registerTorsoCollars } from './collarBounds';
import { settleLengths, tableLengths } from './coveredLengths';
import { galleryCutPlan } from './cuts';
import { registerTorsoAttachments } from './cutsAttachments';
import { fitCelerityCuts } from './cutsCelerity';
import { registerFlankPlates } from './cutsFlankPlates';
import { registerHandCollars } from './cutsHandCollars';
import { protectHipSockets } from './cutsHip';
import { fitPairedFlankSeats } from './cutsPairedFlanks';
import { clearArmShards } from './cutsShard';
import { registerGrilleWalls } from './cutsShoulderWalls';
import { dervishHipArmour } from './dervishHipArmour';
import { finalizeLimbCuts } from './finalizeLimbCuts';
import { hangingBacks, hoveringLenses, unheeled, withHeels } from './gunBacks';
import { HUNCHBACK } from './hunchbackCuts';
import {
  measureStock,
  type IStockLoadouts,
  type IStockToolEvidence,
} from './measureStock';
import { OBSERVED_SWORD_WARNING } from './observedSword';
import { fitOffsetLauncher } from './offsetLauncher';
import { closeOrionFlanks } from './orionFlankFaces';
import { placeArmOptic, type IArmOptic } from './pairedArmOptics';
import { registerPodShoulders } from './podBounds';
import { fitPodFaces, podContactAlternatives } from './pods';
import { isPreviewPose } from './previewRegistration';
import { placeHullBarrel } from './quadHullBarrel';
import { registerQuadRackDamage } from './quadRackDamage';
import { addRaisedArmGaps, fitRaisedArmClearance } from './raisedArmClearance';
import { registerRaisedRacks } from './raisedRacks';
import { fitBoreLimits } from './recessClearance';
import {
  atStudioSeats,
  exerciseLoadout,
  refineSeats,
  seatPlaces,
  type GalleryTable,
} from './refine';
import { refineSupport } from './refineSupport';
import { checkRegistration, collarMatches } from './registration';
import { repairArm } from './repairArm';
import { repairChinLimbs } from './repairChinLimbs';
import { repairFragments, type IFragmentRepair } from './repairFragments';
import { repairLegs } from './repairLegs';
import { repairMirroredLimbs } from './repairMirroredLimbs';
import { repairSplitHips } from './repairSplitHips';
import { fitHeadOptic, type IHeadOptic } from './retainedHeadOptic';
import { fitRetainedRack, type IRetainedRack } from './retainedHeadRack';
import { registerRoofLaunchers } from './roofLaunchers';
import { applyScorpionThighs, type IScorpionThighPlan } from './scorpionThighs';
import { seatScene, type ISeatScene } from './seatProjection';
import { alternativeGallerySeats, fitGallerySeats } from './seats';
import { fitShinPlates } from './shinPlates';
import { fitShoulderBrackets } from './shoulderBrackets';
import { refineSocketContacts } from './socketContacts';
import { addSocketSeats } from './sockets';
import { fitToolSaddles } from './toolSaddles';
import { fitTreadSeats } from './treadSeats';
import { fitTripodSeats } from './tripodSeats';
import { createGalleryVerifier } from './verify';
import { createSectionGeometryCheck } from './verifySections';
import { fitVictorSeats, type IVictorSeats } from './victorSeats';
import { frameGalleryViews, renderGalleryViews } from './views';
import { fitWristGuns } from './wristGuns';

interface IMeasureInput extends IStockLoadouts {
  readonly geometry: IGalleryGeometry;
  readonly views: boolean;
  readonly optic?: IHeadOptic;
  readonly retainedRack?: IRetainedRack;
  readonly assassinPods?: readonly IAssassinPod[];
  readonly armOptic?: IArmOptic;
  readonly bank?: ICheekBank;
  /** The seats which an earlier pass found unsuited to a lens's length. */
  readonly lensless?: readonly string[];
}

interface IMeasuredLevel {
  readonly grip?: IHeldAssembly;
  readonly surfaces: readonly IMiniatureSurface[];
  readonly record: IStockToolEvidence & {
    readonly input: IGalleryJob['asset'][MountLevel];
    readonly surfaceHash: string;
    readonly table: GalleryTable;
    readonly removals: readonly IRemoval[];
    readonly armOptic?: IArmOptic;
    readonly repairs: IFragmentRepair['repairs'];
    readonly warnings: readonly string[];
    readonly moved: readonly string[];
    readonly adjustedCuts: readonly SectionId[];
    readonly issues: readonly string[];
    readonly probeIssues: readonly string[];
    readonly customIssues: readonly string[];
    readonly sectionIssues: readonly string[];
    readonly registrationIssues: readonly string[];
    readonly customLoadout: readonly IMiniatureMount[];
    readonly stockPlacements: readonly ICustomWeaponPlacement[];
    readonly stockPieces?: IArtistStock['pieces'];
    readonly damage: {
      readonly omittedSections: readonly SectionId[];
      readonly lost: readonly string[];
      readonly surviving: readonly string[];
    };
  };
  readonly stockIssues: readonly string[][];
  /** The stock guns whose back stands in the air, per loadout. They are no
   * issues of the variant, and are listed by themselves. */
  readonly stockBacks: readonly IHangingGun[][];
  /** The seats whose gun the length of a lens does not suit on this mesh. */
  readonly unsuited: readonly string[];
  readonly customPlacements: readonly ICustomWeaponPlacement[];
  readonly artistStock?: IArtistStock;
  readonly png: Buffer | undefined;
  readonly locate?: ReturnType<typeof frameGalleryViews>['locate'];
}

export async function measureLevel(
  input: IMeasureInput,
  level: MountLevel,
  {
    original,
    strip,
    socketSource,
    chestCollars,
    victorSeats,
    paired,
    cutPlan,
    hullAxis,
    heldTool,
    secondTool,
    observedTool,
  }: {
    original: readonly IMiniatureSurface[];
    strip: IStripResult;
    socketSource?: IStripResult['surfaces'];
    chestCollars?: IChestCollars;
    victorSeats?: IVictorSeats;
    paired: readonly IRemoval[];
    cutPlan?: ReturnType<typeof galleryCutPlan> &
      Pick<IFragmentRepair, 'damageCuts'> &
      IScorpionThighPlan;
    hullAxis?: IBarrelAxis;
    heldTool?: IHeldTool;
    secondTool?: IHeldTool;
    observedTool?: IHeldTool;
  },
  studio?: readonly ISeatHardpoint[],
): Promise<IMeasuredLevel> {
  const reference = studio && unheeled(studio);
  const { body, asset, geometry, stockId, loadouts } = input;
  const { configuration, sections, rigid, rearLocations } = geometry;
  const sizing = { tonnage: body.tonnage, chassisId: asset.id };
  if (
    original.some((s) => s.group === G.Upper) === rigid ||
    !original.some((s) => s.group === G.Lower)
  )
    throw Error(`Unexpected motion groups for ${asset.id} ${level}`);
  const stock = loadouts[body.variantIds.indexOf(stockId)];
  const { removals, warnings } = strip;
  const { seed, refined } = cutPlan ?? galleryCutPlan(strip.surfaces, geometry);
  const legs =
    repairLegs(strip.surfaces, refined, configuration) ??
    repairSplitHips(strip.surfaces, refined, configuration, paired);
  const afterLegs = legs?.surfaces ?? strip.surfaces;
  const legCuts = legs?.cuts ?? refined;
  const hand =
    repairFragments(afterLegs, legCuts, configuration) ??
    repairArm(afterLegs, legCuts, configuration) ??
    repairMirroredLimbs(afterLegs, legCuts, configuration, paired) ??
    repairChinLimbs(afterLegs, legCuts, configuration, paired);
  const repaired = hand ?? legs;
  const surfaces = repaired?.surfaces ?? strip.surfaces;
  const repairs = [...(legs?.repairs ?? []), ...(hand?.repairs ?? [])];
  const collars = registerTorsoCollars(
    surfaces,
    repaired?.cuts ?? refined,
    paired,
    configuration,
    reference,
  );
  const shoulders = registerPodShoulders(surfaces, collars, paired);
  const attachments = registerTorsoAttachments(
    surfaces,
    shoulders,
    paired,
    configuration,
  );
  const attached = registerRoofLaunchers(
    surfaces,
    attachments,
    paired,
    configuration,
  );
  const hips =
    rigid || (legs && !paired.length)
      ? protectHipSockets(surfaces, attached, configuration)
      : attached;
  const limbs = clearArmShards(surfaces, hips, configuration, paired);
  const quad = registerQuadRackDamage(surfaces, limbs, paired, configuration);
  const celerity = !paired.length
    ? fitCelerityCuts(asset, surfaces, quad, geometry, level, sizing)
    : undefined;
  const racks = registerRaisedRacks(
    surfaces,
    celerity?.cuts ?? quad,
    paired,
    configuration,
    stock,
  );
  const panels = registerGrilleWalls(surfaces, racks, paired, configuration);
  const handCuts = pinBlackjackTorsos(
    asset.id,
    registerHandCollars(surfaces, panels, paired, configuration, reference),
    (cut) => !createSectionGeometryCheck(surfaces)(cut).length,
  );
  const fittingWarnings: string[] = [];
  // Keep the original gun regions below the towers while assigning the
  // separate panel and its damage boundary to the side torso.
  const blank =
    fitBlankShoulders(surfaces, handCuts, paired, configuration, stock) ??
    fitChestDoors({
      surfaces,
      geometry,
      cuts: handCuts,
      paired,
      stock,
      reference,
    }) ??
    fitCheekBank(surfaces, handCuts, input.bank?.[level]) ??
    fitClawArms(
      { surfaces, geometry, cuts: handCuts, paired, stock, reference },
      heldTool && secondTool ? [heldTool, secondTool] : undefined,
    ) ??
    fitWristGuns(
      { surfaces, geometry, cuts: handCuts, paired, stock, reference },
      level,
      sizing,
      fittingWarnings,
    ) ??
    fitArmRail(
      { surfaces, geometry, cuts: handCuts, paired, stock, reference },
      level,
    ) ??
    (!asset.designId
      ? (fitBladeArm(
          surfaces,
          handCuts,
          paired,
          configuration,
          stock,
          reference,
          original,
        ) ??
        fitToolSaddles(surfaces, handCuts, paired, geometry, stock, reference))
      : undefined);
  const cuts = blank?.cuts ?? handCuts;
  // Rejoining a split pelvis changes the motion bounds, but leaves the
  // original mounting patches intact. Keep their projection and validate
  // every seat against the repaired sections below.
  const joinedPelvis =
    !hand && legs?.repairs.some((r) => r.section === SectionId.PELVIS);
  // Interior relief can change which contact a projection chooses. Locate
  // the original sockets first, then verify them on the finished body.
  const mounting = repaired ? surfaces : (socketSource ?? surfaces);
  const primary = fitGallerySeats(
    joinedPelvis ? strip.surfaces : mounting,
    geometry,
    joinedPelvis
      ? handCuts.map((c) =>
          c.group === G.Lower
            ? (refined.find((old) => old.section === c.section) ?? c)
            : c,
        )
      : handCuts,
    removals,
    reference,
  );
  const headSeats = fitHeadOptic(
    celerity?.place(primary, fittingWarnings) ?? primary,
    cuts,
    input.optic,
  );
  const rackSeats = fitRetainedRack(headSeats, cuts, input.retainedRack);
  const armSeats = placeArmOptic(
    fitAssassinPods(rackSeats, input.assassinPods),
    input.armOptic,
  );
  const rails = fitBaySideRails(
    {
      surfaces,
      geometry,
      cuts,
      paired,
      seats: placeHullBarrel(armSeats, hullAxis),
      stock,
      reference,
    },
    loadouts,
    sizing,
  );
  const sockets = addSocketSeats(
    mounting,
    geometry,
    cuts,
    paired,
    rails,
    reference,
  );
  const positioned = fitTripodSeats(
    surfaces,
    geometry,
    cuts,
    paired,
    sockets,
    reference,
  );
  const barrels = fitBarrels(
    paired,
    fitPodFaces(mounting, geometry, cuts, paired, positioned, stock, original),
  );
  const hardware = fitClintLaser(barrels, strip.estimatedLeftLaserSize, {
    surfaces,
    geometry,
    cuts,
    level,
    sizing,
  });
  const brackets = {
    surfaces,
    geometry,
    cuts,
    paired,
    seats: blank?.place(hardware) ?? hardware,
    stock,
    reference,
  };
  const plates = fitShinPlates({ ...brackets, seats: fitArmPlug(brackets) });
  const treads = fitTreadSeats({ ...brackets, seats: plates });
  // Retain the intact mounting patches unless a corrected shoulder takes
  // the backing of an estimated torso seat. Verify all final sockets below.
  const flankCuts = registerFlankPlates(
    surfaces,
    treads.cuts,
    paired,
    configuration,
  );
  const mounts = fitPairedFlankSeats({ ...brackets, ...treads }, flankCuts);
  const damageCuts = [
    ...(hand?.damageCuts ?? []),
    ...(cutPlan?.damageCuts ?? []),
  ];
  const fittedCuts = applyScorpionThighs(flankCuts, cutPlan);
  const bodyCuts = pinBlackjackShoulders(
    asset.id,
    damageCuts.length ? [...fittedCuts, ...damageCuts] : fittedCuts,
  );
  // Remove each entire collar before a broader torso plane can bisect it.
  const sectionCuts = chestCollars
    ? [...chestCollars.cuts, ...bodyCuts]
    : bodyCuts;
  const banks = fitChestCollars(
    { ...mounts, cuts: sectionCuts, seats: fitShoulderBrackets(mounts) },
    chestCollars,
  );
  const fittedSections = [
    ...(chestCollars?.cuts ?? []),
    ...bodyCuts.filter((cut, i) => cut !== seed[i]),
  ].map((cut) => cut.section);
  const launchers = fitOffsetLauncher(
    {
      ...mounts,
      cuts: sectionCuts,
      seats: fitCabLasers({ ...mounts, seats: banks }, level, sizing),
    },
    loadouts,
  );
  const trial: GalleryTable = {
    version: 1,
    source: ChassisSource.GALLERY_CANDIDATE,
    chassisId: asset.id,
    configuration,
    ...(rigid ? { rigid: true } : {}),
    sections,
    joints: [],
    hardpoints: victorSeats
      ? fitVictorSeats(
          { ...mounts, cuts: sectionCuts, seats: launchers },
          victorSeats,
        )
      : launchers,
    sectionCuts,
  };
  const probe = exerciseLoadout(configuration, rearLocations);
  // Show an intelligible mixed build in the sheet. The all-location probe
  // separately checks back-facing and distal seats, including quad legs.
  const custom = probe
    .filter(
      (m) =>
        m.location &&
        !m.isRearMounted &&
        (m.location === L.LEFT_TORSO ||
          m.location === L.RIGHT_TORSO ||
          isArmLocation(m.location) ||
          m.location === L.FRONT_LEFT_LEG ||
          m.location === L.FRONT_RIGHT_LEG),
    )
    .map((m) =>
      paired.some(
        (r) => !r.rear && r.location === m.location && r.openings && r.reach,
      )
        ? { ...m, name: 'LRM 20', equipmentId: 'lrm-20' }
        : m,
    );
  const rows = [probe, custom, ...loadouts];
  const fitBores = (s: ISeatHardpoint) => fitBoreLimits(s, surfaces, level);
  const source = {
    assetId: asset.id,
    level,
    bodySurfaces: surfaces,
    tonnage: body.tonnage,
  };
  const stockOn = (table: GalleryTable) =>
    assembleCustomMount({ ...source, table, loadout: stock });
  const pairs = (table: GalleryTable) =>
    collarMatches(paired, table.hardpoints, stockOn(table).placements);
  const projected = {
    ...trial,
    hardpoints: fitRaisedArmClearance(
      trial,
      surfaces,
      level,
      sizing,
      fittingWarnings,
      loadouts,
      reference,
    ),
  };
  // The board takes the studio's free seats where its own mesh led elsewhere.
  // A seat on a printed collar stays, and the preview pose has its own search.
  const printed = reference && pairs(projected);
  const initial = {
    ...trial,
    hardpoints: (reference && printed
      ? atStudioSeats(
          projected.hardpoints,
          reference,
          (seat) => printed.has(seat) || isPreviewPose(seat),
        )
      : projected.hardpoints
    ).map(fitBores),
  };
  const verifier = createGalleryVerifier(
    surfaces,
    initial,
    level,
    body.tonnage,
  );
  const places = seatPlaces(initial, pairs, reference);
  const alternatives = (placed: readonly ISeatHardpoint[], id: string) =>
    places(
      id,
      alternativeGallerySeats(
        surfaces,
        geometry,
        sectionCuts,
        removals,
        placed,
        id,
        undefined,
        reference,
      ),
    );
  // Seats are placed with the lengths of the table. A length taken from a
  // barrel then has to fit the place, and never moves a gun out of it.
  const placer = tableLengths(verifier);
  const fit = refineSeats(initial, rows, placer.checkLoadout, alternatives);
  let scene: ISeatScene | undefined;
  const contacts = {
    paired,
    reference,
    placements: (table: GalleryTable) => stockOn(table).placements,
  };
  const samples = (seat: ISeatHardpoint, fine = false) => {
    scene ??= seatScene(surfaces, geometry, sectionCuts);
    return (
      scene?.along(seat.anchor.rest, fine).visible.get(seat.location) ?? []
    );
  };
  const supported = refineSupport(
    fitArcherHeadRearSeat(
      fitArcherSecondarySeat(fit, rows, placer, samples),
      rows,
      rearLocations,
      sizing,
      placer,
      samples,
    ),
    rows,
    placer,
    (placed, id, omitted) =>
      places(
        id,
        alternativeGallerySeats(
          segmentBodySurfaces(surfaces, omitted, sectionCuts).surfaces,
          geometry,
          sectionCuts,
          removals,
          placed,
          id,
        ),
      ),
    { ...contacts, samples },
  );
  const placed = refineSocketContacts(supported, rows, placer, {
    ...contacts,
    samples: (seat) => samples(seat, true),
    alternatives,
    podAlternatives: (seat, root, prior, seats) => {
      scene ??= seatScene(surfaces, geometry, sectionCuts);
      return podContactAlternatives(scene, seat, root, prior, seats).map(
        fitBores,
      );
    },
  });
  const {
    table: seated,
    moved,
    issues: [probeIssues, customIssues, ...stockIssues],
    sectionIssues: fittedIssues,
    lensFaults,
  } = settleLengths(placed, rows, verifier, {
    placements: (table, loadout) =>
      assembleCustomMount({ ...source, table, loadout }).placements,
    sizing,
    studio: reference,
    lensless: input.lensless,
  });
  const {
    table: finalized,
    sectionIssues: originalSectionIssues,
    adjustedCuts,
  } = finalizeLimbCuts(
    seated,
    surfaces,
    fittedIssues,
    fittedSections,
    verifier.checkSections,
  );
  // Only now close the Orion's flank windows, so that no seat or socket is
  // fitted against a face the artist did not sculpt. The stock, custom and
  // damaged assemblies, the sheet and the recorded hash use the closed body.
  // The probe, custom, stock and section checks above ran on the open one;
  // galleryOrionFlankFaces.test.ts repeats them all on the closed
  // body. Every other model gets back the array it gave.
  const closed = closeOrionFlanks(
    asset.id,
    surfaces,
    finalized.sectionCuts ?? [],
  );
  // Then the Dervish's hip armour is cut free and handed to the legs, under
  // the same cuts. It too ships a body the checks above did not see;
  // galleryDervishHipArmour.test.ts repeats them on it. Every other model
  // gets back the array it gave.
  const handed = dervishHipArmour(
    asset.id,
    level,
    closed,
    finalized.sectionCuts ?? [],
  );
  // The mech's measured connection points, then the cut faces its guns cover.
  const points = readPointsFile(asset.id);
  if (points)
    checkPointsSurface(points, asset.id, { [level]: surfaceDigest(handed) });
  const plated = withCoverPlates(
    points ? mergePoints(finalized, points, level) : finalized,
    handed,
  );
  // Added points and plates are hardware the checks above did not see, so the
  // stock variants are checked again. The probe and custom guns are not.
  let sectionIssues = originalSectionIssues;
  if (plated !== finalized) {
    const merged = createGalleryVerifier(handed, plated, level, body.tonnage);
    loadouts.forEach((row, i) => (stockIssues[i] = merged.checkLoadout(row)));
    // The arm guns move from the hands to the forearms. Check support against
    // the actual seats after each hand leaves.
    if (asset.id === HUNCHBACK) sectionIssues = merged.checkSections();
  }
  // The seats are final. A hanging stock gun gets a longer heel where armor
  // is close behind it; a heel changes no issue and moves nothing.
  const scenery = { body: handed, level, tonnage: body.tonnage };
  const table = withHeels(plated, loadouts, [probe, custom], scenery);
  const unsuited = Array.from(
    new Set([...lensFaults, ...hoveringLenses(table, rows, scenery)]),
  );
  const issues = hardpointTableErrors(table);
  for (const mount of probe) {
    const facing = mount.isRearMounted
      ? HardpointFacing.REAR
      : HardpointFacing.FRONT;
    if (
      !table.hardpoints.some(
        (s) => s.location === mount.location && s.facing === facing,
      )
    )
      issues.push('seat-missing:' + mount.instanceId);
  }
  const base = { ...source, bodySurfaces: handed, table };
  const { stockFit, artistStock, grip, evidence } = measureStock(input, {
    level,
    table,
    original,
    surfaces: handed,
    paired,
    heldTool,
    secondTool,
    observedTool,
    stockIssues,
  });
  const selected = body.variantIds.indexOf(stockId);
  const artists = artistStock?.pieces.map((p) => p.instanceId) ?? [];
  const stockBacks = hangingBacks(table, loadouts, scenery, (i) =>
    i === selected ? artists : [],
  );
  addRaisedArmGaps(
    fittingWarnings,
    loadouts,
    (loadout) => assembleCustomMount({ ...base, loadout }).placements,
    stockIssues,
  );
  const registrationIssues = checkRegistration(
    paired,
    table.hardpoints,
    stockFit.placements,
  );
  const omittedSections = omittedSectionsForLocations(
    [L.LEFT_TORSO],
    configuration,
  );
  const fitted = assembleCustomMount({ ...base, loadout: custom });
  const damaged = assembleCustomMount({
    ...base,
    loadout: custom,
    omittedSections,
  });
  const lost = fitted.placements
    .filter((p) => omittedSections.includes(p.section))
    .map((p) => p.instanceId);
  const surviving = damaged.placements.map((p) => p.instanceId);
  if (
    !lost.length ||
    !surviving.length ||
    !damaged.parts.length ||
    fitted.placements.some(
      (p) =>
        surviving.includes(p.instanceId) ===
        omittedSections.includes(p.section),
    )
  )
    sectionIssues.push('cut-cascade:left-torso');
  const sheet = input.views
    ? {
        chassis: body.chassis,
        modelId: asset.id,
        stockId: observedTool
          ? stockId + ' (unlabelled sword preview)'
          : stockId,
        loss: L.LEFT_TORSO,
        original: partsFromSurfaces(asset.id, original),
        stripped: partsFromSurfaces(asset.id, handed),
        stock: stockFit.parts,
        custom: fitted.parts,
        damaged: damaged.parts,
      }
    : undefined;
  const frame = sheet && frameGalleryViews(sheet);
  return {
    surfaces: handed,
    record: {
      input: asset[level],
      surfaceHash: surfaceDigest(handed),
      table,
      removals,
      ...(input.armOptic ? { armOptic: input.armOptic } : {}),
      repairs,
      warnings: [
        ...warnings,
        ...fittingWarnings,
        ...(observedTool ? [OBSERVED_SWORD_WARNING] : []),
        ...(legs?.warnings ?? []),
        ...(hand?.warnings ?? []),
      ],
      moved,
      adjustedCuts,
      issues,
      probeIssues,
      customIssues: [...customIssues, ...fittingWarnings],
      sectionIssues,
      registrationIssues,
      customLoadout: custom,
      stockPlacements: stockFit.placements,
      ...(artistStock ? { stockPieces: artistStock.pieces } : {}),
      ...evidence,
      damage: { omittedSections, lost, surviving },
    },
    stockIssues,
    stockBacks,
    unsuited,
    customPlacements: fitted.placements,
    artistStock,
    grip,
    png: sheet && (await renderGalleryViews(sheet, frame)),
    locate: frame?.locate,
  };
}
