import {build} from 'esbuild';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const here = new URL('./',import.meta.url);
await mkdir(new URL('dist/',here),{recursive:true});
for(const [entry, templateName, output] of [
  ['src/app.js', 'template.html', 'index.html'],
  ['src/arena-display.js', 'arena.html', 'arena.html'],
]) {
  const bundle = await build({absWorkingDir:fileURLToPath(here),entryPoints:[entry],bundle:true,minify:true,format:'iife',write:false,legalComments:'inline'});
  const template = await readFile(new URL(templateName,here),'utf8');
  const js = bundle.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
  await writeFile(new URL('dist/'+output,here),template.replace('/*BUNDLE*/',()=>js));
}
