/**
 * Local pinned fixtures and production-path helpers for
 * aerospaceNumericRoundTrip.test.ts.
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` goalPins):
 * - MegaMek: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * - MegaMekLab: `62bf19360382049e2e6a1e8f24e859e27bdc5878`
 * - mm-data: `50f7efef0c9f775b0258f8283525ed4f906e1985`
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import type { IUnitContract } from '@/types/contracts';
import type { IEquipmentItem } from '@/types/equipment';
import type { AerospaceState } from '@/unit-editor/aerospaceState';
import type { AerospaceEditorMassAvailable } from '@/utils/construction/aerospace/editorMass';

import { exportAerospace } from '@/services/conversion/BlkExportServiceCore.exporters';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { UnitRepository } from '@/services/units/UnitRepository';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';
import { Era } from '@/types/temporal/Era';
import { computeAerospaceConstructionMass } from '@/utils/construction/aerospace/sourceMass';
import { tonnageDifference } from '@/utils/physical/tonnage';
import { serializeCustomAerospaceState } from '@/utils/serialization/CustomUnitSerializer';

import aerospaceCapitalFixtures from '../../handlers/__tests__/fixtures/aerospace-capital-validity.json';
import fixedWingFixtures from '../../handlers/__tests__/fixtures/fixed-wing-support.json';
import { isDefinitionForFamily } from '../definitionTypes';
import { UnitLoaderService } from '../unitLoader';

export const PINNED_MEGAMEK_SHA = '48fcb2f64a1b3f2d575707ce5653dad64927b587';
export const PINNED_MM_DATA_SHA = '50f7efef0c9f775b0258f8283525ed4f906e1985';

export interface PinnedBlkFixture {
  readonly path: string;
  readonly sha256: string;
  readonly content: string;
}

function findExistingFixture(
  rows: readonly {
    readonly path: string;
    readonly sha256: string;
    readonly content: string;
  }[],
  suffix: string,
): PinnedBlkFixture {
  const row = rows.find((entry) => entry.path.endsWith(suffix));
  if (!row) throw new Error(`Missing existing pinned BLK fixture: ${suffix}`);
  return { path: row.path, sha256: row.sha256, content: row.content };
}

export const PINNED_BLKS: Readonly<{
  ahab443: PinnedBlkFixture;
  ahab443b: PinnedBlkFixture;
  kingKarnovKc6: PinnedBlkFixture;
  dragonstar3060: PinnedBlkFixture;
  intrepid2331: PinnedBlkFixture;
  dropshipCaspar: PinnedBlkFixture;
}> = {
  ahab443: {
    path: 'fighters/TRO3050U/IS/Ahab AHB-443.blk',
    sha256: '8510db3add8f2b5b04a5aafb374dab5746587314ff8963b5654aecd5b8b638b2',
    content:
      "# MegaMek Data (C) 2025-2026 by The MegaMek Team is licensed under CC BY-NC-SA 4.0.\n# To view a copy of this license, visit https://creativecommons.org/licenses/by-nc-sa/4.0/\n#\n# NOTICE: The MegaMek organization is a non-profit group of volunteers\n# creating free software for the BattleTech community.\n#\n# MechWarrior, BattleMech, `Mech and AeroTech are registered trademarks\n# of The Topps Company, Inc. All Rights Reserved.\n#\n# Catalyst Game Labs and the Catalyst Game Labs logo are trademarks of\n# InMediaRes Productions, LLC.\n#\n# MechWarrior Copyright Microsoft Corporation. MegaMek Data was created under\n# Microsoft's \"Game Content Usage Rules\"\n# <https://www.xbox.com/en-US/developers/rules> and it is not endorsed by or\n# affiliated with Microsoft.\n\n#Saved from version 0.51.01 on 2026-07-12\n<UUID>\n019f583e-ad9c-7ae7-9268-b40afbdc44f7\n</UUID>\n\n<UnitType>\nAeroSpaceFighter\n</UnitType>\n\n<Name>\nAhab\n</Name>\n\n<Model>\nAHB-443\n</Model>\n\n<mul id:>\n17\n</mul id:>\n\n<year>\n2703\n</year>\n\n<type>\nIS Level 2\n</type>\n\n<role>\nAttack Fighter\n</role>\n\n<motion_type>\nAerodyne\n</motion_type>\n\n<SafeThrust>\n5\n</SafeThrust>\n\n<cockpit_type>\n0\n</cockpit_type>\n\n<heatsinks>\n14\n</heatsinks>\n\n<sink_type>\n0\n</sink_type>\n\n<fuel>\n400\n</fuel>\n\n<engine_type>\n0\n</engine_type>\n\n<armor_type>\n0\n</armor_type>\n\n<armor_tech_rating>\n0\n</armor_tech_rating>\n\n<armor_tech_level>\n1\n</armor_tech_level>\n\n<armor>\n84\n59\n59\n46\n</armor>\n\n<Nose Equipment>\nLarge Laser\nISNarcBeacon\n</Nose Equipment>\n\n<Left Wing Equipment>\nLRM 20\nSRM 6\n</Left Wing Equipment>\n\n<Right Wing Equipment>\nLRM 20\nSRM 6\n</Right Wing Equipment>\n\n<Aft Equipment>\nMedium Laser\nMedium Laser\n</Aft Equipment>\n\n<Wings Equipment>\n</Wings Equipment>\n\n<Fuselage Equipment>\nISNarc Pods\nISNarc Pods\nISNarc Pods\nISNarc Pods\nIS Ammo LRM-20\nIS Ammo LRM-20\nIS Ammo LRM-20\nIS Ammo SRM-6\nIS Ammo LRM-20\nIS Ammo LRM-20\nIS Ammo LRM-20\nIS Ammo SRM-6\n</Fuselage Equipment>\n\n<capabilities>\n<p>The Ahab's primary striking power comes from its twin Delta Dart LRM-20 launchers, each supplied with three tons of ammunition, providing extended-range fire support capable of saturating a target area across multiple passes. At closer ranges, two Federated-6 SRM-6 launchers with two tons of shared ammunition deliver concentrated follow-up strikes. An Apple Churchill Guiding Light NARC missile beacon, added in the 2703 production revision, dramatically improves missile accuracy by painting targets for coordinated squadron fire. A single Thunderbolt 2C large laser serves primarily as a backup weapon when ammunition stores are depleted, while two rear-mounted Ceres Arms medium lasers provide modest deterrence against pursuers.</p><p>The PlasmaStar 270 fusion engine provides adequate thrust for the Ahab's ninety-ton mass but produces a noticeably low acceleration rate. Pilots have compared the fighter's handling to a \"floundering moose in molasses,\" noting the critical seconds required to reach operational speed. This sluggishness represents the design's most significant tactical weakness, making the Ahab vulnerable during approach runs in contested airspace. Fifteen and a half tons of Force Plus armor provide substantial protection across most arcs, though lighter coverage in the rear is a concern for pilots performing precision strikes in heavily defended territory. The Wakazashi Heavy Unlimited frame carries the entire weapons suite on a robust airframe designed to absorb punishment at the expense of agility.</p>\n</capabilities>\n\n<overview>\n<p>The Ahab is a ninety-ton heavy aerospace fighter originally developed by Harvard Company, Inc. during the height of the Star League era. Debuting as a prototype in 2697, the design was conceived as a dedicated missile platform capable of overwhelming heavily armored targets through sheer volume of fire. A full squadron of Ahabs could engage light and medium-class DropShips in a single pass, establishing the fighter as one of the most destructive aerospace platforms ever fielded. The definitive production model entered service in 2703, and though hampered by notoriously sluggish acceleration, the Ahab's devastating firepower and heavy armor made it a prized asset for SLDF task forces and Great House militaries throughout the Star League period.</p>\n</overview>\n\n<deployment>\n<p>The standard production Ahab, the AHB-443 entered service in 2703 as an upgrade to the original prototype, incorporating a NARC missile beacon that dramatically improved the fighter's ability to coordinate missile strikes with squadron mates. This is the variant most widely encountered across the Inner Sphere, particularly among Free Worlds League forces assigned to jump point defense stations. The majority of surviving AHB-443s trace their lineage to ComStar stockpiles maintained by Bannock-Braigh Aerospace during the Succession Wars.</p>\n</deployment>\n\n<history>\n<p>Harvard Company, Inc. originally produced the Ahab at facilities on both Terra and Epsilon Eridani beginning in 2697, with the initial prototype featuring additional medium lasers in the nose rather than the NARC beacon system incorporated into the later production model. The definitive AHB-443 entered production in 2703 and saw widespread distribution across SLDF forces and Great House militaries. Commanders with Ahab squadrons assigned to their task forces used the fighters to devastating effect against heavily fortified installations, and it was common for a full squadron to engage light and medium-class DropShips in a single coordinated pass.</p><p>Harvard Company went bankrupt in the early 3000s due to financial malfeasance, and production rights transferred to Bannock-Braigh Aerospace on Terra. BBA initially concentrated on manufacturing spare parts and minor upgrade packages rather than building new airframes in significant numbers. Critically, BBA sold its limited output exclusively to ComStar and deliberately neglected to provide parts or support to other military customers. As a result, Ahabs serving with the Great House militaries gradually fell into disuse and disrepair over the following decades. Many surviving airframes were downgraded to the earlier prototype configuration as advanced components like the NARC beacon became impossible to maintain.</p><p>Following the Word of Blake's seizure of Terra in 3058, Bannock-Braigh's longstanding ComStar contract became untenable, and the company's future shifted to its new masters. In 3061, BBA began manufacturing two new variants under Word of Blake direction. Though BBA was also producing parts and upgrade packages for the reconstituted SLDF and other House militaries during this period, the new Ahab variants were reserved exclusively for Blakist forces. The Free Worlds League fields the largest number of older Ahabs among the House militaries, with the League Admiralty assigning most of these heavy fighters to nadir and zenith jump point stations for system defense.</p><p>During the Jihad, Ahab squadrons featured prominently in some of the Word of Blake's most violent campaigns. Several squadrons proved instrumental in cracking the three main fortresses on Dieron during the Blakist siege of that world, helping turn the tide against the Combine's defenders. Newer variants appeared primarily among Protectorate Militia forces, and some mercenary commands employed by the Word of Blake were also observed fielding updated models alongside Protectorate units.</p>\n</history>\n\n<manufacturer>\nHarvard Company, Inc|Bannock-Braigh Aerospace|Harvard Company, Inc\n</manufacturer>\n\n<primaryFactory>\nEpsilon Eridani|Terra|Terra\n</primaryFactory>\n\n<systemManufacturers>\nCHASSIS:Wakazashi\nENGINE:PlasmaStar\nARMOR:Force Plus\nCOMMUNICATIONS:MyComm\nTARGETING:Antron\n</systemManufacturers>\n\n<systemModels>\nCHASSIS:Heavy Unlimited\nENGINE:270\nARMOR:Unknown\nCOMMUNICATIONS:LVR\nTARGETING:7\n</systemModels>\n\n<source>\nTR:3050,TR:3050U\n</source>\n\n<published>\nRS:3050Uu-C\n</published>\n\n<tonnage>\n90.0\n</tonnage>\n\n",
  },
  ahab443b: {
    path: 'fighters/TRO3075/Royals/Ahab AHB-443b.blk',
    sha256: '392feaeecf4d1530e727f7d20a441a2bbbb604061a9fd11ad351b9ec78bd1665',
    content:
      "# MegaMek Data (C) 2025-2026 by The MegaMek Team is licensed under CC BY-NC-SA 4.0.\n# To view a copy of this license, visit https://creativecommons.org/licenses/by-nc-sa/4.0/\n#\n# NOTICE: The MegaMek organization is a non-profit group of volunteers\n# creating free software for the BattleTech community.\n#\n# MechWarrior, BattleMech, `Mech and AeroTech are registered trademarks\n# of The Topps Company, Inc. All Rights Reserved.\n#\n# Catalyst Game Labs and the Catalyst Game Labs logo are trademarks of\n# InMediaRes Productions, LLC.\n#\n# MechWarrior Copyright Microsoft Corporation. MegaMek Data was created under\n# Microsoft's \"Game Content Usage Rules\"\n# <https://www.xbox.com/en-US/developers/rules> and it is not endorsed by or\n# affiliated with Microsoft.\n\n#Saved from version 0.51.01 on 2026-07-12\n<UUID>\n019f583e-af3b-7244-8dc1-93cb9481ceed\n</UUID>\n\n<UnitType>\nAeroSpaceFighter\n</UnitType>\n\n<Name>\nAhab\n</Name>\n\n<Model>\nAHB-443b\n</Model>\n\n<mul id:>\n3681\n</mul id:>\n\n<year>\n2703\n</year>\n\n<type>\nIS Level 2\n</type>\n\n<role>\nAttack Fighter\n</role>\n\n<motion_type>\nAerodyne\n</motion_type>\n\n<SafeThrust>\n5\n</SafeThrust>\n\n<cockpit_type>\n0\n</cockpit_type>\n\n<heatsinks>\n14\n</heatsinks>\n\n<sink_type>\n1\n</sink_type>\n\n<fuel>\n400\n</fuel>\n\n<engine_type>\n0\n</engine_type>\n\n<armor_type>\n19\n</armor_type>\n\n<armor_tech_rating>\n0\n</armor_tech_rating>\n\n<armor_tech_level>\n-1\n</armor_tech_level>\n\n<armor>\n92\n66\n66\n53\n</armor>\n\n<Nose Equipment>\nISERLargeLaser\nISNarcBeacon\n</Nose Equipment>\n\n<Left Wing Equipment>\nLRM 20\nSRM 6\n</Left Wing Equipment>\n\n<Right Wing Equipment>\nLRM 20\nSRM 6\n</Right Wing Equipment>\n\n<Aft Equipment>\nMedium Laser\nMedium Laser\n</Aft Equipment>\n\n<Wings Equipment>\n</Wings Equipment>\n\n<Fuselage Equipment>\nISNarc Pods\nISNarc Pods\nISNarc Pods\nISNarc Pods\nIS Ammo LRM-20\nIS Ammo LRM-20\nIS Ammo LRM-20\nIS Ammo SRM-6\nIS Ammo LRM-20\nIS Ammo LRM-20\nIS Ammo LRM-20\nIS Ammo SRM-6\n</Fuselage Equipment>\n\n<capabilities>\n<p>The Ahab's primary striking power comes from its twin Delta Dart LRM-20 launchers, each supplied with three tons of ammunition, providing extended-range fire support capable of saturating a target area across multiple passes. At closer ranges, two Federated-6 SRM-6 launchers with two tons of shared ammunition deliver concentrated follow-up strikes. An Apple Churchill Guiding Light NARC missile beacon, added in the 2703 production revision, dramatically improves missile accuracy by painting targets for coordinated squadron fire. A single Thunderbolt 2C large laser serves primarily as a backup weapon when ammunition stores are depleted, while two rear-mounted Ceres Arms medium lasers provide modest deterrence against pursuers.</p><p>The PlasmaStar 270 fusion engine provides adequate thrust for the Ahab's ninety-ton mass but produces a noticeably low acceleration rate. Pilots have compared the fighter's handling to a \"floundering moose in molasses,\" noting the critical seconds required to reach operational speed. This sluggishness represents the design's most significant tactical weakness, making the Ahab vulnerable during approach runs in contested airspace. Fifteen and a half tons of Force Plus armor provide substantial protection across most arcs, though lighter coverage in the rear is a concern for pilots performing precision strikes in heavily defended territory. The Wakazashi Heavy Unlimited frame carries the entire weapons suite on a robust airframe designed to absorb punishment at the expense of agility.</p>\n</capabilities>\n\n<overview>\n<p>The Ahab is a ninety-ton heavy aerospace fighter originally developed by Harvard Company, Inc. during the height of the Star League era. Debuting as a prototype in 2697, the design was conceived as a dedicated missile platform capable of overwhelming heavily armored targets through sheer volume of fire. A full squadron of Ahabs could engage light and medium-class DropShips in a single pass, establishing the fighter as one of the most destructive aerospace platforms ever fielded. The definitive production model entered service in 2703, and though hampered by notoriously sluggish acceleration, the Ahab's devastating firepower and heavy armor made it a prized asset for SLDF task forces and Great House militaries throughout the Star League period.</p>\n</overview>\n\n<deployment>\n<p>The Royal variant of the Ahab, the AHB-443b was produced exclusively for SLDF Royal commands. It upgrades to double-efficiency heat sinks and replaces the standard large laser with an extended-range model, while the armor is upgraded to ferro-aluminum protection. This variant represents the pinnacle of Star League-era Ahab development, though its limited distribution to elite units means few examples survived the Exodus and subsequent Succession Wars.</p>\n</deployment>\n\n<history>\n<p>Harvard Company, Inc. originally produced the Ahab at facilities on both Terra and Epsilon Eridani beginning in 2697, with the initial prototype featuring additional medium lasers in the nose rather than the NARC beacon system incorporated into the later production model. The definitive AHB-443 entered production in 2703 and saw widespread distribution across SLDF forces and Great House militaries. Commanders with Ahab squadrons assigned to their task forces used the fighters to devastating effect against heavily fortified installations, and it was common for a full squadron to engage light and medium-class DropShips in a single coordinated pass.</p><p>Harvard Company went bankrupt in the early 3000s due to financial malfeasance, and production rights transferred to Bannock-Braigh Aerospace on Terra. BBA initially concentrated on manufacturing spare parts and minor upgrade packages rather than building new airframes in significant numbers. Critically, BBA sold its limited output exclusively to ComStar and deliberately neglected to provide parts or support to other military customers. As a result, Ahabs serving with the Great House militaries gradually fell into disuse and disrepair over the following decades. Many surviving airframes were downgraded to the earlier prototype configuration as advanced components like the NARC beacon became impossible to maintain.</p><p>Following the Word of Blake's seizure of Terra in 3058, Bannock-Braigh's longstanding ComStar contract became untenable, and the company's future shifted to its new masters. In 3061, BBA began manufacturing two new variants under Word of Blake direction. Though BBA was also producing parts and upgrade packages for the reconstituted SLDF and other House militaries during this period, the new Ahab variants were reserved exclusively for Blakist forces. The Free Worlds League fields the largest number of older Ahabs among the House militaries, with the League Admiralty assigning most of these heavy fighters to nadir and zenith jump point stations for system defense.</p><p>During the Jihad, Ahab squadrons featured prominently in some of the Word of Blake's most violent campaigns. Several squadrons proved instrumental in cracking the three main fortresses on Dieron during the Blakist siege of that world, helping turn the tide against the Combine's defenders. Newer variants appeared primarily among Protectorate Militia forces, and some mercenary commands employed by the Word of Blake were also observed fielding updated models alongside Protectorate units.</p>\n</history>\n\n<manufacturer>\nHarvard Company, Inc\n</manufacturer>\n\n<primaryFactory>\nTerra\n</primaryFactory>\n\n<systemManufacturers>\nCHASSIS:Wakazashi\nENGINE:PlasmaStar\nARMOR:Wakazashi\nCOMMUNICATIONS:MyComm\nTARGETING:Antron\n</systemManufacturers>\n\n<systemModels>\nCHASSIS:Heavy Unlimited\nENGINE:270\nARMOR:Unknown\nCOMMUNICATIONS:LVR\nTARGETING:7\n</systemModels>\n\n<source>\nTR:3075\n</source>\n\n<published>\nRS:3075u-AW\n</published>\n\n<tonnage>\n90.0\n</tonnage>\n\n",
  },
  kingKarnovKc6: findExistingFixture(
    fixedWingFixtures.rows,
    'King Karnov Transport KC-6.blk',
  ),
  dragonstar3060: {
    path: 'smallcraft/HBHK/Dragonstar Assault Transport (3060).blk',
    sha256: '56a4a02297d3275e7a820634d64f320d1eade089a88d3f35f5bfe95ee1118a90',
    content:
      "# MegaMek Data (C) 2025-2026 by The MegaMek Team is licensed under CC BY-NC-SA 4.0.\n# To view a copy of this license, visit https://creativecommons.org/licenses/by-nc-sa/4.0/\n#\n# NOTICE: The MegaMek organization is a non-profit group of volunteers\n# creating free software for the BattleTech community.\n#\n# MechWarrior, BattleMech, `Mech and AeroTech are registered trademarks\n# of The Topps Company, Inc. All Rights Reserved.\n#\n# Catalyst Game Labs and the Catalyst Game Labs logo are trademarks of\n# InMediaRes Productions, LLC.\n#\n# MechWarrior Copyright Microsoft Corporation. MegaMek Data was created under\n# Microsoft's \"Game Content Usage Rules\"\n# <https://www.xbox.com/en-US/developers/rules> and it is not endorsed by or\n# affiliated with Microsoft.\n\n#Saved from version 0.51.01 on 2026-07-12\n<UUID>\n019f583e-e134-7d49-91c9-665c9a7f507c\n</UUID>\n\n<UnitType>\nSmallCraft\n</UnitType>\n\n<Name>\nDragonstar Assault Transport\n</Name>\n\n<Model>\n(3060)\n</Model>\n\n<mul id:>\n7766\n</mul id:>\n\n<year>\n3060\n</year>\n\n<type>\nIS Level 2\n</type>\n\n<role>\nNone\n</role>\n\n<motion_type>\nSpheroid\n</motion_type>\n\n<transporters>\nbattlearmorbay:3.0:2:1::-1:0\n2ndclassquarters:0.0:0:-1::-1:0\ncrewquarters:0.0:0:-1::-1:0\n1stclassquarters:0.0:0:-1::-1:0\nsteeragequarters:20.0:0:-1::-1:0\ncargobay:4.5:0:6::-1:0\n</transporters>\n\n<SafeThrust>\n5\n</SafeThrust>\n\n<heatsinks>\n20\n</heatsinks>\n\n<sink_type>\n0\n</sink_type>\n\n<fuel>\n480\n</fuel>\n\n<engine_type>\n1\n</engine_type>\n\n<armor_type>\n41\n</armor_type>\n\n<armor_tech_rating>\n0\n</armor_tech_rating>\n\n<armor_tech_level>\n1\n</armor_tech_level>\n\n<armor>\n86\n73\n73\n56\n</armor>\n\n<Nose Equipment>\nISLargePulseLaser\nISERMediumLaser\n</Nose Equipment>\n\n<Left Side Equipment>\nISMediumPulseLaser\n</Left Side Equipment>\n\n<Right Side Equipment>\nISMediumPulseLaser\n</Right Side Equipment>\n\n<Aft Equipment>\nISERMediumLaser\nISERMediumLaser\n</Aft Equipment>\n\n<Hull Equipment>\n</Hull Equipment>\n\n<structural_integrity>\n6\n</structural_integrity>\n\n<capabilities>\n<p>The Dragonstar PT is a 150-ton civilian spheroid built to basic construction standards, with a fusion engine providing safe thrust of 2.5g and a maximum of 4g. This performance is adequate for intersystem runs but leaves little margin against faster military vessels. The hull carries standard armor, offering modest protection sufficient to deter casual piracy or discourage a boarding attempt, though the vessel is clearly not designed for sustained combat. Crew quarters consist of Steerage Compartments throughout, reflecting the design's budget construction philosophy.</p><p>The PT's armament is light but practical for its role. Two Large Lasers cover the nose and aft arcs, while four Medium Lasers are distributed to cover all remaining firing directions. This arrangement can discourage opportunistic attack without transforming the vessel into a true combat platform. The Jump Infantry Bay accommodates forty troopers or an equivalent load of civilian passengers. A small secondary cargo bay handles additional supplies. The overall balance favors capacity and cost over combat effectiveness, and the Dragonstar offers little resistance to a determined military opponent.</p>\n</capabilities>\n\n<overview>\n<p>The Dragonstar Passenger Transport is the backbone of the Draconis Combine's intersystem transit network, introduced in 2610 by Yakima Enterprises, a division of the Stellar Trek conglomerate. Designed as a low-cost, easy-to-produce spheroid shuttle, the Dragonstar has ferried government officials, DCMS troops, and civilian passengers between planetary surfaces and vessels waiting in orbit or at jump points for centuries. Despite a reputation for mechanical fragility and poor cost-effectiveness for repairs, the design has embedded itself so thoroughly in Combine logistics that most operators display near-fanatical loyalty to the product line. Its enduring commercial success rests not on technical excellence but on availability, affordability, and the cultural weight of its ancestry.</p>\n</overview>\n\n<deployment>\n<p>The Dragonstar Assault Transport is assigned to DCA naval formations and ground-attack support elements tasked with delivering battle armor to contested objectives. Its battle armor compartment accommodates twelve squads, making it a practical assault insertion platform for short-range operations within a system. The updated extended-range weapon systems provide improved engagement capability against light escorts and aerospace fighters, giving the AT better survivability than the passenger variant in contested space. The trade-off is a significantly reduced cargo capacity, limiting the AT to assault operations rather than general resupply. It is typically deployed from larger DropShips or from orbital stations during contested system operations rather than operating independently.</p>\n</deployment>\n\n<history>\n<p>The Dragonstar's origins lie in the Dragon's Stars vessels of the early Draconis Combine expansion era. Those older craft served as transports for Combine diplomats and dignitaries, shuttling officials to worlds being drawn into the growing realm. Over time they became symbols of the Dragon's diplomatic reach. When Yakima Enterprises developed the modern Dragonstar design in 2610, the company deliberately preserved the aesthetic lineage of its predecessor. Updated avionics and modernized systems gave the new vessel genuine utility, while the visual connection to the original helped position it as the natural continuation of Combine interstellar culture.</p><p>The vessel's commercial model is unusual. Dragonstars are cheap to build and notoriously prone to breakdown, with most transportation firms retiring examples after roughly 1,000 AU of service rather than paying escalating repair costs. Yakima is fully aware of this pattern and has built its business around it, combining heavy government subsidies with an active secondary market in salvaged parts stripped from retired hulls. Those recovered components frequently reappear in newly manufactured vessels, raising questions about quality but doing little to diminish the near-fanatical operator loyalty the design commands.</p><p>The vessel's military evolution came in 3059, when the Draconis Combine Admiralty approached Yakima to develop an assault transport variant. The proliferation of battle armor following the Clan Invasion and a renewed emphasis on naval operations revealed a gap in the Combine's assault transport inventory. With minimal changes to the existing platform, including updated weapon systems but retained armor protection and hull layout, Yakima delivered the Dragonstar Assault Transport to DCA installations barely a year later. The AT's rapid development cycle reflected both Yakima's familiarity with the base design and the Combine's characteristic tendency to militarize commercial platforms rather than develop purpose-built military craft from scratch.</p>\n</history>\n\n<manufacturer>\nYakima Enterprises\n</manufacturer>\n\n<primaryFactory>\nChatham\n</primaryFactory>\n\n<systemManufacturers>\nCHASSIS:Unknown\nENGINE:Unknown\nARMOR:Unknown\nCOMMUNICATIONS:Unknown\nTARGETING:Unknown\n</systemManufacturers>\n\n<systemModels>\nCHASSIS:Unknown\nENGINE:Unknown\nARMOR:Unknown\nCOMMUNICATIONS:Unknown\nTARGETING:Unknown\n</systemModels>\n\n<source>\nHB:HK\n</source>\n\n<published>\nHB:HK\n</published>\n\n<tonnage>\n150.0\n</tonnage>\n\n<designtype>\n1\n</designtype>\n\n<crew>\n22\n</crew>\n\n<officers>\n1\n</officers>\n\n<gunners>\n1\n</gunners>\n\n<passengers>\n0\n</passengers>\n\n<marines>\n0\n</marines>\n\n<battlearmor>\n0\n</battlearmor>\n\n<otherpassenger>\n0\n</otherpassenger>\n\n<life_boat>\n0\n</life_boat>\n\n<escape_pod>\n0\n</escape_pod>\n\n",
  },
  intrepid2331: findExistingFixture(
    aerospaceCapitalFixtures.rows,
    'Intrepid Assault Craft (2331).blk',
  ),
  dropshipCaspar: findExistingFixture(
    aerospaceCapitalFixtures.rows,
    'M3 Drone CASPAR.blk',
  ),
};

export function sha256Hex(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

export interface NumericMassExpectation {
  readonly design: number;
  readonly exact: number;
  readonly rounded: number;
  readonly remaining: number;
  readonly engineRating: number;
  readonly safeThrust: number;
  readonly maxThrust: number;
  readonly structuralIntegrity: number;
  readonly terms: Readonly<Record<string, number>>;
}

/**
 * Independent pinned-Java expectations (MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587):
 * - Ahab AHB-443: BLKAeroSpaceFighterFile.java:133 ((5-2)*90=270);
 *   TestAero.java:510-563,1099-1119; Aero.java:1067-1072,1091-1095;
 *   ArmorType.java:378 (248/16=15.5t); TestEntity.java:993-1003.
 */
