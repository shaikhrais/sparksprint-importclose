// Public static fixture replay only. It cannot reach a live network or persist any records.
export function createPreviewReplay(payload){
 const phases={a:3,b:3};let persona=null;
 const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
 const deny=(error,status=403)=>reply({error},status);
 const own=(o,k)=>Object.hasOwn(o,k);
 const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>own(o,k));
 return async function replay(path,options={}){
  const method=(options.method||'GET').toUpperCase();
  if(typeof path!=='string'||!path.startsWith('/'))return deny('External requests are disabled',404);
  let body={};if(method==='POST'){try{body=JSON.parse(options.body??'{}')}catch{return deny('Invalid sample request',400)}}
  if(path==='/api/session'&&method==='POST'){
   if(!exact(body,['persona'])||!['admin-a','admin-b','customer-a','customer-b'].includes(body.persona))return deny('Unknown sample workspace',400);
   persona=body.persona;return reply({ok:true});
  }
  if(path==='/api/logout'&&method==='POST'){if(!exact(body,[]))return deny('Invalid sample request',400);persona=null;return reply({ok:true})}
  if(!persona)return deny('Open a sample workspace',401);
  const tenant=persona.slice(-1),role=persona.split('-')[0],phase=phases[tenant];
  if(path==='/preview/integrations'&&method==='GET')return reply(payload.integrations[tenant]);
  if(path==='/preview/scans'&&method==='GET')return role==='admin'?reply(payload.scans?.[tenant]??[]):deny('Sample admin only');
  if(path==='/preview/sources'&&method==='GET')return role==='admin'?reply(payload.sourceRows[tenant]):deny('Sample admin only');
  if(path==='/preview/reset'&&method==='POST'){
   if(role!=='admin')return deny('Sample admin only');
   if(!exact(body,[]))return deny('Invalid sample request',400);
   phases[tenant]=0;return reply({ok:true});
  }
  const action={'/api/stage':1,'/api/promote':2,'/api/reconcile':3}[path];
  if(method==='POST'&&action){
   if(role!=='admin')return deny('Sample admin only');
   if(action===3?(!exact(body,['as_of'])||body.as_of!==payload.asOf):!exact(body,[]))return deny('Only the recorded sample input is accepted',400);
   if(phase<action-1)return deny('Complete the preceding sample step first',409);
   if(phase<action)phases[tenant]=action;
   const result=structuredClone(payload.actions[tenant][path]);if(phase>=action){if(action===2)result.duplicate=true;if(action===3)result.reused=true}return reply(result);
  }
  if(method!=='GET')return deny('Hosted sample replay - this action is not supported');
  const captured=payload.phases[tenant][phase][role];
  return own(captured,path)?reply(captured[path]):deny('Not captured in the current sample step',404);
 }
}
