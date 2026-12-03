import { join } from 'node:path';
import { homedir } from 'node:os';
import { writeFileSync } from 'node:fs';
import { startWeb } from './web-server';

void startWeb(process.env.CONTINUUM_DATA_DIR ?? join(process.env.APPDATA ?? homedir(),'continuum'),join(__dirname,'renderer')).then(server => {
  if (process.env.CONTINUUM_WEB_LINK) writeFileSync(process.env.CONTINUUM_WEB_LINK,server.url,{flag:'wx'});
  else console.log(server.url);
  for (const signal of ['SIGINT','SIGTERM'] as const) process.once(signal,() => void server.close().finally(() => process.exit()));
}).catch(error => {console.error(error);process.exitCode = 1;});

