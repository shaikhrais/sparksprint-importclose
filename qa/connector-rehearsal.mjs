import {runConnectorRehearsal} from '../src/connector-rehearsal.ts';
if(process.argv.length>2)throw Error('Usage: npm run connector:rehearsal');
console.log(JSON.stringify(runConnectorRehearsal(),null,2));