export const EXPECTED_AHAB_443: NumericMassExpectation = {
  design: 90,
  exact: 90,
  rounded: 90,
  remaining: 0,
  engineRating: 270,
  safeThrust: 5,
  maxThrust: 8,
  structuralIntegrity: 9,
  terms: {
    getWeightEngine: 14.5,
    getWeightControls: 3,
    getWeightFuel: 5,
    getWeightHeatSinks: 4,
    getWeightArmor: 15.5,
    getWeightMisc: 0,
    getWeightMiscEquip: 0,
    getWeightWeapon: 36,
    getWeightAmmo: 12,
    getWeightPowerAmp: 0,
    getWeightCarryingSpace: 0,
  },
};

/**
 * Independent pinned-Java expectations for Ahab AHB-443b (Royal, IS Ferro-Aluminum):
 * - ArmorType.java:565-566 (16*1.12=17.92 pts/t; 277/17.92=15.4576 -> 15.5t).
 */
export const EXPECTED_AHAB_443B: NumericMassExpectation = {
  ...EXPECTED_AHAB_443,
  terms: {
    ...EXPECTED_AHAB_443.terms,
    getWeightArmor: 15.5,
  },
};

/**
 * Independent pinned-Java expectations for King Karnov Transport KC-6 (200t Large FWS):
 * - Engine.java:453-474,601-604 (min(500,200*3)=500; 0.015*(4+9)*1.5*200=58.5t)
 * - TestSupportVehicle.java:90-91,539-545,768-796 (200*0.15*1.0*1.2*2.0=72t)
 * - FixedWingSupport.java:135-138,160-185 (SI=3; 190*ceil(28*0.75)/1000=3.99 -> 4.0t)
 * - ArmorType.java BAR 7 Tech D (133*0.045=5.985 -> 6.0t); cargobay=59.5t.
 */
