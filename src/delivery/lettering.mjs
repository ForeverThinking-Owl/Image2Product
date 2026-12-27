import {inflateSync} from 'node:zlib'

// Decode the bundled WOFF1 tables with Node's inflater before fontkit subsets them.
// Some CJK shards fail in fontkit's built-in WOFF decoder.
function sfnt(bytes){
  const n=bytes.readUInt16BE(12),size=bytes.readUInt32BE(16)
  requireValue(bytes.toString('ascii',0,4)==='wOFF'&&n>0&&size<=4*1024**2,'INVALID_FONT')
  const out=Buffer.alloc(size),log=Math.floor(Math.log2(n)),range=16*2**log
  bytes.copy(out,0,4,8)
  for(const [i,v] of [n,range,log,16*n-range].entries())out.writeUInt16BE(v,4+2*i)
  let offset=12+n*16
  for(let i=0;i<n;i++){
    const from=44+i*20,to=12+i*16
    const start=bytes.readUInt32BE(from+4),length=bytes.readUInt32BE(from+8),raw=bytes.readUInt32BE(from+12)
    const compressed=bytes.subarray(start,start+length)
    const data=length===raw?compressed:inflateSync(compressed,{maxOutputLength:size})
    requireValue(data.length===raw&&offset+raw<=size,'FONT_TABLE_LENGTH')
    bytes.copy(out,to,from,from+4)
    bytes.copy(out,to+4,from+16,from+20)
    out.writeUInt32BE(offset,to+8)
    out.writeUInt32BE(raw,to+12)
    data.copy(out,offset)
    offset+=Math.ceil(raw/4)*4
  }
  requireValue(offset===size,'FONT_SIZE')
  return out
}
// A4 proof sheets. These can never authorize manufacturing.
import {lib,fontkit,fonts as sources} from './pdf-deps.mjs'
const {rgb}=lib
import {createRequire} from 'node:module'
import {readFile} from 'node:fs/promises'
const require=createRequire(import.meta.url)
const ranges=Object.entries(sources?.ranges??require('@fontsource/noto-sans-sc/unicode.json')).map(([key,val])=>[
  key.replace(/[\[\]]/g,''),val.split(',').map(v=>v.trim().slice(2).split('-').map(h=>parseInt(h,16)))
])
const pt=72/25.4
const requireValue=(v,key)=>{if(!v)throw Error(key)}
export async function lettering(doc){
  doc.registerFontkit(fontkit)
  const fonts=new Map()
  async function fontFor(ch){
    const code=ch.codePointAt()
    const name=code<128?'latin':ranges.find(([,list])=>list.some(([a,b=a])=>code>=a&&code<=b))?.[0]
    requireValue(name,'UNSUPPORTED_GLYPH '+code)
    if(!fonts.has(name)){
      const path=sources?null:require.resolve('@fontsource/noto-sans-sc/files/noto-sans-sc-'+name+'-400-normal.woff')
      const bytes=sources?Buffer.from(sources.fonts[name],'base64'):await readFile(path)
      const font=await doc.embedFont(sfnt(bytes),{subset:true,customName:'NotoSansSC'+name})
      fonts.set(name,{font,codes:new Set(font.getCharacterSet())})
    }
    const {font,codes}=fonts.get(name)
    requireValue(codes.has(code),'MISSING_GLYPH '+code)
    return font
  }
  return async(page,text,x,y,size=10,max=188-x)=>{
    const runs=[]
    for(const ch of text){
      const font=await fontFor(ch)
      if(runs.at(-1)?.font===font)runs.at(-1).text+=ch
      else runs.push({font,text:ch})
    }
    const width=runs.reduce((sum,r)=>sum+r.font.widthOfTextAtSize(r.text,size),0)
    requireValue(width<=max*pt,'LABEL_OVERFLOW '+text)
    for(const run of runs){
      page.drawText(run.text,{x:x*pt,y:y*pt,size,font:run.font,color:rgb(.06,.12,.17)})
      x+=run.font.widthOfTextAtSize(run.text,size)/pt
    }
  }
}
