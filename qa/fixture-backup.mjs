// Operator-local synthetic backup command. No HTTP, no overwrite, no external source.
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {backupFixtureDatabase,openFixtureDatabase,restoreFixtureDatabase} from '../src/fixture-storage.ts';
const [action,source,destination,...rest]=process.argv.slice(2);
if(!['backup','restore'].includes(action)||!source||!destination||rest.length)throw Error('Usage: node qa/fixture-backup.mjs backup|restore SOURCE_DIR NEW_DESTINATION_DIR');
if(process.env.NODE_ENV==='production')throw Error('Synthetic only');
if(action==='backup'){if(!existsSync(join(source,'portal.sqlite')))throw Error('Existing fixture storage required');const db=openFixtureDatabase(source);try{console.log('Verified synthetic backup SHA-256: '+await backupFixtureDatabase(db,destination))}finally{db.close()}}
else console.log('Verified synthetic restore SHA-256: '+restoreFixtureDatabase(source,destination));
