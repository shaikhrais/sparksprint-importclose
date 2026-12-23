// W11 fixture-only rehearsal. This state machine is not actual customer consent, an identity provider,
// or authorization to access external data. Real admissions deliberately fail closed.
import {SCHEMAS,validCell,type Dataset} from './contract.ts';
const FIXTURES={
 exception:{tenant:'TENANT-DEMO-A',admin:'admin-a',customer:'customer-a'},
 clean:{tenant:'TENANT-DEMO-B',admin:'admin-b',customer:'customer-b'}
} as const;
export type FixtureName=keyof typeof FIXTURES;
const DATASETS=Object.keys(SCHEMAS).sort() as Dataset[];
export const PILOT_DATE='2026-12-23';
type Phase='planned'|'scope_reviewed'|'mock_authorized'|'staged'|'promoted'|'reconciled'|'reviewed'|'accepted'|'closed'|'revoked';
type Actor='mock_importer'|'fixture_admin'|'fixture_reviewer';
type Scope={tenant:string,fixture:FixtureName,datasets:Dataset[],period_start:string,period_end:string,mode:'read_only_bundled_fixture'};
type Event={phase:Phase,actor:Actor,at:string,detail:string};
type Counts={staged:number,promoted:number,groups:number,layers:number,candidates:number,reviewed:number,expected_candidates:number,manifest_verified:boolean,source_lineage_verified:boolean,expected_cost_matched:boolean,tenant_isolation_verified:boolean};
export type PilotSummary={fixture_only:true,real_customer_admitted:false,scope:Scope,phase:Phase,expires_on:string|null,events:Event[],counts:Counts,notice:string};
const signature=(s:Scope)=>JSON.stringify([s.tenant,s.fixture,[...s.datasets].sort(),s.period_start,s.period_end,s.mode]);
const exactDate=(s:string)=>typeof s==='string'&&validCell('date',s);
const freshCounts=():Counts=>({staged:0,promoted:0,groups:0,layers:0,candidates:0,reviewed:0,expected_candidates:0,manifest_verified:false,source_lineage_verified:false,expected_cost_matched:false,tenant_isolation_verified:false});
export function realPilotAdmission(){return {allowed:false,reason:'PRODUCTION_GATES_AND_ACTUAL_CUSTOMER_AUTHORIZATION_REQUIRED',notice:'A synthetic consent event cannot enable real records, external access, payment, or customs filing.'} as const}
export function createPilotRehearsal(fixture:FixtureName){
 if(!Object.hasOwn(FIXTURES,fixture))throw Error('Unknown bundled fixture');
 const scope:Scope={tenant:FIXTURES[fixture].tenant,fixture,datasets:[...DATASETS],period_start:'2026-11-01',period_end:'2026-11-30',mode:'read_only_bundled_fixture'};
 let phase:Phase='planned',expires_on:string|null=null,events:Event[]=[],counts=freshCounts();
 const record=(next:Phase,actor:Actor,at:string,detail:string)=>{phase=next;events.push({phase:next,actor,at,detail})};
 const checkTime=(at:string)=>{
  if(!exactDate(at)||events.length&&at<events[events.length-1].at)throw Error('Invalid rehearsal event date');
  if(phase==='revoked'||phase==='closed')throw Error('Pilot closed or revoked');
 };
 const requirePhase=(expected:Phase,actor:Actor,expectedActor:Actor,at:string,authorized=true)=>{
  checkTime(at);if(phase!==expected||actor!==expectedActor)throw Error('Invalid rehearsal phase or actor');
  if(authorized&&(!expires_on||at>expires_on))throw Error('Mock authorization absent or expired');
 };
 const allowedScope=(proposed:Scope)=>{
  if(!proposed||Object.keys(proposed).sort().join(',')!==Object.keys(scope).sort().join(',')||!Array.isArray(proposed.datasets)||signature(proposed)!==signature(scope))throw Error('Fixture scope mismatch');
 };
 const snapshot=():PilotSummary=>structuredClone({fixture_only:true,real_customer_admitted:false,scope,phase,expires_on,events,counts,notice:'Mock records and workflow evidence only; never actual consent or an offer to process client data.'});
 return {
  snapshot,
  reviewScope(actor:Actor,proposed:Scope,at:string){requirePhase('planned',actor,'fixture_admin',at,false);allowedScope(proposed);record('scope_reviewed',actor,at,'Exact bundled fixture scope reviewed; no external sources.')},
  authorize(actor:Actor,proposed:Scope,at:string,expiry:string){requirePhase('scope_reviewed',actor,'mock_importer',at,false);allowedScope(proposed);if(!exactDate(expiry)||expiry<at)throw Error('Invalid mock expiry');expires_on=expiry;record('mock_authorized',actor,at,'Mock importer approval for the exact fixture, dates and dataset list only.')},
  stage(actor:Actor,proposed:Scope,at:string,evidence:{staged:number,manifest_verified:boolean}){requirePhase('mock_authorized',actor,'fixture_admin',at);allowedScope(proposed);if(evidence.staged!==DATASETS.length||evidence.manifest_verified!==true)throw Error('Incomplete staged fixture manifest');counts={...counts,staged:evidence.staged,manifest_verified:evidence.manifest_verified};record('staged',actor,at,'Bundled CSV manifest and count verified.')},
  promote(actor:Actor,proposed:Scope,at:string,evidence:{promoted:number,source_lineage_verified:boolean}){requirePhase('staged',actor,'fixture_admin',at);allowedScope(proposed);if(evidence.promoted!==DATASETS.length||evidence.source_lineage_verified!==true)throw Error('Incomplete promotion evidence');counts={...counts,promoted:evidence.promoted,source_lineage_verified:evidence.source_lineage_verified};record('promoted',actor,at,'Approved mapping and source lineage checked.')},
  reconcile(actor:Actor,proposed:Scope,at:string,evidence:{groups:number,layers:number,candidates:number,expected_candidates:number,expected_cost_matched:boolean}){
   requirePhase('promoted',actor,'fixture_admin',at);allowedScope(proposed);
   if(evidence.groups!==4||evidence.layers!==10||!Number.isSafeInteger(evidence.candidates)||evidence.candidates<0||!Number.isSafeInteger(evidence.expected_candidates)||evidence.expected_candidates<0)throw Error('Invalid report evidence');
   counts={...counts,groups:evidence.groups,layers:evidence.layers,candidates:evidence.candidates,expected_candidates:evidence.expected_candidates,expected_cost_matched:evidence.expected_cost_matched===true};record('reconciled',actor,at,'Four report groups and ten coverage layers available; candidates remain unverified.')
  },
  review(actor:Actor,proposed:Scope,at:string,evidence:{reviewed:number,tenant_isolation_verified:boolean}){requirePhase('reconciled',actor,'fixture_reviewer',at);allowedScope(proposed);if(evidence.reviewed!==counts.candidates||evidence.tenant_isolation_verified!==true)throw Error('Incomplete review or isolation evidence');counts={...counts,reviewed:evidence.reviewed,tenant_isolation_verified:evidence.tenant_isolation_verified};record('reviewed',actor,at,'Every candidate annotated for fixture review; no claim or external action.')},
  accept(actor:Actor,proposed:Scope,at:string){requirePhase('reviewed',actor,'mock_importer',at);allowedScope(proposed);const expected=fixture==='exception'?9:0;if(counts.expected_candidates!==expected||counts.candidates!==expected||!counts.expected_cost_matched)throw Error('Independent fixture acceptance failed');record('accepted',actor,at,'Mock acceptance of expected fixture results only.')},
  close(actor:Actor,at:string){requirePhase('accepted',actor,'fixture_admin',at,false);record('closed',actor,at,'Rehearsal complete; temporary server and storage must close.')},
  revoke(actor:Actor,at:string){checkTime(at);if(actor!=='mock_importer')throw Error('Mock importer required');record('revoked',actor,at,'Mock authorization withdrawn; no further processing.')},
  checkBeforeOperation(actor:Actor,proposed:Scope,expected:Phase,at:string){requirePhase(expected,actor,'fixture_admin',at);allowedScope(proposed);if(!['mock_authorized','staged','promoted'].includes(expected))throw Error('Not a processing phase')},
  personas:()=>({...FIXTURES[fixture]})
 };
}