export const EXPECTED_KING_KARNOV_KC6: NumericMassExpectation = {
  design: 200,
  exact: 200,
  rounded: 200,
  remaining: 0,
  engineRating: 500,
  safeThrust: 3,
  maxThrust: 5,
  structuralIntegrity: 3,
  terms: {
    getWeightEngine: 58.5,
    getWeightStructure: 72,
    getWeightControls: 0,
    getWeightHeatSinks: 0,
    getWeightArmor: 6,
    getWeightMisc: 0,
    getWeightMiscEquip: 0,
    getWeightWeapon: 0,
    getWeightAmmo: 0,
    getWeightPowerAmp: 0,
    getWeightCarryingSpace: 59.5,
    getArmoredComponentWeight: 0,
    getFuelTonnage: 4,
  },
};

/**
 * Independent pinned-Java expectations for Dragonstar Assault Transport (3060)
 * (150t Spheroid SmallCraft; matches pinned runtime reference at MegaMek 48fcb2f64):
 * - BLKSmallCraftFile.java:128,147-152,195; SmallCraft.java:128-130,783-796,925-927
 * - TestSmallCraft.java:211-234,361-432,837-855:
 *   structure=ceilHalf(6*150/500)=2.0, engine=ceilHalf(150*5*0.065)=49.0,
 *   controls=ceilHalf(150*0.0075)=1.5, fuel=ceilHalf(6*1.02)=6.5,
 *   freeHS=floor(sqrt(49*1.6))=8 -> HS=20-8=12.0, armor=(288-24)/16=16.5,
 *   weapons=14.0, carryingSpace=24+4.5=28.5, quarters=20.0.
 */
