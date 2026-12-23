import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';

const writerUrl = pathToFileURL(
  path.resolve('scripts/qc/camp01-authority-receipt.mjs'),
).href;
const validatorPath = path.resolve(
  'scripts/qc/validate-camp01-authority-receipt.mjs',
);
const schemasUrl = pathToFileURL(
  path.resolve('scripts/qc/camp01-authority-receipt.schemas.mjs'),
).href;
const factsUrl = pathToFileURL(
  path.resolve('scripts/qc/camp01-durable-facts.mjs'),
).href;
const captureUrl = pathToFileURL(
  path.resolve('scripts/qc/camp01-capture-transaction.mjs'),
).href;
// prettier-ignore
const contractUrl=pathToFileURL(path.resolve('scripts/qc/camp01-authority-receipt.contract.mjs')).href;
const harness = `
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import path from 'node:path';
import * as capture from ${JSON.stringify(captureUrl)};
import * as facts from ${JSON.stringify(factsUrl)};
import * as schemas from ${JSON.stringify(schemasUrl)};
import * as writer from ${JSON.stringify(writerUrl)};
import { WAVE_CONTRACTS } from ${JSON.stringify(contractUrl)};
const request = JSON.parse(fs.readFileSync(0, 'utf8'));
let commandCount = 0;
const deepFrozen = (value) => !value || typeof value !== 'object' || Object.isFrozen(value) && Object.values(value).every(deepFrozen);
try {
  let value;
  if (request.action === 'capture-policy') value = capture.capturePolicyFor(request.value);
  else if (request.action === 'compose-repairs') value = facts.repairInputs(...request.args);
  else if (request.action === 'write-repairs') { const originalRm=fs.rmSync, staging=path.join(request.value.runRoot,'.stage-camp01-'+request.entropy); fs.rmSync=()=>undefined; syncBuiltinESMExports(); try { await writer.writeReceipt(request.value,{randomBytes:()=>Buffer.from(request.entropy,'hex'),runCommand:async()=>({exitCode:0})}); } catch(error) { const file=path.join(staging,'proof02-repairs.json'); if(!fs.existsSync(file))throw error; value=JSON.parse(fs.readFileSync(file,'utf8')); } finally { fs.rmSync=originalRm; syncBuiltinESMExports(); originalRm(request.value.runRoot,{recursive:true,force:true}); } }
  else if (request.action === 'write') value = await writer.writeReceipt(request.value, {
    randomBytes: () => Buffer.from(request.entropy, 'hex'),
    runCommand: async (_argv, context) => {
      commandCount += 1;
      if (request.reproduction) { const reporter=WAVE_CONTRACTS['proof-02-reproduction'].reporterContracts[0], reproduction={schema:reporter.reportSchema,parentRunId:context.runId,executionId:context.executionId,invocationId:context.invocationId,sha:request.value.sha,historicalAnchorIds:[...reporter.requiredTestIds].sort(),observations:request.reproduction}; fs.writeFileSync(context.artifactPath(reporter.normalizedPath),schemas.canonicalBytes(reproduction)); }
      else { const waveResult = { schema: 'camp01-wave-result/v1', wave: request.value.wave,
        runId: context.runId, status: 'passed', assertions: Object.fromEntries(
          request.assertions.sort().map((id) => [id, request.assertionValues?.[id] ?? true])) };
        fs.writeFileSync(context.artifactPath('wave-result.json'), schemas.canonicalBytes(waveResult)); }
      if (request.gReport && context.invocationId === 'camp-01g-mech-bay-browser') {
        const reporter=WAVE_CONTRACTS['camp-01g'].reporterContracts[0];
        fs.writeFileSync(context.artifactPath(reporter.normalizedPath), schemas.canonicalBytes({schema:reporter.reportSchema,parentRunId:context.runId,executionId:context.executionId,invocationId:context.invocationId,producerId:reporter.producerId,reporterId:reporter.reporterId,sourceIds:reporter.sourceIds,complete:true,observations:[{id:reporter.requiredTestIds[0],status:'passed',failureFingerprint:null}],...request.gReport}));
      }
      if (request.capture && context.invocationId === 'camp-01e-picker-browser') {
        const policy=capture.capturePolicyFor('camp-01e'), snapshot={fixtureIds:[...policy.fixtureIds],fixtureAliases:[...policy.fixtureAliases],nonFixtureSentinels:[],domState:{html:'fixture'},appState:{route:'/fixture'},counters:{domMutations:0,storageWrites:0,databaseWrites:0,networkWrites:0},barrierTripped:false};
        for (const artifactPath of ['mobile-390x844.png','desktop.png']) { const transaction=capture.openCaptureTransaction({wave:'camp-01e',invocationId:context.invocationId,commandSequenceIndex:1,artifactPath,artifactDirectory:path.dirname(context.artifactPath(artifactPath))},{instrumentation:{seedFixtures:async()=>undefined,arm:async()=>undefined,snapshot:async()=>snapshot}}); await transaction.prepare(); await transaction.capture(async(file)=>fs.writeFileSync(file,Buffer.from(artifactPath))); await transaction.publish(); }
        const attestations=path.join(path.dirname(context.artifactPath('desktop.png')),'.capture-attestations.json');
        if(request.captureMutation==='missing-source') fs.rmSync(attestations);
        if(request.captureMutation==='tampered-source'){const value=JSON.parse(fs.readFileSync(attestations,'utf8'));value[0].pngDigest='sha256:'+'f'.repeat(64);fs.writeFileSync(attestations,schemas.canonicalBytes(value));}
      }
      return { exitCode: 0, ...(request.callerObservedTestIds ? { observedTestIds: request.callerObservedTestIds } : {}) };
    },
  });
  else if (request.action === 'validate-directory') value = writer.validateReceiptDirectory(request.value.directory, request.value.context);
  else if (request.action === 'g-issued') value = writer.issuedCommandIdentity(WAVE_CONTRACTS['camp-01g'], 2, request.value);
  else if (request.action === 'identities') value = writer.issueHIdentities(request.value, () => Buffer.from(request.entropy, 'hex'));
  else if (request.action === 'h-command-identities') { const row=WAVE_CONTRACTS['camp-01h'], runId=request.value, identities=writer.issueHIdentities(runId); value=row.reporterContracts.map((reporter,index)=>({witnessLabel:reporter.witnessLabel,...writer.issuedCommandIdentity(row,index,runId),expectedExecutionId:identities[reporter.witnessLabel].executionId})); }
  else if (request.action === 'h-wave') { const row=WAVE_CONTRACTS['camp-01h'], assertions=Object.fromEntries([...row.assertions].sort().map((id)=>[id,id.endsWith('===true')?true:Number(/(?:===|>=)(-?\\d+)$/.exec(id)[1])])); assertions[request.value.id]=request.value.result; value=schemas.validateArtifact({schema:'camp01-wave-result/v1',wave:row.wave,runId:'camp01-'+'1'.repeat(32),status:request.value.status,assertions},{row}); }
  else if (request.action === 'h-bindings') { const row=WAVE_CONTRACTS['camp-01h'], runId='camp01-'+'8'.repeat(32), ids=writer.issueHIdentities(runId), observationIds=(reporter)=>schemas.H_TEST_IDS[reporter.invocationId]??[], reports=row.reporterContracts.map((reporter)=>{const identity=ids[reporter.witnessLabel]; return {schema:reporter.reportSchema,parentRunId:runId,witnessId:identity.witnessId,executionId:identity.executionId,witnessLabel:reporter.witnessLabel,invocationId:reporter.invocationId,producerId:reporter.producerId,reporterId:reporter.reporterId,sourceIds:reporter.sourceIds,complete:true,observations:observationIds(reporter).map((id)=>({id,status:'passed',failureFingerprint:null}))};}), witnesses=Object.entries(ids).map(([label,identity])=>({label,status:'observation',executionId:identity.executionId,reportDigests:Object.fromEntries(row.reporterContracts.filter((entry)=>entry.witnessLabel===label).map((entry)=>entry.normalizedPath).sort().map((name)=>[name,'sha256:'+'a'.repeat(64)])),facts:{}})), command={observedTestIds:[...new Set(reports.flatMap((report)=>report.observations.map(({id})=>id)))].sort(),identityRegistry:{entities:[]}}, receipt='receipt-'+'d'.repeat(16), reconciliation={sourceObservationReceiptIds:[receipt]}, evidence=Object.entries(ids).flatMap(([label,identity])=>[{id:identity.witnessId,sourceKind:'witness',runId,wave:'camp-01h',label},{id:identity.executionId,sourceKind:'execution',runId,wave:'camp-01h',label}]), context={registryContext:{evidence,provenance:[{id:receipt,sourceKind:'predecessor-receipt',wave:'camp-01h',subject:'product-pr'}]}}; if (request.value==='extra-digest') witnesses[0].reportDigests.extra='sha256:'+'b'.repeat(64); if (request.value==='absent-inventory') reports[0].invocationId='unmapped-invocation'; if (request.value==='source-path-only') reports[0].observations=[{id:row.reporterContracts[0].sourceIds[0],status:'passed',failureFingerprint:null}]; if (request.value==='arbitrary-observation') reports[0].observations[0].id='arbitrary'; if (request.value==='missing-observation') reports[0].observations.pop(); if (request.value==='extra-observation') reports[0].observations.push({id:'zz-extra',status:'passed',failureFingerprint:null}); if (request.value==='extra-entity') command.identityRegistry.entities.push({kind:'campaign',digest:'sha256:'+'c'.repeat(64),sourceEvidenceId:ids['custom-save-reload'].executionId}); if (request.value==='unverified-source') reconciliation.sourceObservationReceiptIds.push('receipt-'+'e'.repeat(16)); reports.forEach((report,index)=>schemas.validateArtifact(report,{reporter:request.value==='absent-inventory'&&index===0?{...row.reporterContracts[index],invocationId:report.invocationId}:row.reporterContracts[index],runId,registryContext:context.registryContext})); value=writer.validateHBindings(command,{witnesses},reports,reconciliation,context); }
  else if (request.action === 'repair-row-mutation') { const before=JSON.stringify(WAVE_CONTRACTS), row=schemas.resolveReceiptRow(request.value.wave,request.value.declaration,request.value.source); try { row.wave='attacker-row'; } catch {} request.value.declaration.row.wave='attacker-declaration'; value={wave:row.wave,frozen:deepFrozen(row),fixedUnchanged:before===JSON.stringify(WAVE_CONTRACTS)}; }
  else value = schemas[request.action](...(request.args ?? []));
  process.stdout.write(JSON.stringify({ ok: true, value, commandCount }));
} catch (error) {
  process.stdout.write(JSON.stringify({ ok: false, error: error.message, commandCount,
    runRootExists: request.value?.runRoot ? fs.existsSync(request.value.runRoot) : undefined }));
  process.exitCode = 1;
}`;

