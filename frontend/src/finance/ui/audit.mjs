// Guard the UI contract without introducing another build dependency.
import {readFileSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
function files(dir){return readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(path.join(dir,e.name)):[path.join(dir,e.name)]);}
const sources=files(root).filter(p=>/\.(css|tsx)$/.test(p));
const defs=new Set(),used=new Set(),problems=[];
for(const p of sources){const s=readFileSync(p,'utf8');for(const m of s.matchAll(/(--[\w-]+)\s*:/g))defs.add(m[1]);for(const m of s.matchAll(/var\((--[\w-]+)(?=[,)])/g))used.add(m[1]);
 if(p.endsWith('tokens.css')||p.endsWith('fonts.css'))continue;
 const clean=s.replace(/\/\*[\s\S]*?\*\//g,'');
 if(/#[0-9a-f]{3,8}\b|\brgba?\(/i.test(clean))problems.push(`${path.relative(root,p)}: raw color`);
 if(/(?:font-size|font-weight|letter-spacing|line-height)\s*:\s*-?[\d.]+(?:px|rem|em)\b/.test(clean))problems.push(`${path.relative(root,p)}: raw typography`);
 if(/(?:padding(?:-[\w]+)?|margin(?:-[\w]+)?|(?:row-|column-)?gap)\s*:[^;{}]*\d(?:px|rem|em)\b/.test(clean))problems.push(`${path.relative(root,p)}: raw spacing`);
 if(p.endsWith('.tsx')&&!p.includes(path.sep+'ui'+path.sep)&&/<(?:button|input|h[1-3])(?:\s|>)/.test(clean))problems.push(`${path.relative(root,p)}: bypasses shared primitive`);
}
for(const name of used)if(!defs.has(name)&&!name.startsWith('--radix-'))problems.push(`Undefined token: ${name}`);
if(problems.length){console.error(problems.join('\n'));process.exit(1);}
console.log(`UI contract passed: ${sources.length} files, ${defs.size} tokens; no raw colors, typography sizes or spacing, no undefined tokens.`);