export const EXPECTED_DRAGONSTAR_3060: NumericMassExpectation = {
  design: 150,
  exact: 150,
  rounded: 150,
  remaining: 0,
  engineRating: 0,
  safeThrust: 5,
  maxThrust: 8,
  structuralIntegrity: 6,
  terms: {
    getWeightStructure: 2,
    getWeightEngine: 49,
    getWeightControls: 1.5,
    getWeightFuel: 6.5,
    getWeightHeatSinks: 12,
    getWeightArmor: 16.5,
    getWeightMisc: 0,
    getWeightMiscEquip: 0,
    getWeightWeapon: 14,
    getWeightAmmo: 0,
    getWeightCarryingSpace: 28.5,
    getWeightQuarters: 20,
  },
};

export function makeMediumLaser(): IEquipmentItem {
  return {
    id: 'medium-laser',
    name: 'Medium Laser',
    category: EquipmentCategory.ENERGY_WEAPON,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.STANDARD,
    weight: 1,
    criticalSlots: 1,
    costCBills: 40000,
    battleValue: 46,
    heat: 3,
    introductionYear: 2470,
  };
}

export function makeUnknownEquipment(): IEquipmentItem {
  return {
    id: 'unmapped-experimental-beam-999',
    name: 'Unmapped Experimental Beam',
    category: EquipmentCategory.ENERGY_WEAPON,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.EXPERIMENTAL,
    weight: 5,
    criticalSlots: 2,
    costCBills: 100000,
    battleValue: 100,
    heat: 8,
    introductionYear: 3150,
  };
}

