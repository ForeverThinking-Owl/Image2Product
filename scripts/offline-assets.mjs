// Populate each adapter from locked local build inputs. No install-time fetches.
import {readFile,readdir,mkdir,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
const folder=new URL('../node_modules/',import.meta.url)
const list=dir=>readdir(new URL(dir,folder))
const load=name=>readFile(new URL(name,folder))
const manifest=JSON.parse(await readFile(new URL('../package.json',import.meta.url)))
const resources=new Map()
for(const name of ['@fontsource/noto-sans-sc','pdf-lib','@pdf-lib/fontkit','@napi-rs/canvas','replicad-opencascadejs','pdfjs-dist']){
  const {version}=JSON.parse(await load(name+'/package.json'))
  if(version!==manifest.devDependencies[name])throw Error('Dependency mismatch '+name)
  const license=name==='@pdf-lib/fontkit'?'README.md':(await list(name)).find(file=>/^license(\.txt|\.md)?$/i.test(file))
  if(!license)throw Error('Missing license '+name)
  resources.set(name.replaceAll(/[\/@]/g,'_')+'.LICENSE.txt',await load(name+'/'+license))
}
resources.set('math.mjs',await load('three/build/three.core.js'))
resources.set('three.LICENSE.txt',await load('three/LICENSE'))
const font='@fontsource/noto-sans-sc/'
const fonts={}
for(const name of (await list(font+'files')).sort()){
  const m=/^noto-sans-sc-(.+)-400-normal\.woff$/.exec(name)
  if(m)fonts[m[1]]=(await load(font+'files/'+name)).toString('base64')
}
resources.set('fonts.json',Buffer.from(JSON.stringify({ranges:JSON.parse(await load(font+'unicode.json')),fonts})))
resources.set('pdf.cjs',await load('pdf-lib/dist/pdf-lib.min.js'))
resources.set('font.cjs',await load('@pdf-lib/fontkit/dist/fontkit.umd.min.js'))
for(const file of ['replicad_single.js','replicad_single.wasm','replicad_single.cjs'])
  resources.set(file,await load('replicad-opencascadejs/dist/'+file))
resources.set('package.json',Buffer.from('{"type":"module","private":true}'))
const canvas='@napi-rs/canvas'
const native=(await list('@napi-rs')).filter(k=>k.startsWith('canvas-'+process.platform+'-'+process.arch))
if(native.length!==1)throw Error('Build on the target OS with a matching canvas binary')
const binding='@napi-rs/'+native[0]
for(const f of await list(binding))if(f.endsWith('.node')||f==='icudtl.dat')resources.set('canvas/'+f,await load(binding+'/'+f))
for(const f of ['index.js','geometry.js','js-binding.js','load-image.js'])resources.set('canvas/'+f,await load(canvas+'/'+f))
resources.set('canvas/package.json',Buffer.from('{"type":"commonjs","private":true}'))
for(const f of ['pdf.min.mjs','pdf.worker.min.mjs']){
  const code=(await load('pdfjs-dist/legacy/build/'+f)).toString().replaceAll('"@napi-rs/canvas"','"./canvas/index.js"')
  resources.set(f.replace('worker.min','worker'),Buffer.from(code))
}
const hash=b=>createHash('sha256').update(b).digest('hex')
export const inventory=Object.fromEntries([...resources].map(([k,v])=>['offline/'+k,hash(v)]))
export async function vendor(root){
  const dir=join(root,'offline')
  await mkdir(join(dir,'canvas'),{recursive:true})
  for(const [file,buf] of resources)await writeFile(join(dir,file),buf,{flag:'wx'})
}
