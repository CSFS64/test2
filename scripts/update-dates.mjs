import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
const files=readdirSync(new URL('../data/',import.meta.url));
const dates=files.map(f=>/^frontline-(\d{4}-\d{2}-\d{2})\.json$/.exec(f)?.[1]).filter(Boolean).sort();
const path=new URL('../data/available-dates.json',import.meta.url);
const contents=JSON.stringify(dates,null,2)+'\n';
if(process.argv.includes('--check')){if(readFileSync(path,'utf8')!==contents){console.error('Date index stale: npm run update:dates');process.exit(1)}}else writeFileSync(path,contents);