/** Disk-backed fetch adapter for UnitLoaderService.loadCanonicalUnit('...', 'aerospace'). */
export function installAerospaceCatalogFetch(): () => void {
  resetCanonicalUnitService();
  const originalFetch = global.fetch;
  const root = path.join(process.cwd(), 'public');
  global.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const rawUrl = typeof input === 'string' ? input : input.toString();
    const pathname = rawUrl.replace(/^https?:\/\/[^/]+/, '');
    const decoded = pathname
      .split('/')
      .map((segment) => decodeURIComponent(segment))
      .join(path.sep);
    const fullPath = path.join(root, decoded);
    if (!fs.existsSync(fullPath)) {
      return { ok: false, status: 404, json: async () => null } as Response;
    }
    const payload = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
    return { ok: true, status: 200, json: async () => payload } as Response;
  }) as typeof global.fetch;
  return () => {
    global.fetch = originalFetch;
    resetCanonicalUnitService();
  };
}

export function readSourceMassFromBlk(blkText: string) {
  const parsed = new BlkParserService().parse(blkText);
  if (!parsed.success) {
    throw new Error(`BLK parse failed: ${parsed.error.errors.join('; ')}`);
  }
  const mass = computeAerospaceConstructionMass(parsed.data.document);
  if (!mass) {
    throw new Error(
      `Unsupported BLK unitType for construction mass: ${parsed.data.document.unitType}`,
    );
  }
  return { document: parsed.data.document, mass };
}

