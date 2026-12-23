// Deterministic small uncompressed ZIP. Fixed safe filenames, no paths, no dependency or external transfer.
function crc32(bytes:Buffer){
 let crc=0xffffffff;for(const b of bytes){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^(crc&1?0xedb88320:0)}return (crc^0xffffffff)>>>0;
}
export function storedZip(entries:readonly (readonly [string,Buffer])[]){
 const local:Buffer[]=[],central:Buffer[]=[],names=new Set<string>();let offset=0,centralSize=0;
 if(!entries.length||entries.length>16)throw Error('ZIP entry limit');
 for(const [name,data] of entries){
  if(!/^[a-z0-9][a-z0-9_.-]{0,63}$/.test(name)||names.has(name)||data.length>2*1024*1024||offset+data.length>4*1024*1024)throw Error('ZIP size or entry name invalid');
  names.add(name);const filename=Buffer.from(name),crc=crc32(data);
  const h=Buffer.alloc(30);h.writeUInt32LE(0x04034b50,0);h.writeUInt16LE(20,4);h.writeUInt16LE(33,12);h.writeUInt32LE(crc,14);h.writeUInt32LE(data.length,18);h.writeUInt32LE(data.length,22);h.writeUInt16LE(filename.length,26);
  const c=Buffer.alloc(46);c.writeUInt32LE(0x02014b50,0);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(33,14);c.writeUInt32LE(crc,16);c.writeUInt32LE(data.length,20);c.writeUInt32LE(data.length,24);c.writeUInt16LE(filename.length,28);c.writeUInt32LE(offset,42);
  local.push(h,filename,data);central.push(c,filename);offset+=h.length+filename.length+data.length;centralSize+=c.length+filename.length;
 }
 const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(centralSize,12);end.writeUInt32LE(offset,16);
 return Buffer.concat([...local,...central,end]);
}
