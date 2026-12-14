// Operator-invoked source checkout, not installation or execution.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
const root=fileURLToPath(new URL('../',import.meta.url)),lock=JSON.parse(await fs.readFile(path.join(root,'node_modules/image2project-core/engine/domain/src/i2p_connectors/inventory.json'),'utf8')).connection_lock;
const id=process.argv[2],p=lock.providers.find(x=>x.checkout_id===id&&x.source.type==='github');
if(process.argv.length!==3||!p)throw Error('Choose a registered checkout id: '+lock.providers.filter(x=>x.checkout_id).map(x=>x.checkout_id).join(', '));
if(!/^[a-z0-9-]+$/.test(id)||!/^[-\w.]+\/[-\w.]+$/.test(p.source.repo)||!/^[a-f0-9]{40}$/.test(p.source.reviewed_head))throw Error('invalid lock');
const dir=path.join(root,'third_party','mcp',id,p.source.reviewed_head);
await fs.mkdir(path.dirname(dir),{recursive:true});
if(!(await fs.realpath(path.dirname(dir))).startsWith(path.resolve(root)+path.sep))throw Error('checkout escapes repository');
await fs.mkdir(dir);await fs.mkdir(path.join(dir,'.disabled-hooks'));
const git=args=>execFileSync('git',['-C',dir,'-c','core.hooksPath='+path.join(dir,'.disabled-hooks'),...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
git(['init','--quiet']);git(['remote','add','origin','https://github.com/'+p.source.repo+'.git']);git(['fetch','--no-tags','--depth=1','origin',p.source.reviewed_head]);git(['checkout','--detach','--quiet',p.source.reviewed_head]);
const actual=git(['rev-parse','HEAD']).trim();if(actual!==p.source.reviewed_head)throw Error('revision mismatch');
console.log(JSON.stringify({id,revision:actual,dir,license:p.license,status:'CHECKED_OUT_NOT_ENABLED'},null,2));