export async function loadCanonicalAerospaceState(
  id: string,
): Promise<AerospaceState> {
  const result = await new UnitLoaderService().loadCanonicalUnit(
    id,
    'aerospace',
  );
  if (!result.success || result.familyState?.store !== 'aerospace') {
    throw new Error(
      `Public canonical loader failed for ${id}: ${JSON.stringify(result)}`,
    );
  }
  return result.familyState.state;
}

export async function persistAndLoadCustomAerospace(
  definition: IUnitContract,
  repository: UnitRepository,
  getByIdMock: jest.Mock,
  variantOverride?: string,
): Promise<{ readonly savedId: string; readonly state: AerospaceState }> {
  const variant =
    variantOverride ?? definition.model ?? definition.variant ?? 'custom';
  if (!definition.chassis) throw new Error('Aerospace fixture has no chassis');
  const created = repository.create({
    chassis: definition.chassis,
    variant,
    data: { ...definition, model: variant, variant },
  });
  if (!created.success) {
    throw new Error(`UnitRepository.create failed: ${created.error.message}`);
  }
  const stored = repository.getById(created.data.id);
  if (!stored) {
    throw new Error(`UnitRepository.getById missing ${created.data.id}`);
  }
  getByIdMock.mockResolvedValueOnce(JSON.parse(stored.data));
  const loaded = await new UnitLoaderService().loadCustomUnit(
    created.data.id,
    'aerospace',
  );
  if (!loaded.success || loaded.familyState?.store !== 'aerospace') {
    throw new Error(
      `UnitLoaderService.loadCustomUnit failed: ${JSON.stringify(loaded)}`,
    );
  }
  return { savedId: created.data.id, state: loaded.familyState.state };
}

