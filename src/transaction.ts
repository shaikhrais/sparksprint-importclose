// Local synchronous transaction boundary; nested service calls use savepoints.
import type {DatabaseSync} from 'node:sqlite';
export function transaction<T>(db:DatabaseSync,fn:()=>T):T{
 const nested=db.isTransaction;
 db.exec(nested?'SAVEPOINT ic_service':'BEGIN IMMEDIATE');
 try{const result=fn();db.exec(nested?'RELEASE ic_service':'COMMIT');return result}
 catch(e){if(nested)db.exec('ROLLBACK TO ic_service; RELEASE ic_service');else db.exec('ROLLBACK');throw e}
}
