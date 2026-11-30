import {readFile,mkdir,writeFile} from 'node:fs/promises';
const file = path => new URL('../'+path,import.meta.url);
const assets = {};
for (const name of ['index.html','manifest.webmanifest','service-worker.js','icon-192.png','icon-512.png','markets.js','account.js','simulation-core.js','simulation.js']) {
  const buffer = await readFile(file('public/'+name));
  assets[name] = name.endsWith('.png') ? buffer.toString('base64') : buffer.toString('utf8');
}
await mkdir(file('dist/server'),{recursive:true});
const sources=await Promise.all(['public/simulation-core.js','worker/paper.js','worker/market.js','worker/index.js'].map(name=>readFile(file(name),'utf8')));
await writeFile(file('dist/server/index.js'),'const assets = '+JSON.stringify(assets)+';\n'+sources.join('\n'));