export async function importBlkAndLoadThroughPublicLoader(
  blkText: string,
  repository: UnitRepository,
  getByIdMock: jest.Mock,
  variantTag: string,
) {
  const imported = await importBLKDefinition(blkText);
  if (!imported.success) {
    throw new Error(
      `importBLKDefinition failed: ${imported.error.message} (${imported.error.validationErrors?.join('; ') ?? 'no detail'})`,
    );
  }
  if (!isDefinitionForFamily('aerospace', imported.data.definition)) {
    throw new Error(
      `Expected aerospace definition, got ${imported.data.definition.unitType}`,
    );
  }
  const { savedId, state } = await persistAndLoadCustomAerospace(
    imported.data.definition,
    repository,
    getByIdMock,
    variantTag,
  );
  return { definition: imported.data.definition, savedId, state };
}

export async function serializePersistAndReopenAerospace(
  state: AerospaceState,
  repository: UnitRepository,
  getByIdMock: jest.Mock,
  id: string,
  variantTag: string,
) {
  const saved = serializeCustomAerospaceState(state, {
    id,
    chassis: state.chassis,
    variant: variantTag,
    era: Era.DARK_AGE,
  });
  const { savedId, state: reopened } = await persistAndLoadCustomAerospace(
    saved,
    repository,
    getByIdMock,
    variantTag,
  );
  return { saved, savedId, reopened };
}

