// W09.D: private fictional service scope and manually drafted quote. No live prices, payment, consent or provider calls.
import type {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {transaction} from './transaction.ts';
const scopeActors={'TENANT-DEMO-A':{admin:'PORTAL_ADMIN_A',customer:'ALICE'},'TENANT-DEMO-B':{admin:'PORTAL_ADMIN_B',customer:'BOB'}} as const;
export const PILOT_SERVICES=[
 ['suppliers',8,4],['purchase',12,5],['documents',15,7],['logistics',10,4],['customs',10,6],
 ['warehouse',12,5],['quality',8,4],['finance',18,8],['cost',15,7],['audit',8,4]
] as const;
const actions=['request','draft_quote','acknowledge','withdraw'] as const;
type Action=typeof actions[number];
type Role='admin'|'customer';
type Obj=Record<string,unknown>;
type State='requested'|'quote_drafted'|'receipt_acknowledged'|'withdrawn';
type Snapshot={version:number,state:State,scope:Obj,quote:Obj|null,created_ms:number};
type Event={tenant_id:string,version:number,request_id:string,action:Action,state:State,actor_id:string,created_ms:number,payload_json:string,scope_json:string,quote_json:string|null};
const fields:Record<Action,string[]>={
 request:['request_id','expected_version','confirm','direction','services','shipments','labour_rate_minor'],
 draft_quote:['request_id','expected_version','confirm','scope_sha256','setup_minor','monthly_minor'],
 acknowledge:['request_id','expected_version','confirm','quote_sha256'],
 withdraw:['request_id','expected_version','confirm','scope_sha256']
};
const exact=(x:unknown,keys:string[]):x is Obj=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const int=(x:unknown,min=0,max=Number.MAX_SAFE_INTEGER):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
const digest=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const hash=(x:unknown)=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const roleFor=(action:Action):Role=>action==='draft_quote'?'admin':'customer';
export class PilotScopeError extends Error{status:number;constructor(status:number,message:string){super(message);this.status=status}}
function fail(status:number,message:string):never{throw new PilotScopeError(status,message)}
function actors(t:string){if(!Object.hasOwn(scopeActors,t))fail(403,'PILOT_SCOPE_DENIED');return scopeActors[t as keyof typeof scopeActors]}
function guard(db:DatabaseSync,t:string,a:string,want?:Role):Role{
 const p=actors(t),role=a===p.admin?'admin':a===p.customer?'customer':null;
 if(!role||want&&want!==role||!db.prepare("SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id JOIN tenants t ON t.id=m.tenant_id WHERE m.tenant_id=? AND m.user_id=? AND m.enabled=1 AND u.enabled=1 AND t.fixture_only=1 AND m.role='customer_admin'").get(t,a))fail(403,'PILOT_SCOPE_DENIED');
 return role;
}
function normalize(action:Action,input:unknown):Obj{
 if(!Object.hasOwn(fields,action)||!exact(input,fields[action])||!uuid(input.request_id)||!int(input.expected_version,0,200)||input.confirm!==true)fail(400,'INVALID_PILOT_SCOPE_REQUEST');
 const base={request_id:input.request_id,expected_version:input.expected_version,confirm:true};
 if(action==='request'){
  if(input.direction!=='import'||!Array.isArray(input.services)||!input.services.length||input.services.length>10||new Set(input.services).size!==input.services.length||input.services.some(id=>!PILOT_SERVICES.some(s=>s[0]===id))||!int(input.shipments,0,10000)||!int(input.labour_rate_minor,0,100000))fail(400,'INVALID_IMPORT_SCOPE');
  return {...base,direction:'import',services:PILOT_SERVICES.filter(s=>(input.services as unknown[]).includes(s[0])).map(s=>s[0]),shipments:input.shipments,labour_rate_minor:input.labour_rate_minor};
 }
 if(action==='draft_quote'){
  if(!digest(input.scope_sha256)||!int(input.setup_minor,0,10000000)||!int(input.monthly_minor,0,10000000))fail(400,'INVALID_SAMPLE_QUOTE');
  return {...base,scope_sha256:input.scope_sha256,setup_minor:input.setup_minor,monthly_minor:input.monthly_minor};
 }
 const key=action==='acknowledge'?'quote_sha256':'scope_sha256';
 if(!digest(input[key]))fail(400,'INVALID_PILOT_SCOPE_DIGEST');return {...base,[key]:input[key]};
}
function plan(p:Obj):Obj{
 const chosen=PILOT_SERVICES.filter(s=>(p.services as unknown[]).includes(s[0]));
 const manual_minutes=8+chosen.reduce((n,s)=>n+s[1],0),assisted_minutes=5+chosen.reduce((n,s)=>n+s[2],0),monthly_minutes=(manual_minutes-assisted_minutes)*Number(p.shipments);
 const data={direction:'import',services:chosen.map(s=>s[0]),shipments:p.shipments,labour_rate_minor:p.labour_rate_minor,currency:'CAD',manual_minutes,assisted_minutes,monthly_minutes,illustrative_labour_value_minor:Math.floor((monthly_minutes*Number(p.labour_rate_minor)+30)/60)};
 return {...data,scope_sha256:hash(data)};
}
function quote(p:Obj,scope:Obj):Obj{
 const data={scope_sha256:scope.scope_sha256,currency:'CAD',setup_minor:p.setup_minor,monthly_minor:p.monthly_minor,fixture_only:true,commercial_commitment:false};
 return {...data,quote_sha256:hash(data)};
}
function transition(action:Action,p:Obj,previous:Snapshot|undefined,now:number):Snapshot{
 if(p.expected_version!==(previous?.version??0))fail(409,'STALE_PILOT_SCOPE');
 if(!int(now)||now<(previous?.created_ms??0))fail(409,'PILOT_SCOPE_CLOCK_REVERSED');
 const version=(previous?.version??0)+1;if(version>200)fail(409,'PILOT_SCOPE_HISTORY_LIMIT');
 if(action==='request'){
  if(previous&&!['withdrawn','receipt_acknowledged'].includes(previous.state))fail(409,'PILOT_SCOPE_ALREADY_OPEN');
  return {version,state:'requested',scope:plan(p),quote:null,created_ms:now};
 }
 if(!previous)fail(409,'PILOT_SCOPE_REQUIRED');
 if(action==='draft_quote'){
  if(previous.state!=='requested'||p.scope_sha256!==previous.scope.scope_sha256)fail(409,'STALE_PILOT_SCOPE');
  return {version,state:'quote_drafted',scope:previous.scope,quote:quote(p,previous.scope),created_ms:now};
 }
 if(action==='acknowledge'){
  if(previous.state!=='quote_drafted'||p.quote_sha256!==previous.quote?.quote_sha256)fail(409,'STALE_SAMPLE_QUOTE');
  return {version,state:'receipt_acknowledged',scope:previous.scope,quote:previous.quote,created_ms:now};
 }
 if(previous.state==='withdrawn'||p.scope_sha256!==previous.scope.scope_sha256)fail(409,'STALE_PILOT_SCOPE');
 return {version,state:'withdrawn',scope:previous.scope,quote:previous.quote,created_ms:now};
}
function history(db:DatabaseSync,t:string){return db.prepare('SELECT * FROM pilot_scope_events WHERE tenant_id=? ORDER BY version').all(t) as unknown as Event[]}
function read(db:DatabaseSync,t:string){
 let previous:Snapshot|undefined;const events=history(db,t),p=actors(t);
 if(events.length>200)fail(422,'PILOT_SCOPE_INTEGRITY');
 const seen=new Set<string>();
 for(const e of events){
  try{
   if(e.tenant_id!==t||!actions.includes(e.action)||!uuid(e.request_id)||seen.has(e.request_id)||e.actor_id!==p[roleFor(e.action)]||e.version!==(previous?.version??0)+1)throw Error();
   const payload=normalize(e.action,JSON.parse(e.payload_json));
   if(payload.request_id!==e.request_id||JSON.stringify(payload)!==e.payload_json)throw Error();
   const next=transition(e.action,payload,previous,e.created_ms);
   if(next.state!==e.state||JSON.stringify(next.scope)!==e.scope_json||(next.quote===null?null:JSON.stringify(next.quote))!==e.quote_json)throw Error();
   previous=next;seen.add(e.request_id);
  }catch{fail(422,'PILOT_SCOPE_INTEGRITY')}
 }
 return {events,previous};
}
function viewOf(db:DatabaseSync,t:string,role:Role,duplicate=false){
 const {events,previous}=read(db,t);
 return {fixture_only:true,live_admission:false,commercial_commitment:false,mode:role,version:previous?.version??0,state:previous?.state??'not_started',scope:previous?.scope??null,quote:previous?.quote??null,history:events.slice(-50).map(e=>({version:e.version,action:e.action,state:e.state,role:roleFor(e.action),created_ms:e.created_ms,scope_sha256:JSON.parse(e.scope_json).scope_sha256,quote_sha256:e.quote_json?JSON.parse(e.quote_json).quote_sha256:null})),...(duplicate?{duplicate:true}:{})};
}
export function createPilotScope(db:DatabaseSync,clock:()=>number=Date.now){
 // Membership and event state share a transaction boundary: a separate SQLite
 // connection cannot commit revocation between the permission read and append/replay.
 function view(t:string,a:string){return transaction(db,()=>viewOf(db,t,guard(db,t,a)))}
 function change(t:string,a:string,action:Action,input:unknown){
  return transaction(db,()=>{
   const role=guard(db,t,a,roleFor(action)),payload=normalize(action,input);
   const {events,previous}=read(db,t),prior=events.find(e=>e.request_id===payload.request_id);
   if(prior){if(prior.action!==action||prior.actor_id!==a||prior.payload_json!==JSON.stringify(payload))fail(409,'PILOT_SCOPE_REQUEST_CONFLICT');return viewOf(db,t,role,true)}
   const next=transition(action,payload,previous,clock());
   db.prepare('INSERT INTO pilot_scope_events VALUES(?,?,?,?,?,?,?,?,?,?)').run(t,next.version,String(payload.request_id),action,next.state,a,next.created_ms,JSON.stringify(payload),JSON.stringify(next.scope),next.quote===null?null:JSON.stringify(next.quote));
   db.prepare('INSERT INTO audit_events(tenant_id,actor_id,operation,target_id,outcome) VALUES(?,?,?,?,?)').run(t,a,'fixture_pilot_scope_'+action,String(next.version),'allowed');
   return viewOf(db,t,role);
  });
 }
 return {view,change};
}
export function validatePilotScopeStorage(db:DatabaseSync){
 if(Number(db.prepare('PRAGMA user_version').get()?.user_version)<15)return;
 for(const r of db.prepare('SELECT DISTINCT tenant_id FROM pilot_scope_events').all())read(db,String(r.tenant_id));
}