// prettier-ignore
type Result = { ok: boolean; value?: unknown; error?: string; commandCount?: number; runRootExists?: boolean };
// prettier-ignore
function invoke(request: Record<string, unknown>): Result { const result=spawnSync(process.execPath,['--input-type=module','--eval',harness],{input:JSON.stringify(request),encoding:'utf8'}); return JSON.parse(result.stdout) as Result; }

const digest = `sha256:${'a'.repeat(64)}`;
const sha = 'b'.repeat(40);
// prettier-ignore
const cap = { subject: 'product-pr', baseSha: sha, headSha: sha, fileCount: 4, changedLineCount: 100, binaryEntries: false, changedTreeManifestDigest: digest, reviewedHeadReceiptId: null, reviewedHeadReceiptManifestDigest: null };
// prettier-ignore
const registryContext = { evidence: [], provenance: [{ id: `tuple-${'2'.repeat(16)}`, sourceKind: 'spec-tuple', wave: 'camp-proof', subject: 'product-pr' }, { id: `tuple-${'3'.repeat(16)}`, sourceKind: 'owned-pr-tuple', wave: 'camp-proof', subject: 'product-pr' }], refs: [], capturePolicies: [], repairSources: [] };
// prettier-ignore
function baseRequest(runRoot: string) { return { wave: 'camp-proof', commandId: 'camp-proof', sha, treeSha: sha, runRoot, mode: 'reviewed-head', executionEnvironmentDigest: digest, provenance: { subject: 'product-pr', specTupleId: `tuple-${'2'.repeat(16)}`, ownedPrTupleId: `tuple-${'3'.repeat(16)}`, predecessorReceiptIds: [] }, capProvenance: { ...cap }, identityRegistry: { schema: 'camp01-identity-registry/v1', entities: [] as unknown[], refs: [] }, registryContext: JSON.parse(JSON.stringify(registryContext)), reviewedHead: null } as const; }
// prettier-ignore
const proofAnchors=['e2e/campaign-starmap-logistics.spec.ts::campaign starmap logistics::previews, approves, and reloads campaign travel consequences','e2e/gm-campaign-ledger-control-plane.spec.ts::GM campaign ledger control plane @gm-ledger::guest direct route shows only player-safe ledger projection','e2e/gm-campaign-ledger-control-plane.spec.ts::GM campaign ledger control plane @gm-ledger::saves and reloads a player-safe merchant reversal from the server campaign list'];
// prettier-ignore
function proofRequest(runRoot: string) { const specId=`tuple-${'4'.repeat(16)}`, predecessorId=`receipt-${'5'.repeat(16)}`; return {wave:'proof-02-reproduction',commandId:'proof-02-reproduction',sha,treeSha:sha,runRoot,mode:'exact-main',executionEnvironmentDigest:digest,provenance:{subject:'none',specTupleId:specId,ownedPrTupleId:null,predecessorReceiptIds:[predecessorId]},capProvenance:null,identityRegistry:{schema:'camp01-identity-registry/v1',entities:[],refs:[]},registryContext:{evidence:[],provenance:[{id:predecessorId,sourceKind:'predecessor-receipt',wave:'camp-proof',subject:'product-pr'},{id:specId,sourceKind:'spec-tuple',wave:'proof-02-reproduction',subject:'none'}],refs:[],capturePolicies:[],repairSources:[]},reviewedHead:null} as const; }
// prettier-ignore
const campProofAssertions=['unknownFieldsRejected===true','missingFieldsRejected===true','headShaMatched===true','pathShaMatched===true','inputDigestsMatched===true','exactMainRegenerated===true'];
const camp01eAssertions = [
  'savedDesignIdPresent===true',
  'rosterInstanceIdPresent===true',
  'unitRefMatched===true',
  'unitSourceCustom===true',
  'rootForceContainsInstance===true',
  'programmaticNamesPresent===true',
  'narrowViewportUsable===true',
];
// prettier-ignore
function camp01eRequest(runRoot: string) { const policy=invoke({action:'capture-policy',value:'camp-01e'}).value as {fixtureAllowlistDigest:string;barrierPolicyDigest:string}, specId=`tuple-${'5'.repeat(16)}`, productId=`tuple-${'6'.repeat(16)}`, predecessorId=`receipt-${'7'.repeat(16)}`; return {...baseRequest(runRoot),wave:'camp-01e',commandId:'camp-01e',provenance:{subject:'product-pr',specTupleId:specId,ownedPrTupleId:productId,predecessorReceiptIds:[predecessorId]},registryContext:{evidence:[],provenance:[{id:predecessorId,sourceKind:'predecessor-receipt',wave:'camp-01d',subject:'product-pr'},{id:specId,sourceKind:'spec-tuple',wave:'camp-01e',subject:'product-pr'},{id:productId,sourceKind:'owned-pr-tuple',wave:'camp-01e',subject:'product-pr'}],refs:[],capturePolicies:[{wave:'camp-01e',sha,fixtureAllowlistDigest:policy.fixtureAllowlistDigest,barrierPolicyDigest:policy.barrierPolicyDigest}],repairSources:[]}}; }
const camp01gAssertions = [
  'coldReloaded===true',
  'rosterInstanceIdPresent===true',
  'unitRefMatched===true',
  'unitSourceCustom===true',
  'cachedNamePreserved===true',
  'tonnagePreserved===true',
  'bvAvailabilityHonest===true',
  'unresolvedSourceVisible===true',
];
type GEntity = { kind: string; digest: string; sourceEvidenceId: string };
// prettier-ignore
function gFacts(roster: string, unitRef: string, name: string) { return {coldReloaded:true,persistedResolvedRosterInstanceId:roster,displayedResolvedRosterInstanceId:roster,persistedResolvedUnitRef:unitRef,authorityResolvedUnitRef:unitRef,resolvedUnitSource:'custom',resolvedCachedNameDigest:name,resolvedDisplayedNameDigest:name,resolvedCachedTonnage:70,resolvedDisplayedTonnage:70,bvStatus:'unavailable',bvAvailabilityHonest:true,persistedUnresolvedRosterInstanceId:roster,displayedUnresolvedRosterInstanceId:roster,persistedUnresolvedUnitRef:unitRef,displayedUnresolvedUnitRef:unitRef,unresolvedUnitSource:'custom',unresolvedCachedNameDigest:name,unresolvedDisplayedNameDigest:name,unresolvedCachedTonnage:70,unresolvedDisplayedTonnage:70,unresolvedSourceVisible:true,stockSubstitutionAbsent:true}; }
// prettier-ignore
function camp01gRequest(runRoot: string, entities: GEntity[]) { const specId=`tuple-${'5'.repeat(16)}`, productId=`tuple-${'6'.repeat(16)}`, predecessorId=`receipt-${'7'.repeat(16)}`, provenance=[{id:predecessorId,sourceKind:'predecessor-receipt',wave:'camp-01f',subject:'product-pr'},{id:specId,sourceKind:'spec-tuple',wave:'camp-01g',subject:'product-pr'},{id:productId,sourceKind:'owned-pr-tuple',wave:'camp-01g',subject:'product-pr'}].sort((a,b)=>a.id.localeCompare(b.id)); return {...baseRequest(runRoot),wave:'camp-01g',commandId:'camp-01g',provenance:{subject:'product-pr',specTupleId:specId,ownedPrTupleId:productId,predecessorReceiptIds:[predecessorId]},identityRegistry:{schema:'camp01-identity-registry/v1',entities:[...entities].sort((a,b)=>a.digest.localeCompare(b.digest)),refs:[]},registryContext:{evidence:[],provenance,refs:[],capturePolicies:[],repairSources:[]}}; }
// prettier-ignore
function writeCamp01g(mutateEntities:(entities:GEntity[])=>GEntity[]=(entities)=>entities) { const entropy='c'.repeat(32), runId=`camp01-${entropy}`, issued=invoke({action:'g-issued',value:runId}).value as {executionId:string}, roster=invoke({action:'deriveEntityDigest',args:['roster-instance','roster-1']}).value as string, unitRef=invoke({action:'deriveEntityDigest',args:['unit-ref','custom-whm-6r-saved']}).value as string, name=invoke({action:'deriveEntityDigest',args:['saved-design','Warhammer WHM-6R-Custom']}).value as string, entities=mutateEntities([{kind:'roster-instance',digest:roster,sourceEvidenceId:issued.executionId},{kind:'unit-ref',digest:unitRef,sourceEvidenceId:issued.executionId}]), root=fs.mkdtempSync(path.join(os.tmpdir(),'camp-proof-g-reg-')), runRoot=path.join(root,'.sisyphus','evidence','playtest',`camp01g-mech-bay-${sha}`), value=camp01gRequest(runRoot,entities); return invoke({action:'write',value,assertions:camp01gAssertions,entropy,gReport:gFacts(roster,unitRef,name)}); }

