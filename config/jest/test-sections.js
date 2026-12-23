/* eslint-disable @typescript-eslint/no-require-imports -- Jest loads this file as CommonJS */
/**
 * Named sections of each package's tests, so one area can run without the rest:
 *
 *   npm run test:engine -- melee damage     two sections
 *   npm run test:engine                     the whole package
 *   npm run test:sections                   every section, with files and time
 *
 * A file belongs to the first section of its package that has a pattern
 * matching the start of its path below `root`; a file no pattern matches is in
 * `other`. So each file is in one section, also in a new folder. The patterns
 * place source files too, which is how `npm run test:sections -- --changed` names the sections you touched.
 */
const { testPackageOf } = require('./test-packages');

const RULES = 'utils/gameplay/';
const RULE_TESTS = `${RULES}(?:__tests__/)?`;

const SECTIONS = {
  engine: {
    root: 'packages/engine/src/',
    sections: {
      movement: [
        `${RULES}(?:movement|pilotingSkillRolls|terrain)/`,
        `${RULE_TESTS}(?:gameSession)?(?:[Mm]ovement|PSR|GoProne|fall|unitFall|piloting|terrain|hex|proceduralMap|waterDepth|Phase2.*(?:Piloting|Movement)|wirePiloting)`,
      ],
      melee: [
        `${RULES}physicalAttacks/`,
        `${RULE_TESTS}(?:gameSession|Phase2|implement|sequenced|battlemech)?(?:[Pp]hysical|melee|handWeapon|groundToGround)`,
      ],
      damage: [
        `${RULES}(?:damage|criticalHit\\w*|heat|hitLocation|ammo\\w*)/`,
        `${RULE_TESTS}(?:gameSession|Phase2|resolve|wire|integrate)?(?:[Dd]amage|[Hh]eat|critical|component|crippled|hitLocation|caseExplosion|specialArmor|materialLoss|motiveDamage|shutdown|unitDestroyed|unitOperability|Ammo|ammo)`,
      ],
      shooting: [
        `${RULES}(?:toHit|lineOfSight|indirectFire|weapon\\w*|spaModifiers|quirkModifiers|electronicWarfare|visibility|clusterWeapons)/`,
        `${RULE_TESTS}(?:Phase2|gameSession|wire|resolve|declare)?(?:[Aa]ttack|toHit|weapon|cluster|Cluster|Modifiers|lineOfSight|indirect|firingArc|Firing|cover|damageableCover|c3|ams|electronic|environmental|spaModifiers|quirk|stealth|streak|missile|machineGun|requestSpot|visibility|range|turnWeapon|RealWeapon|specialWeapon|TorsoTwist)`,
      ],
      'other-units': [
        `${RULES}(?:aerospace|protomech|battlearmor|infantry|vehicle\\w*)/`,
        `${RULE_TESTS}(?:gameSession)?(?:[Vv]ehicle|ProtoMech|tripod|nativeNeural)`,
      ],
      'battle-state': [RULES],
      'battle-scenarios': ['engine/'],
      simulator: ['simulation/'],
      'mech-construction': [
        'utils/construction/(?!vehicle/|aerospace/|protomech/|infantry/|battlearmor/)',
        'services/construction/',
        'utils/(?:armor|mech|physical|equipment)/',
      ],
      'vehicle-construction': ['utils/construction/(?:vehicle|aerospace)/'],
      'small-unit-construction': ['utils/construction/'],
      'unit-files': [
        'services/(?:conversion|units/handlers)/',
        'lib/parsers/',
        'utils/serialization/',
      ],
      'unit-loading': ['services/units/', 'unit-editor/'],
      equipment: ['services/equipment/'],
      validation: ['(?:services|utils)/validation/'],
      replay: ['lib/(?:events|battle-session|replay-library)/'],
      contracts: ['types/'],
    },
  },
  play: {
    root: 'packages/play/src/',
    sections: {
      'campaign-days': ['lib/campaign/(?:processors|fastForward)/'],
      campaign: ['lib/(?:campaign|starmap|finances)/'],
      together: ['lib/(?:p2p|multiplayer|interventions)/'],
      services: ['services/'],
    },
  },
  server: {
    root: '(?:packages/server/src|src)/',
    sections: {
      'match-host': [
        'lib/multiplayer/server/(?:__tests__/)?(?:ServerMatch|MatchHost|InteractiveSession|CryptoDice|RollCapture|IntentRate|AcceptedIntent|PendingPeer|host|serializedIntent|decideCommand|composedBattle|unitSystemOrders|sharedBattle|sealed|revealed|scratch)',
      ],
      'match-storage': [
        'lib/multiplayer/server/(?:history|delivery|projection)/',
        'lib/multiplayer/server/(?:__tests__/)?(?:DurableMatch|InMemoryMatch|Match(?:Recovery|Session|Store)|ReplayRecovery|journal|match(?!making)|import|commit|command|getDefault|getCampaignEvent|outbox|replay|resume|viewer|fog|custom|durable|delivery)',
      ],
      'campaign-together': [
        'lib/multiplayer/server/(?:__tests__/)?(?:[Cc]ampaign|bindCampaign|coop|Coop)',
        'lib/campaign/(?:authority|sync|coop|grants|delivery|replica)/',
      ],
      lobby: ['lib/multiplayer/'],
      campaign: ['lib/(?:campaign|interventions)/'],
      'saved-files': ['services/(?:persistence|campaignPersistence)/'],
      records: ['lib/(?:events|replay-library|simulation-files)/'],
      library: ['services/'],
      api: [
        '__tests__/api/',
        'pages/api/',
        'api-routes/',
        'lib/(?:api|server)/',
      ],
    },
  },
  web: {
    root: '',
    sections: {
      miniatures: [
        'scripts/miniatures/',
        'src/components/gameplay/(?:miniature\\w*|battleMiniatures|tabletop)/',
        'src/__tests__/pages/gameplay/miniature',
      ],
      'battle-map': [
        'src/components/gameplay/(?:HexMapDisplay|UnitToken|overlays|effects|sprites|minimap|animation|terrain|BattleView3D|battleMovement|MovementIntentComposer|AttackIntentComposer)/',
      ],
      'battle-pages': [
        'src/components/gameplay/(?:solo\\w*|serverBattle|battleDemo|lobby|post-battle|quickResolve)/',
        'src/components/quickgame/',
        'src/(?:pages|pages-modules|__tests__/pages)/gameplay/(?!campaigns/)',
      ],
      'battle-screens': [
        'src/components/(?:gameplay|spa)/',
        'src/hooks/gameplay/',
      ],
      customizer: [
        'src/components/(?:customizer|armor|units|vault|compendium)/',
        'src/(?:pages|pages-modules)/(?:units|customizer|compare|compendium)',
        'src/__tests__/pages/(?:unit|compendium|family)',
        'src/services/(?:units|equipment)/',
        'src/(?:hooks|utils)/validation/',
        'src/hooks/(?:__tests__/)?use(?:Customizer|Equipment|Unit|TechBase|Validation|Vault)',
      ],
      campaign: [
        'src/components/(?:campaign|pilots|force|award|encounter)/',
        'src/(?:pages|pages-modules|__tests__/pages)/gameplay/campaigns/',
        'src/(?:stores|lib|hooks)/campaign/',
        'src/__tests__/integration/',
      ],
      together: [
        'src/components/(?:multiplayer|replay-library)/',
        'src/(?:pages|pages-modules|__tests__/pages)/(?:multiplayer|replay-library)',
        'src/lib/(?:p2p|multiplayer)/',
        'src/hooks/(?:replay/|(?:__tests__/)?use(?:P2P|Multiplayer|Spectator))',
      ],
      stores: ['src/stores/'],
      printing: ['src/services/printing/'],
      'unit-tools': [
        'scripts/(?:unit-parity|validate-units|unit-conversion|unit-sources|java-reference|mm-data)/',
      ],
      tooling: ['scripts/', 'config/', 'src/__tests__/architecture/'],
    },
  },
};

