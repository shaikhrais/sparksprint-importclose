import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {validatePacket,SCHEMAS,type Packet} from './contract.ts';
for(const name of ['exception','clean']){
 const dir=new URL('../fixtures/'+name+'/',import.meta.url);
 const p=JSON.parse(readFileSync(new URL('packet.json',dir),'utf8')) as Packet;
 const manifest=JSON.parse(readFileSync(new URL('manifest.json',dir),'utf8'));
 const errors=validatePacket(p); if(errors.length)throw Error(errors.join('\n'));
 if(manifest.tenant_id!==p.tenant_id||manifest.files.length!==Object.keys(SCHEMAS).length)throw Error('manifest incomplete');
 for(const f of manifest.files){
 const raw=readFileSync(new URL(f.filename,dir));
 if(createHash('sha256').update(raw).digest('hex')!==f.sha256)throw Error('hash mismatch '+f.filename);
 if(p.datasets[f.dataset as keyof typeof SCHEMAS].length!==f.row_count)throw Error('row count differs '+f.filename);
 if(f.tenant_id!==p.tenant_id)throw Error('manifest tenant mismatch');
 }
 console.log(name+': '+manifest.files.length+' source hashes verified; contract valid');
}
