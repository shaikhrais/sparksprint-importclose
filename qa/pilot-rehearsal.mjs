import {runPilotRehearsal} from '../src/pilot-rehearsal.ts';
import {realPilotAdmission} from '../src/pilot.ts';
if(process.argv.length>3||process.argv[2]&&!['exception','clean','both'].includes(process.argv[2]))throw Error('Usage: npm run pilot:rehearsal -- exception|clean|both');
const results=[];
for(const name of process.argv[2]&&process.argv[2]!=='both'?[process.argv[2]]:['exception','clean'])results.push(await runPilotRehearsal(name));
console.log(JSON.stringify({mode:'SYNTHETIC_REHEARSAL_ONLY',results,real_admission:realPilotAdmission()},null,2));