const OTHER = 'other';

/** The section names of a package, in the order they are matched. */
function sectionNames(testPackage) {
  return [...Object.keys(SECTIONS[testPackage].sections), OTHER];
}

/** For each section, a regular expression source for a path from the repo root. */
function sectionSources(testPackage) {
  const { root, sections } = SECTIONS[testPackage];
  const earlier = [];
  const sources = {};
  for (const [name, patterns] of [...Object.entries(sections), [OTHER, ['']]]) {
    const own = patterns.join('|');
    const notEarlier = earlier.length ? `(?!${earlier.join('|')})` : '';
    sources[name] = `${root}${notEarlier}(?:${own})`;
    earlier.push(own);
  }
  return sources;
}

/** `package` and `section` of a repo-relative file, source or test. */
function sectionOf(file) {
  const testPackage = testPackageOf(file);
  const found = Object.entries(sectionSources(testPackage)).find(([, source]) =>
    new RegExp(`^${source}`).test(file),
  );
  return { testPackage, section: found ? found[0] : OTHER };
}

/** testPathIgnorePatterns that leave only these sections; none when unset. */
function otherSectionsPatterns(testPackage, names) {
  if (!names) return [];
  const sources = sectionSources(testPackage);
  const chosen = names.split(',').map((name) => {
    if (!Object.hasOwn(sources, name))
      throw new Error(
        `"${name}" is not a section of ${testPackage}; expected ${sectionNames(testPackage).join(', ')}`,
      );
    return sources[name];
  });
  return [`<rootDir>/(?!${chosen.join('|')})`];
}

module.exports = { otherSectionsPatterns, sectionNames, sectionOf };
