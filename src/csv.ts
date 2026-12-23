// Bounded RFC-4180-style CSV staging. It performs neither OCR nor spreadsheet evaluation.
// Local synthetic QA only. Production: approved scanner, file storage and parser review required.
export const LIMITS={bytes:262144,rows:1000,columns:80,cellChars:4096,headerChars:128} as const;
export class CsvError extends Error{
 code:string;
 constructor(code:string){super(code);this.name='CsvError';this.code=code}
}
export type ParsedCsv={headers:string[],rows:string[][],formulaCounts:number[],potentialFormulaCount:number};
const fail=(code:string):never=>{throw new CsvError(code)};
function formula(v:string):boolean {
 // Signed plain numerics are valid monetary values; formula-like strings remain flagged text.
 const s=v.trimStart();
 return /^[=+@-]/.test(s)&&!/^[-+]?\d+(?:\.\d+)?$/.test(s);
}
export function parseCsv(bytes:Uint8Array):ParsedCsv{
 if(bytes.byteLength===0||bytes.byteLength>LIMITS.bytes)fail('SIZE_LIMIT');
 let input:string;try{input=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{fail('INVALID_UTF8')}
 if(input!.startsWith('%PDF-')||input!.startsWith('PK\x03\x04'))fail('UNSUPPORTED_SIGNATURE');
 if(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(input!))fail('BINARY_OR_CONTROL');
 const records:string[][]=[];let row:string[]=[],cell='',mode:'start'|'plain'|'quote'|'after'='start';let recordOpen=false;
 const append=(v:string)=>{cell+=v;if(cell.length>LIMITS.cellChars)fail('CELL_LIMIT')};
 const field=()=>{row.push(cell);if(row.length>LIMITS.columns)fail('COLUMN_LIMIT');cell='';mode='start'};
 const record=()=>{field();records.push(row);if(records.length>LIMITS.rows+1)fail('ROW_LIMIT');row=[];recordOpen=false};
 for(let i=0;i<input!.length;i++){
  const c=input![i];
  if(mode==='quote'){
   if(c==='"'){if(input![i+1]==='"'){append('"');i++}else mode='after'}
   else append(c);recordOpen=true;continue;
  }
  if(c==='\r'||c==='\n'){
   if(c==='\r'&&input![i+1]==='\n')i++;
   record();continue;
  }
  if(c===','){field();recordOpen=true;continue}
  if(c==='"'){
   if(mode!=='start')fail('BAD_QUOTE');
   mode='quote';recordOpen=true;continue;
  }
  if(mode==='after')fail('BAD_QUOTE');
  mode='plain';append(c);recordOpen=true;
 }
 if(mode==='quote')fail('UNTERMINATED_QUOTE');
 if(recordOpen||row.length>0||cell.length>0)record();
 if(records.length<2)fail('MISSING_DATA');
 const headers=records.shift()!.map(v=>v.trim());
 if(headers.some(h=>!h||h.length>LIMITS.headerChars||/[\r\n\t]/.test(h)||formula(h)))fail('INVALID_HEADER');
 if(new Set(headers.map(h=>h.toLowerCase())).size!==headers.length)fail('DUPLICATE_HEADER');
 const formulaCounts:number[]=[];
 for(const r of records){if(r.length!==headers.length)fail('ROW_WIDTH');if(r.every(v=>v===''))fail('EMPTY_ROW');formulaCounts.push(r.filter(formula).length)}
 return {headers,rows:records,formulaCounts,potentialFormulaCount:formulaCounts.reduce((a,b)=>a+b,0)};
}