export async function exportBlkAndReRead(state: AerospaceState) {
  const exported = exportAerospace(state);
  if (!exported.success || !exported.content) {
    throw new Error(`exportAerospace failed: ${exported.errors.join('; ')}`);
  }
  const parsed = new BlkParserService().parse(exported.content);
  if (!parsed.success) {
    throw new Error(
      `Re-parsing exported BLK failed: ${parsed.error.errors.join('; ')}`,
    );
  }
  const mass = computeAerospaceConstructionMass(parsed.data.document);
  const reimported = await importBLKDefinition(exported.content);
  return {
    blkText: exported.content,
    document: parsed.data.document,
    mass,
    reimported,
  };
}

export function expectEditorMassMatchesExpectation(
  state: AerospaceState,
  mass: AerospaceEditorMassAvailable,
  expected: NumericMassExpectation,
): void {
  expect(state.tonnage).toBe(expected.design);
  expect(state.engineRating).toBe(expected.engineRating);
  expect(state.safeThrust).toBe(expected.safeThrust);
  expect(state.maxThrust).toBe(expected.maxThrust);
  expect(state.structuralIntegrity).toBe(expected.structuralIntegrity);
  expect(mass.terms).toEqual(expected.terms);
  expect(mass.exact).toBe(expected.exact);
  expect(mass.used).toBe(expected.rounded);
  // Local meaningful mass handoff precision (0.01 t) applied at totals only.
  expect(tonnageDifference(mass.used, expected.rounded)).toBe(0);
  expect(mass.remaining).toBe(expected.remaining);
  expect(mass.remaining).toBe(tonnageDifference(state.tonnage, mass.used));
}

export function expectSingleFieldDelta(
  before: AerospaceEditorMassAvailable,
  after: AerospaceEditorMassAvailable,
  designTonnage: number,
  expectedTermDeltas: Readonly<Record<string, number>>,
  expectedTotalDelta: number,
): void {
  const allKeys = new Set([
    ...Object.keys(before.terms),
    ...Object.keys(after.terms),
  ]);
  let expectedExactDelta = 0;
  for (const key of allKeys) {
    const expectedDelta = expectedTermDeltas[key] ?? 0;
    const actualDelta = (after.terms[key] ?? 0) - (before.terms[key] ?? 0);
    expect({ term: key, delta: actualDelta }).toEqual({
      term: key,
      delta: expectedDelta,
    });
    expectedExactDelta += expectedDelta;
  }
  expect(after.exact - before.exact).toBeCloseTo(expectedExactDelta, 10);
  // Meaningful total-level comparison at 0.01 t boundary only.
  expect(tonnageDifference(after.used, before.used)).toBe(expectedTotalDelta);
  expect(after.remaining).toBe(tonnageDifference(designTonnage, after.used));
  expect(tonnageDifference(before.remaining, after.remaining)).toBe(
    expectedTotalDelta,
  );
}