type PublicFixture = {
  workspace: string;
  runRoot: string;
  finalDirectory: string;
  wave: string;
  context: Record<string, unknown>;
  declaration?: Record<string, unknown>;
  source?: Record<string, unknown>;
};
// Writes a proof-02-reproduction receipt (its first anchor failed, or every anchor passed when allGreen) and a
// proof-02-triage receipt over it with one disposition for that failure, or with none when allGreen.
// prettier-ignore
function triageFixture(dispositionOverrides: Record<string,unknown> = {}, allGreen = false): PublicFixture { const workspace=fs.mkdtempSync(path.join(os.tmpdir(),'camp-proof5e1-triage-')), reproductionRoot=path.join(workspace,'.sisyphus','evidence','playtest',`proof02-reproduction-${sha}`), reproductionWrite=invoke({action:'write',value:proofRequest(reproductionRoot),reproduction:proofAnchors.map((id,index)=>({id,status:index||allGreen?'passed':'failed',knownFailureCode:index||allGreen?null:'guest-badge-timing'})),assertions:[],entropy:'2'.repeat(32)}); if(!reproductionWrite.ok) throw new Error(reproductionWrite.error); const reproduction=JSON.parse(fs.readFileSync(path.join((reproductionWrite.value as {finalDirectory:string}).finalDirectory,'proof02-reproduction.json'),'utf8')), failed=reproduction.observations.find(({status}:{status:string})=>status==='failed'), specTupleId=`tuple-${'6'.repeat(16)}`, auditTupleId=`tuple-${'7'.repeat(16)}`, reproductionReceiptId=`receipt-${'8'.repeat(16)}`, resolutionValidationId=`tuple-${'4'.repeat(16)}`, auditValidationId=`tuple-${'5'.repeat(16)}`, resolutionRef=`ref-${'4'.repeat(64)}`, auditAnchor=`ref-${'5'.repeat(64)}`, refs=[{ref:resolutionRef,kind:'receipt',targetDigest:`sha256:${'4'.repeat(64)}`,validationProvenanceId:resolutionValidationId,sourceWave:'proof-02-reproduction'},{ref:auditAnchor,kind:'audit',targetDigest:`sha256:${'5'.repeat(64)}`,validationProvenanceId:auditValidationId,sourceWave:'proof-02-triage'}].sort((a,b)=>a.ref.localeCompare(b.ref)), disposition=failed&&{observationId:failed.id,failureFingerprint:failed.failureFingerprint,severity:'low',outcome:'lower-severity',causeFingerprint:digest,resolutionRef,blockerRef:null,backlogRank:1,auditAnchor,primaryObservationId:null,repairRowId:null,...dispositionOverrides}, registryContext={evidence:[{sourceKind:'execution',sourceKey:reproduction.invocationId,runId:reproduction.parentRunId,wave:'proof-02-reproduction',label:null}],provenance:[{id:reproductionReceiptId,sourceKind:'predecessor-receipt',wave:'proof-02-reproduction',subject:'none'},{id:resolutionValidationId,sourceKind:'ref-validation',wave:'proof-02-reproduction',subject:'none'},{id:auditValidationId,sourceKind:'ref-validation',wave:'proof-02-triage',subject:'audit-pr'},{id:specTupleId,sourceKind:'spec-tuple',wave:'proof-02-triage',subject:'audit-pr'},{id:auditTupleId,sourceKind:'owned-pr-tuple',wave:'proof-02-triage',subject:'audit-pr'}],refs,capturePolicies:[],repairSources:!disposition||disposition.repairRowId===null?[]:[{repairRowId:disposition.repairRowId,failedReportObservationId:failed.id,failedReportFingerprint:failed.failureFingerprint,causeFingerprint:digest}]}, runRoot=`.sisyphus/evidence/playtest/proof02-triage-${sha}`, value={wave:'proof-02-triage',commandId:'proof-02-triage',sha,treeSha:sha,runRoot:path.join(workspace,runRoot),mode:'reviewed-head',executionEnvironmentDigest:digest,provenance:{subject:'audit-pr',specTupleId,ownedPrTupleId:auditTupleId,predecessorReceiptIds:[reproductionReceiptId]},capProvenance:{...cap,subject:'audit-pr',fileCount:1,changedLineCount:1},identityRegistry:{schema:'camp01-identity-registry/v1',entities:[],refs:refs.map(({sourceWave,...ref})=>ref)},registryContext,reviewedHead:null,reproduction,triage:{reproductionReceiptId,auditTupleId,dispositions:disposition?[disposition]:[]}}, written=invoke({action:'write',value,assertions:[],entropy:'6'.repeat(32)}); if(!written.ok) throw new Error(written.error); return {workspace,runRoot,finalDirectory:(written.value as {finalDirectory:string}).finalDirectory,wave:'proof-02-triage',context:{registryContext,reviewedHead:null,reproduction}}; }
// prettier-ignore
function repairFixture(): PublicFixture { const workspace=fs.mkdtempSync(path.join(os.tmpdir(),'camp-proof5e1-repair-')), cause='a'.repeat(64), wave=`proof-02-repair-${cause}`, commandSequence=[['@node','repair-probe.mjs']], sourceDisposition={receiptId:`receipt-${'1'.repeat(16)}`,observationId:'observation-a',failedReportObservationId:null,failedReportFingerprint:null,causeFingerprint:`sha256:${cause}`}, source={kind:'proof',childChange:'repair-proof-cause',causeFingerprint:`sha256:${cause}`,sourceDisposition:JSON.parse(JSON.stringify(sourceDisposition)),reporterContracts:[],explicitDependencies:[]}, row={wave,commandId:wave,childChange:source.childChange,runRootTemplate:`.sisyphus/evidence/playtest/${wave}-<sha>`,commandSequence,canonicalArgvDigest:createHash('sha256').update(JSON.stringify(commandSequence)).digest('hex'),artifacts:['command-result.json','receipt-manifest.json','wave-result.json'],assertions:['repairVerified===true'],predecessors:['proof-02-triage'],sourceDisposition,capSubject:'product-pr',maxFiles:2,maxChangedLines:100,reporterContracts:[]}, declaration={schema:'camp01-repair-row/v1',row}, specTupleId=`tuple-${'6'.repeat(16)}`, productTupleId=`tuple-${'7'.repeat(16)}`, predecessorReceiptId=`receipt-${'8'.repeat(16)}`, registryContext={evidence:[],provenance:[{id:predecessorReceiptId,sourceKind:'predecessor-receipt',wave:'proof-02-triage',subject:'audit-pr'},{id:specTupleId,sourceKind:'spec-tuple',wave,subject:'product-pr'},{id:productTupleId,sourceKind:'owned-pr-tuple',wave,subject:'product-pr'}],refs:[],capturePolicies:[],repairSources:[]}, runRoot=`.sisyphus/evidence/playtest/${wave}-${sha}`, value={wave,commandId:wave,sha,treeSha:sha,runRoot:path.join(workspace,runRoot),mode:'reviewed-head',executionEnvironmentDigest:digest,provenance:{subject:'product-pr',specTupleId,ownedPrTupleId:productTupleId,predecessorReceiptIds:[predecessorReceiptId]},capProvenance:{...cap,fileCount:1,changedLineCount:1},identityRegistry:{schema:'camp01-identity-registry/v1',entities:[],refs:[]},registryContext,reviewedHead:null,repairDeclaration:declaration,repairSource:source}, written=invoke({action:'write',value,assertions:row.assertions,entropy:'7'.repeat(32)}); if(!written.ok) throw new Error(written.error); return {workspace,runRoot,finalDirectory:(written.value as {finalDirectory:string}).finalDirectory,wave,context:{registryContext,reviewedHead:null,repairDeclaration:declaration,repairSource:source},declaration,source}; }
// prettier-ignore
function invokePublic(fixture: PublicFixture, context=fixture.context) { return spawnSync(process.execPath,[validatorPath,`--wave=${fixture.wave}`,`--run-root=${fixture.runRoot}`,`--expected-sha=${sha}`,'--mode=reviewed-head'],{cwd:fixture.workspace,encoding:'utf8',env:{...process.env,CAMP01_VALIDATION_CONTEXT:JSON.stringify(context)}}); }
// prettier-ignore
function normalizeObservations(observations: Array<Record<string,unknown>>) { const result=invoke({action:'normalizeProof02Observations',args:[observations]}); if(!result.ok) throw new Error(result.error); return result.value as Array<{id:string;status:string;failureFingerprint:string|null}>; }
// prettier-ignore
function triageDisposition(failureFingerprint: string|null, overrides: Record<string,unknown> = {}) { return {observationId:'anchor-b',failureFingerprint,severity:'major',outcome:'repair-required',causeFingerprint:digest,resolutionRef:`ref-${'5'.repeat(64)}`,blockerRef:null,backlogRank:1,auditAnchor:`ref-${'7'.repeat(64)}`,primaryObservationId:null,repairRowId:`proof-02-repair-${'a'.repeat(64)}`,...overrides}; }
// prettier-ignore
function mutateTriage(fixture: PublicFixture, mutate:(value:Record<string,unknown>)=>void|Record<string,unknown>) { const artifactPath=path.join(fixture.finalDirectory,'proof02-triage.json'), commandPath=path.join(fixture.finalDirectory,'command-result.json'), manifestPath=path.join(fixture.finalDirectory,'receipt-manifest.json'), artifact=JSON.parse(fs.readFileSync(artifactPath,'utf8')); fs.writeFileSync(artifactPath,`${JSON.stringify(mutate(artifact)??artifact)}\n`); const fileDigest=(file:string)=>`sha256:${createHash('sha256').update(fs.readFileSync(file)).digest('hex')}`, command=JSON.parse(fs.readFileSync(commandPath,'utf8')); command.artifactDigests['proof02-triage.json']=fileDigest(artifactPath); fs.writeFileSync(commandPath,`${JSON.stringify(command)}\n`); const manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8')); for(const entry of manifest.entries.filter(({path:name}:{path:string})=>['proof02-triage.json','command-result.json'].includes(name))){const file=path.join(fixture.finalDirectory,entry.path);entry.size=fs.statSync(file).size;entry.digest=fileDigest(file);} fs.writeFileSync(manifestPath,`${JSON.stringify(manifest)}\n`); }
// prettier-ignore
const repairTuple=['test-a',digest,'major',sha,`camp01-${'1'.repeat(32)}`,digest,digest,'repair-proof-cause',`receipt-${'1'.repeat(16)}`,sha,`receipt-${'2'.repeat(16)}`,'spec-reviewer',`receipt-${'3'.repeat(16)}`,sha,sha,`receipt-${'4'.repeat(16)}`,'product-reviewer'].join('|'), repairRowId=`proof-02-repair-${'a'.repeat(64)}`;
const fixtureReceiptId = (value: unknown) =>
  `receipt-${createHash('sha256')
    .update(`${JSON.stringify(value)}\n`)
    .digest('hex')
    .slice(0, 32)}`;
// prettier-ignore
function repairsFixture() { const runId=`camp01-${'8'.repeat(32)}`, parentRunId=`camp01-${'6'.repeat(32)}`, triageReceiptId=`receipt-${'4'.repeat(16)}`, repairReceiptId=`receipt-${'7'.repeat(16)}`, cleanupReceiptId=`receipt-${'8'.repeat(16)}`, tuple17=repairTuple.split('|'), repairs=[{repairRowId,repairReceiptId,cleanupReceiptId,tuple17}], provenance=[{id:triageReceiptId,sourceKind:'predecessor-receipt',wave:'proof-02-triage',subject:'audit-pr'},{id:repairReceiptId,sourceKind:'repair-receipt',wave:repairRowId,subject:'product-pr'},{id:cleanupReceiptId,sourceKind:'cleanup-receipt',wave:repairRowId,subject:'product-pr'}].sort((a,b)=>a.id.localeCompare(b.id)); return {value:{schema:'camp01-proof02-repairs/v1',runId,parentRunId,triageReceiptId,repairs},context:{row:{wave:'camp-01h'},runId,sha,repairs:{parentRunId},registryContext:{provenance}}}; }
// prettier-ignore
function hRepairsRequest(runRoot:string) { const fixture=repairsFixture(), predecessorReceiptIds=[`receipt-${'3'.repeat(16)}`,fixture.value.triageReceiptId,`receipt-${'5'.repeat(16)}`,`receipt-${'6'.repeat(16)}`], specTupleId=`tuple-${'1'.repeat(16)}`, ownedPrTupleId=`tuple-${'2'.repeat(16)}`, provenance=[{id:specTupleId,sourceKind:'spec-tuple',wave:'camp-01h',subject:'product-pr'},{id:ownedPrTupleId,sourceKind:'owned-pr-tuple',wave:'camp-01h',subject:'product-pr'},...predecessorReceiptIds.map((id,index)=>({id,sourceKind:'predecessor-receipt',wave:['camp-01g','proof-02-triage','proof-02-required-repairs','camp-01h-required-repairs'][index],subject:'product-pr'})),...fixture.context.registryContext.provenance.filter(({sourceKind})=>sourceKind!=='predecessor-receipt')].sort((a,b)=>a.id.localeCompare(b.id)); return {...baseRequest(runRoot),wave:'camp-01h',commandId:'camp-01h',provenance:{subject:'product-pr',specTupleId,ownedPrTupleId,predecessorReceiptIds},registryContext:{evidence:[],provenance,refs:[],capturePolicies:[],repairSources:[]},repairs:{parentRunId:fixture.value.parentRunId,triageReceiptId:fixture.value.triageReceiptId,repairs:fixture.value.repairs}}; }

describe('CAMP-01 authority receipt writer and validator', () => {
  it('emits canonical bytes and rejects missing, unknown, or unsafe fields', () => {
    const wave = {
      schema: 'camp01-wave-result/v1',
      wave: 'camp-proof',
      runId: `camp01-${'1'.repeat(32)}`,
      status: 'passed',
      assertions: { a: true },
    };
    expect(invoke({ action: 'canonicalBytes', args: [wave] }).value).toBe(
      `${JSON.stringify(wave)}\n`,
    );
    for (const mutate of [
      (value: Record<string, unknown>) => delete value.status,
      (value: Record<string, unknown>) => (value.extra = true),
      (value: Record<string, unknown>) => (value.localPath = 'C:\\secret'),
    ]) {
      const candidate = JSON.parse(JSON.stringify(wave)) as Record<
        string,
        unknown
      >;
      mutate(candidate);
      expect(invoke({ action: 'validateArtifact', args: [candidate] }).ok).toBe(
        false,
      );
    }
  });

  it('publishes one writer-owned receipt and rejects reopened byte tampering', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'camp-proof2-'));
    const runRoot = path.join(
      root,
      '.sisyphus',
      'evidence',
      'playtest',
      `camp-proof-${sha}`,
    );
    const request = baseRequest(runRoot);
    const written = invoke({
      action: 'write',
      value: request,
      assertions: campProofAssertions,
      entropy: '4'.repeat(32),
    });
    expect(written.error).toBeUndefined();
    expect(written).toMatchObject({ ok: true });
    const finalDirectory = (written.value as { finalDirectory: string })
      .finalDirectory;
    expect(fs.readdirSync(runRoot)).toEqual([`camp01-${'4'.repeat(32)}`]);
    // prettier-ignore
    const validationRequest={action:'validate-directory',value:{directory:finalDirectory,context:{registryContext:request.registryContext,reviewedHead:null}}};
    expect(invoke(validationRequest).ok).toBe(true);
    const command = JSON.parse(
      fs.readFileSync(path.join(finalDirectory, 'command-result.json'), 'utf8'),
    ) as { artifactDigests: Record<string, string> };
    expect(command.artifactDigests['command-result.json']).toBeUndefined();
    expect(command.artifactDigests['receipt-manifest.json']).toBeUndefined();
    fs.appendFileSync(path.join(finalDirectory, 'wave-result.json'), ' ');
    expect(invoke(validationRequest).ok).toBe(false);
  });

  it('accepts the guarded transaction attestation set as its capture oracle', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'camp-proof4a-writer-'));
    const runRoot = path.join(
      root,
      '.sisyphus',
      'evidence',
      'playtest',
      `camp01e-picker-${sha}`,
    );
    const value = camp01eRequest(runRoot);
    const written = invoke({
      action: 'write',
      value,
      assertions: camp01eAssertions,
      entropy: '8'.repeat(32),
      capture: true,
    });
    expect(written).toMatchObject({ ok: true, commandCount: 2 });
    const finalDirectory = (written.value as { finalDirectory: string })
      .finalDirectory;
    const command = JSON.parse(
      fs.readFileSync(path.join(finalDirectory, 'command-result.json'), 'utf8'),
    ) as { captureAttestations: Array<{ artifactPath: string }> };
    expect(
      command.captureAttestations.map(({ artifactPath }) => artifactPath),
    ).toEqual(['desktop.png', 'mobile-390x844.png']);
    expect(
      fs.existsSync(path.join(finalDirectory, '.capture-attestations.json')),
    ).toBe(false);
  });

  it('accepts two uniqued G identity entities covering four digest-equal mech-bay slots', () => {
    const written = writeCamp01g();
    expect(written).toMatchObject({ ok: true, commandCount: 3 });
    const finalDirectory = (written.value as { finalDirectory: string })
      .finalDirectory;
    const command = JSON.parse(
      fs.readFileSync(path.join(finalDirectory, 'command-result.json'), 'utf8'),
    ) as {
      identityRegistry: { entities: GEntity[] };
    };
    const report = JSON.parse(
      fs.readFileSync(
        path.join(finalDirectory, 'reports', 'mech-bay-authority.json'),
        'utf8',
      ),
    ) as {
      persistedResolvedRosterInstanceId: string;
      persistedUnresolvedRosterInstanceId: string;
      persistedResolvedUnitRef: string;
      persistedUnresolvedUnitRef: string;
    };
    expect(command.identityRegistry.entities).toHaveLength(2);
    expect(report.persistedResolvedRosterInstanceId).toBe(
      report.persistedUnresolvedRosterInstanceId,
    );
    expect(report.persistedResolvedUnitRef).toBe(
      report.persistedUnresolvedUnitRef,
    );
    expect(
      invoke({
        action: 'validate-directory',
        value: {
          directory: finalDirectory,
          context: {
            registryContext: camp01gRequest(finalDirectory, []).registryContext,
            reviewedHead: null,
          },
        },
      }).ok,
    ).toBe(true);
  });

  it('rejects a G registry carrying fabricated entities beyond the uniqued slot set', () => {
    // Given extra registry entities no report slot names, when the receipt validates,
    // then exact-set equality rejects them — coverage alone must never admit extras.
    const written = writeCamp01g((entities) => [
      ...entities,
      {
        kind: 'unit-ref',
        digest: `sha256:${'e'.repeat(64)}`,
        sourceEvidenceId: entities[0].sourceEvidenceId,
      },
    ]);
    expect(written).toMatchObject({
      ok: false,
      error: expect.stringContaining('authority identity registry drift'),
    });
  });

  it('rejects a G registry that omits a slot digest even when other slots unique', () => {
    const written = writeCamp01g((entities) =>
      entities.filter((entry) => entry.kind === 'roster-instance'),
    );
    expect(written).toMatchObject({
      ok: false,
      error: expect.stringContaining('authority identity registry drift'),
    });
  });

  it.each([
    ['missing-source', 'CAMP01_WRITER_INVALID: capture attestations missing'],
    ['tampered-source', 'CAMP01_RECEIPT_INVALID: capture digest drift'],
  ])(
    'rejects %s capture attestations before writer finalization',
    (captureMutation, error) => {
      const root = fs.mkdtempSync(
        path.join(os.tmpdir(), 'camp-proof5c-writer-'),
      );
      const runRoot = path.join(
        root,
        '.sisyphus',
        'evidence',
        'playtest',
        `camp01e-picker-${sha}`,
      );
      const result = invoke({
        action: 'write',
        value: camp01eRequest(runRoot),
        assertions: camp01eAssertions,
        entropy: '9'.repeat(32),
        capture: true,
        captureMutation,
      });
      expect(result).toMatchObject({
        ok: false,
        commandCount: 2,
        runRootExists: true,
      });
      expect(result.error).toBe(error);
      expect(fs.readdirSync(runRoot)).toEqual([]);
    },
  );

  // prettier-ignore
  it('rejects invalid authority context before commands or filesystem publication', () => { const mutations: Array<(value: ReturnType<typeof baseRequest>) => void> = [ (value) => { (value as { mode: string }).mode = 'exact-main'; }, (value) => { (value.provenance as { specTupleId: string }).specTupleId = `tuple-${'a'.repeat(16)}`; }, (value) => { (value.capProvenance as { changedLineCount: number }).changedLineCount = 501; }, (value) => { (value.identityRegistry.entities as unknown[]).push({ kind: 'campaign', digest, sourceEvidenceId: `ev-${'b'.repeat(32)}` }); }, (value) => { (value.registryContext.evidence as unknown[]).push({sourceKind:'trace',sourceKey:'caller-minted',runId:`camp01-${'9'.repeat(32)}`,wave:'camp-proof',label:null}); } ]; for (const mutate of mutations) { const root=fs.mkdtempSync(path.join(os.tmpdir(),'camp-proof2-invalid-')), runRoot=path.join(root,'.sisyphus','evidence','playtest',`camp-proof-${sha}`), value=baseRequest(runRoot); mutate(value); const result=invoke({action:'write',value,assertions:[],entropy:'4'.repeat(32)}); expect(result).toMatchObject({ok:false,commandCount:0,runRootExists:false}); } });

  // prettier-ignore
  it('allows typed unsatisfied H observation assertions but never final predicates', () => { const booleanId='routeSequenceMatched===true', countId='threeSessionWitnessCount===3'; expect(invoke({action:'h-wave',value:{status:'failed',id:booleanId,result:false}}).ok).toBe(true); expect(invoke({action:'h-wave',value:{status:'failed',id:countId,result:2}}).ok).toBe(true); expect(invoke({action:'h-wave',value:{status:'failed',id:booleanId,result:'false'}}).ok).toBe(false); expect(invoke({action:'h-wave',value:{status:'passed',id:booleanId,result:false}}).ok).toBe(false); });

  // prettier-ignore
  it('accepts exact multi-test H inventories and rejects forged observation bindings', () => { expect(invoke({action:'h-bindings',value:'valid'}).ok).toBe(true); for (const mutation of ['absent-inventory','source-path-only','arbitrary-observation','missing-observation','extra-observation','extra-digest','extra-entity','unverified-source']) expect(invoke({action:'h-bindings',value:mutation}).ok).toBe(false); });

  // prettier-ignore
  it('reopens reviewed-head cap authority and enforces assertion semantics', () => { const root=fs.mkdtempSync(path.join(os.tmpdir(),'camp-proof2-cap-')), reviewedRequest=baseRequest(path.join(root,'.sisyphus','evidence','playtest',`camp-proof-${sha}`)), reviewed=invoke({action:'write',value:reviewedRequest,assertions:campProofAssertions,entropy:'4'.repeat(32)}), reviewedDir=(reviewed.value as {finalDirectory:string}).finalDirectory, command=JSON.parse(fs.readFileSync(path.join(reviewedDir,'command-result.json'),'utf8')), manifest=JSON.parse(fs.readFileSync(path.join(reviewedDir,'receipt-manifest.json'),'utf8')), manifestDigest=invoke({action:'artifactDigest',args:[manifest]}).value as string, receiptId=`receipt-${'d'.repeat(16)}`, exactSha='c'.repeat(40), exactRegistry={...registryContext,provenance:[...registryContext.provenance,{id:receiptId,sourceKind:'reviewed-head-receipt',wave:'camp-proof',subject:'product-pr'}].sort((a,b)=>a.id.localeCompare(b.id))}, exactRequest={...baseRequest(path.join(root,'.sisyphus','evidence','playtest',`camp-proof-${exactSha}`)),sha:exactSha,treeSha:exactSha,mode:'exact-main',capProvenance:{...cap,reviewedHeadReceiptId:receiptId,reviewedHeadReceiptManifestDigest:manifestDigest},registryContext:exactRegistry,reviewedHead:{receiptId,manifestDigest,command,manifest}}; expect(invoke({action:'write',value:exactRequest,assertions:campProofAssertions,entropy:'5'.repeat(32)}).ok).toBe(true); const failed=invoke({action:'write',value:baseRequest(path.join(root,'other','.sisyphus','evidence','playtest',`camp-proof-${sha}`)),assertions:campProofAssertions,assertionValues:{'headShaMatched===true':false},entropy:'6'.repeat(32)}); expect(failed.ok).toBe(false); });

  it('derives failed observation fingerprints and enforces exact triage coverage', () => {
    const observations = [
      { id: 'anchor-a', status: 'passed', knownFailureCode: null },
      {
        id: 'anchor-b',
        status: 'failed',
        knownFailureCode: 'guest-badge-timing',
      },
    ];
    const normalized = invoke({
      action: 'normalizeProof02Observations',
      args: [observations],
    }).value as Array<{ failureFingerprint: string | null }>;
    expect(normalized[0].failureFingerprint).toBeNull();
    expect(normalized[1].failureFingerprint).toMatch(/^sha256:[0-9a-f]{64}$/);
    const dispositions = [
      {
        observationId: 'anchor-b',
        failureFingerprint: normalized[1].failureFingerprint,
        severity: 'major',
        outcome: 'external-blocker',
        causeFingerprint: digest,
        resolutionRef: `ref-${'5'.repeat(64)}`,
        blockerRef: `ref-${'6'.repeat(64)}`,
        backlogRank: 1,
        auditAnchor: `ref-${'7'.repeat(64)}`,
        primaryObservationId: null,
        repairRowId: null,
      },
    ];
    expect(
      invoke({
        action: 'validateProof02Triage',
        args: [dispositions, normalized],
      }).ok,
    ).toBe(true);
    expect(
      invoke({ action: 'validateProof02Triage', args: [[], normalized] }).ok,
    ).toBe(false);
  });

  // prettier-ignore
  it('publishes a public-valid run-bound proof-02-triage receipt', () => { const result=invokePublic(triageFixture()); expect(result).toMatchObject({status:0,stdout:'CAMP01 receipt valid\n',stderr:''}); });

  // OD-camp00-controller-env: the default runner passes the parent's CAMP01_NEXT_DIST_DIR to the camp-00 row only; a fake
  // camp-proof child in a temp checkout refuses if it sees the variable and otherwise closes its wave result. The runner is
  // Windows-only (it resolves npm-cli.js beside process.execPath and requires SystemRoot and ComSpec), so this row runs on win32.
  (process.platform === 'win32' ? it : it.skip)(
    'keeps the parent CAMP01_NEXT_DIST_DIR out of a non-camp-00 child run by the default runner',
    () => {
      const workspace = fs.mkdtempSync(
        path.join(os.tmpdir(), 'camp-proof-runner-env-'),
      );
      const request = baseRequest(
        path.join(
          workspace,
          '.sisyphus',
          'evidence',
          'playtest',
          `camp-proof-${sha}`,
        ),
      );
      const assertions = [...campProofAssertions].sort();
      fs.writeFileSync(
        path.join(workspace, 'package.json'),
        JSON.stringify({
          name: 'camp-proof-runner-env-fixture',
          private: true,
          scripts: { test: 'node child.mjs' },
        }),
      );
      fs.writeFileSync(
        path.join(workspace, 'child.mjs'),
        [
          `import fs from 'node:fs';`,
          `import path from 'node:path';`,
          `import { canonicalBytes } from ${JSON.stringify(schemasUrl)};`,
          `if (process.env.CAMP01_NEXT_DIST_DIR !== undefined) { console.error('CAMP01_NEXT_DIST_DIR leaked'); process.exit(1); }`,
          `const assertions = Object.fromEntries(${JSON.stringify(assertions)}.map((id) => [id, true]));`,
          `fs.writeFileSync(path.join(process.env.CAMP01_ARTIFACT_DIR, 'wave-result.json'), canonicalBytes({ schema: 'camp01-wave-result/v1', wave: 'camp-proof', runId: process.env.CAMP01_RUN_ID, status: 'passed', assertions }));`,
          '',
        ].join('\n'),
      );
      const result = spawnSync(
        process.execPath,
        [path.resolve('scripts/qc/camp01-authority-receipt.mjs'), 'write'],
        {
          cwd: workspace,
          encoding: 'utf8',
          env: {
            ...process.env,
            CAMP01_CONTROLLER_CONTEXT: JSON.stringify(request),
            CAMP01_NEXT_DIST_DIR: workspace,
          },
        },
      );
      fs.rmSync(workspace, { recursive: true, force: true });
      expect(result.stderr).not.toContain('CAMP01_NEXT_DIST_DIR leaked');
      expect(result.status).toBe(0);
    },
  );

  // OD-proof02-empty-cause-graph: a triage over an all-green reproduction has no cause graph and ends in one terminal line.
  const allGreenTerminal =
    'PROOF02_TRIAGE_TERMINAL {"causes":0,"verdict":"all-green"}';

  // prettier-ignore
  it('returns the one-line all-green terminal form for zero dispositions over an all-green reproduction', () => { const normalized=normalizeObservations([{id:'anchor-a',status:'passed',knownFailureCode:null},{id:'anchor-b',status:'passed',knownFailureCode:null}]); expect(invoke({action:'validateProof02Triage',args:[[],normalized]})).toMatchObject({ok:true,value:allGreenTerminal}); expect(invoke({action:'validateProof02Triage',args:[[],[]]})).toMatchObject({ok:false,error:'CAMP01_CONTRACT_INVALID: empty cause graph'}); });

  // prettier-ignore
  it('publishes an all-green proof-02-triage receipt whose public validation prints the terminal line before its verdict', () => { const result=invokePublic(triageFixture({},true)); expect(result).toMatchObject({status:0,stdout:`${allGreenTerminal}\nCAMP01 receipt valid\n`,stderr:''}); });

  // prettier-ignore
  it.each([
    ['missing runId',(value:Record<string,unknown>)=>{delete value.runId;},'fields drift'],
    ['missing parentRunId',(value:Record<string,unknown>)=>{delete value.parentRunId;},'fields drift'],
    ['mismatched runId',(value:Record<string,unknown>)=>{value.runId=`camp01-${'9'.repeat(32)}`;},'parent run drift'],
    ['cross-run parentRunId',(value:Record<string,unknown>)=>{value.parentRunId=`camp01-${'9'.repeat(32)}`;},'triage parent run drift'],
  ])('rejects proof-02-triage %s',(_name,mutate,message)=>{const fixture=triageFixture();mutateTriage(fixture,mutate);const result=invokePublic(fixture);expect(result.status).toBe(1);expect(result.stderr).toContain(message);});

  // prettier-ignore
  it('composes proof-02 repairs from a real repair tuple and durable receipts', () => { const fixture=repairsFixture(), cleanup={schema:'camp01-cleanup/v1',wave:repairRowId,runId:`camp01-${'5'.repeat(32)}`,receiptDigest:digest,productWorktreeRemoved:true,proofWorktreeRemoved:true,localWaveBranchRemoved:true,initiatingTrackedTreeClean:true,durableReceiptRevalidated:true}, result=invoke({action:'compose-repairs',args:[{repairs:[repairTuple]},{records:[{wave:'proof-02-triage',mode:'exact-main',runId:fixture.value.parentRunId,receiptId:fixture.value.triageReceiptId},{wave:repairRowId,mode:'exact-main',runId:cleanup.runId,receiptId:fixture.value.repairs[0].repairReceiptId}],cleanups:[cleanup]}]}); expect(result).toMatchObject({ok:true,value:{parentRunId:fixture.value.parentRunId,triageReceiptId:fixture.value.triageReceiptId,repairs:[{repairRowId,repairReceiptId:fixture.value.repairs[0].repairReceiptId,cleanupReceiptId:fixtureReceiptId(cleanup),tuple17:repairTuple.split('|')}]}}); });

  // prettier-ignore
  it('publishes writer-composed proof-02 repairs with writer entropy', () => { const workspace=fs.mkdtempSync(path.join(os.tmpdir(),'camp-proof5g0-writer-')), result=invoke({action:'write-repairs',value:hRepairsRequest(path.join(workspace,'.sisyphus','evidence','playtest',`camp01h-journey-${sha}`)),entropy:'9'.repeat(32)}); if(!result.ok)throw new Error(result.error); expect(result).toMatchObject({ok:true,value:{schema:'camp01-proof02-repairs/v1',runId:`camp01-${'9'.repeat(32)}`,parentRunId:`camp01-${'6'.repeat(32)}`,triageReceiptId:`receipt-${'4'.repeat(16)}`}}); });

  // prettier-ignore
  it('accepts a repaired artifact in the camp-01h retained-artifact context', () => { const fixture=repairsFixture(); expect(invoke({action:'validateArtifact',args:[fixture.value,fixture.context]}).ok).toBe(true); });

  // prettier-ignore
  it.each([
    ['missing runId','fields drift'],['missing parentRunId','fields drift'],['cross-run runId','parent run drift'],['cross-run parentRunId','repairs parent run drift'],['unsorted repairRowId','repairs must be sorted and unique'],['duplicate repairRowId','repairs must be sorted and unique'],['tuple17 length drift','repair tuple drift'],['missing repair provenance','provenance registry membership drift'],['missing cleanup provenance','provenance registry membership drift'],
  ])('rejects proof-02 repairs with %s',(mutation,message)=>{const fixture=repairsFixture(), {value,context}=JSON.parse(JSON.stringify(fixture)); if(mutation==='missing runId')delete value.runId; if(mutation==='missing parentRunId')delete value.parentRunId; if(mutation==='cross-run runId')value.runId=`camp01-${'9'.repeat(32)}`; if(mutation==='cross-run parentRunId')value.parentRunId=`camp01-${'9'.repeat(32)}`; if(mutation==='unsorted repairRowId')value.repairs=[{...value.repairs[0],repairRowId:`proof-02-repair-${'b'.repeat(64)}`},value.repairs[0]]; if(mutation==='duplicate repairRowId')value.repairs=[value.repairs[0],value.repairs[0]]; if(mutation==='tuple17 length drift')value.repairs[0].tuple17.pop(); if(mutation==='missing repair provenance')context.registryContext.provenance=context.registryContext.provenance.filter(({sourceKind}:{sourceKind:string})=>sourceKind!=='repair-receipt'); if(mutation==='missing cleanup provenance')context.registryContext.provenance=context.registryContext.provenance.filter(({sourceKind}:{sourceKind:string})=>sourceKind!=='cleanup-receipt'); const result=invoke({action:'validateArtifact',args:[value,context]}); expect(result.ok).toBe(false); expect(result.error).toContain(message);});

  // prettier-ignore
  it.each([
    ['empty observation set', [], 'empty PROOF-02 observations'],
    ['unknown observation field', [{ id: 'anchor-a', status: 'failed', knownFailureCode: null, extra: true }], 'PROOF-02 observation input fields drift'],
    ['blank observation id', [{ id: '', status: 'failed', knownFailureCode: null }], 'invalid observation id'],
    ['status outside the closed vocabulary', [{ id: 'anchor-a', status: 'skipped', knownFailureCode: null }], 'invalid observation status'],
    ['known failure code outside the closed vocabulary', [{ id: 'anchor-a', status: 'failed', knownFailureCode: 'unlisted-code' }], 'invalid known failure'],
  ])('rejects PROOF-02 %s', (_name, observations, message) => {
    expect(invoke({ action: 'normalizeProof02Observations', args: [observations] })).toMatchObject({ ok: false, error: `CAMP01_RECEIPT_INVALID: ${message}` });
  });

  it('requires a triage disposition for a missing PROOF-02 observation', () => {
    // prettier-ignore
    const normalized = normalizeObservations([{ id: 'anchor-a', status: 'passed', knownFailureCode: null }, { id: 'anchor-b', status: 'missing', knownFailureCode: 'save-conflict-timing' }]);
    // prettier-ignore
    const dispositions = [triageDisposition(normalized[1].failureFingerprint, { severity: 'low', outcome: 'lower-severity', repairRowId: null })];
    expect(
      invoke({
        action: 'validateProof02Triage',
        args: [dispositions, normalized],
      }),
    ).toMatchObject({ ok: true, value: true });
    expect(
      invoke({ action: 'validateProof02Triage', args: [[], normalized] }),
    ).toMatchObject({
      ok: false,
      error: 'CAMP01_RECEIPT_INVALID: triage observation set drift',
    });
  });

  // prettier-ignore
  it.each([
    ['repair-required without a repair row', { repairRowId: null }, 'triage disposition drift'],
    ['a repair row on a non-repair outcome', { severity: 'low', outcome: 'lower-severity' }, 'triage disposition drift'],
    ['external-blocker without a blocker ref', { outcome: 'external-blocker', repairRowId: null }, 'triage disposition drift'],
    ['a blocker ref on a non-blocked outcome', { blockerRef: `ref-${'6'.repeat(64)}` }, 'triage disposition drift'],
    ['an unshaped resolution ref', { resolutionRef: 'ref-not-a-digest' }, 'triage disposition drift'],
    ['an unshaped audit anchor', { auditAnchor: `ref-${'7'.repeat(63)}` }, 'triage disposition drift'],
    ['an unshaped blocker ref', { outcome: 'external-blocker', repairRowId: null, blockerRef: 'ref-short' }, 'triage disposition drift'],
    ['a forged failure fingerprint', { failureFingerprint: `sha256:${'b'.repeat(64)}` }, 'triage observation identity drift'],
    ['a foreign observation id', { observationId: 'anchor-z' }, 'triage observation identity drift'],
    ['a severity outside the closed vocabulary', { severity: 'blocker' }, 'triage observation identity drift'],
    ['a zero backlog rank', { backlogRank: 0 }, 'triage observation identity drift'],
  ])('rejects a triage disposition with %s', (_name, overrides, message) => {
    const normalized = normalizeObservations([{ id: 'anchor-a', status: 'passed', knownFailureCode: null }, { id: 'anchor-b', status: 'failed', knownFailureCode: 'guest-badge-timing' }]);
    const accepted = [triageDisposition(normalized[1].failureFingerprint)];
    expect(invoke({ action: 'validateProof02Triage', args: [accepted, normalized] })).toMatchObject({ ok: true, value: true });
    const drifted = [triageDisposition(normalized[1].failureFingerprint, overrides)];
    expect(invoke({ action: 'validateProof02Triage', args: [drifted, normalized] })).toMatchObject({ ok: false, error: `CAMP01_RECEIPT_INVALID: ${message}` });
  });

  // prettier-ignore
  it('publishes a public-valid repair-required triage disposition bound to a registered repair source', () => { const result=invokePublic(triageFixture({severity:'major',outcome:'repair-required',repairRowId:`proof-02-repair-${'a'.repeat(64)}`})); expect(result).toMatchObject({status:0,stdout:'CAMP01 receipt valid\n',stderr:''}); });

  // prettier-ignore
  it.each([
    ['emptied dispositions',(value:Record<string,unknown>)=>{value.dispositions=[];},'triage observation set drift'],
    ['an unregistered resolution ref',(value:any)=>{value.dispositions[0].resolutionRef=`ref-${'9'.repeat(64)}`;},'ref registry membership drift'],
    ['an unregistered audit anchor',(value:any)=>{value.dispositions[0].auditAnchor=`ref-${'9'.repeat(64)}`;},'ref registry membership drift'],
    ['a foreign reproduction receipt',(value:Record<string,unknown>)=>{value.reproductionReceiptId=`receipt-${'9'.repeat(16)}`;},'triage provenance drift'],
    ['a foreign audit tuple',(value:Record<string,unknown>)=>{value.auditTupleId=`tuple-${'9'.repeat(16)}`;},'triage provenance drift'],
  ])('rejects published proof-02-triage with %s',(_name,mutate,message)=>{const fixture=triageFixture();mutateTriage(fixture,mutate);const result=invokePublic(fixture);expect(result.status).toBe(1);expect(result.stderr).toContain(`CAMP01_RECEIPT_INVALID: ${message}`);});

  // prettier-ignore
  it('rejects a genuine artifact republished at another allowlisted artifact path', () => { const fixture=triageFixture(), {runId}=JSON.parse(fs.readFileSync(path.join(fixture.finalDirectory,'command-result.json'),'utf8')) as {runId:string}; mutateTriage(fixture,()=>({schema:'camp01-wave-result/v1',wave:'proof-02-triage',runId,status:'passed',assertions:{'auditProvenanceValid===true':true,'observationSetMatched===true':true,'outcomeFieldsValid===true':true}})); const result=invokePublic(fixture); expect(result.status).toBe(1); expect(result.stderr).toContain('CAMP01_RECEIPT_INVALID: artifact path schema drift'); });

  // prettier-ignore
  it('publishes one declaration-verified dynamic repair row through the public validator', () => { const result=invokePublic(repairFixture()); expect(result).toMatchObject({status:0,stdout:'CAMP01 receipt valid\n',stderr:''}); });

  // prettier-ignore
  it('rejects unknown, tampered, grammar-drifted, or fixed-collision repair rows', () => { const fixture=repairFixture(), tamperedContext=JSON.parse(JSON.stringify(fixture.context)), tamperedDeclaration=(tamperedContext.repairDeclaration as {row:{canonicalArgvDigest:string}}); tamperedDeclaration.row.canonicalArgvDigest='0'.repeat(64); expect(invokePublic(fixture,tamperedContext).status).toBe(1); const grammar=JSON.parse(JSON.stringify(fixture.declaration)) as {row:{runRootTemplate:string}}; grammar.row.runRootTemplate='.sisyphus/evidence/playtest/proof_02_repair-<sha>'; for(const args of [['proof-02-repair-unknown',null,null],[fixture.wave,grammar,fixture.source],['camp-proof',fixture.declaration,fixture.source]]) expect(invoke({action:'resolveReceiptRow',args}).ok).toBe(false); });

  // prettier-ignore
  it('keeps resolved repair rows immutable without mutating WAVE_CONTRACTS', () => { const fixture=repairFixture(); expect(invoke({action:'repair-row-mutation',value:{wave:fixture.wave,declaration:fixture.declaration,source:fixture.source}})).toMatchObject({ok:true,value:{wave:fixture.wave,frozen:true,fixedUnchanged:true}}); });

  it('derives observed ids from the reopened report and rejects caller ids', () => {
    const root = fs.mkdtempSync(
      path.join(os.tmpdir(), 'camp-proof4c1-writer-'),
    );
    const reproduction = [
      {
        id: proofAnchors[0],
        status: 'passed',
        failureFingerprint: null,
        knownFailureCode: 'development-mime-diagnostic',
      },
      {
        id: proofAnchors[1],
        status: 'failed',
        failureFingerprint: null,
        knownFailureCode: 'guest-badge-timing',
      },
      {
        id: proofAnchors[2],
        status: 'missing',
        failureFingerprint: null,
        knownFailureCode: 'save-conflict-timing',
      },
      {
        id: 'e2e/campaign-customizer-handoff.spec.ts::campaign customizer handoff @campaign @customizer::unexpected failure',
        status: 'failed',
        failureFingerprint: null,
        knownFailureCode: null,
      },
    ].sort((a, b) => a.id.localeCompare(b.id));
    const request = proofRequest(
      path.join(
        root,
        '.sisyphus',
        'evidence',
        'playtest',
        `proof02-reproduction-${sha}`,
      ),
    );
    const written = invoke({
      action: 'write',
      value: request,
      reproduction,
      entropy: '7'.repeat(32),
    });
    expect(written.error).toBeUndefined();
    expect(written.ok).toBe(true);
    const command = JSON.parse(
      fs.readFileSync(
        path.join(
          (written.value as { finalDirectory: string }).finalDirectory,
          'command-result.json',
        ),
        'utf8',
      ),
    ) as { observedTestIds: string[] };
    expect(command.observedTestIds).toEqual(
      reproduction.map(({ id }) => id).sort(),
    );
    const rejected = invoke({
      action: 'write',
      value: proofRequest(
        path.join(
          root,
          'second',
          '.sisyphus',
          'evidence',
          'playtest',
          `proof02-reproduction-${sha}`,
        ),
      ),
      reproduction,
      callerObservedTestIds: ['caller-selected-id'],
      entropy: '8'.repeat(32),
    });
    expect(rejected).toMatchObject({
      ok: false,
      error: 'CAMP01_WRITER_INVALID: caller observed ids rejected',
    });
  });

  it('issues exactly the three fixed H child labels with distinct identities', () => {
    const result = invoke({
      action: 'identities',
      value: `camp01-${'8'.repeat(32)}`,
      entropy: '9'.repeat(64),
    });
    expect(result.ok).toBe(true);
    expect(Object.keys(result.value as object)).toEqual([
      'custom-save-reload',
      'campaign-mech-bay-readiness',
      'canonical-combat-post-battle',
    ]);
    // prettier-ignore
    const identities=Object.values(result.value as Record<string,Record<string,string>>), identityShape={roles:identities.every((entry)=>Object.keys(entry).join(',')==='witnessId,executionId,contextId'),count:new Set(identities.flatMap((entry)=>Object.values(entry))).size};
    expect(identityShape).toEqual({ roles: true, count: 9 });
  });

  it('maps all six H commands to the execution id in the writer-issued witness map', () => {
    const result = invoke({
      action: 'h-command-identities',
      value: `camp01-${'8'.repeat(32)}`,
    });
    expect(result.ok).toBe(true);
    const commands = result.value as Array<{
      witnessLabel: string;
      invocationId: string;
      executionId: string;
      expectedExecutionId: string;
    }>;
    expect(commands.map(({ witnessLabel }) => witnessLabel)).toEqual([
      'campaign-mech-bay-readiness',
      'custom-save-reload',
      'canonical-combat-post-battle',
      'custom-save-reload',
      'campaign-mech-bay-readiness',
      'canonical-combat-post-battle',
    ]);
    expect(
      commands.every(
        ({ executionId, expectedExecutionId }) =>
          executionId === expectedExecutionId,
      ),
    ).toBe(true);
  });
});
