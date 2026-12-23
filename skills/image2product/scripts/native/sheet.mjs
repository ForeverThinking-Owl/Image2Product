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
const {PDFDocument,rgb}=lib
import {createRequire} from 'node:module'
import {readFile} from 'node:fs/promises'
const require=createRequire(import.meta.url)
const ranges=Object.entries(sources?.ranges??require('@fontsource/noto-sans-sc/unicode.json')).map(([key,val])=>[
  key.replace(/[\[\]]/g,''),val.split(',').map(v=>v.trim().slice(2).split('-').map(h=>parseInt(h,16)))
])
const pt=72/25.4
const mm=n=>Number(n.toFixed(6)).toString()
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

export async function proofSheets({mark,revision,parts,book=false,proof=true,number=4,total=7}){
  requireValue(Number.isSafeInteger(revision)&&revision>0&&parts.length>0&&parts.length<=32,'INVALID_REVISION')
  const doc=await PDFDocument.create({updateMetadata:false})
  const label=await lettering(doc)
  const pages=[]
  for(const part of parts){
    const {id,size_mm:[w,h,d],holes,thicknessTolerance:dt}=part
    requireValue(Number.isFinite(dt)&&dt>=0&&dt<d,'INVALID_THICKNESS_TOLERANCE')
    requireValue(/^[A-Za-z0-9_-]{1,20}$/.test(id)&&[w,h,d].every(n=>Number.isFinite(n)&&n>=1&&n<=10000)&&
      holes.length<=32&&part.profile?.type==='box'&&!part.machining?.length,'UNSUPPORTED_SHEET')
    requireValue(new Set(holes.map(p=>p.id)).size===holes.length,'DUPLICATE_HOLE')
    for(const face of ['A','B']){
      const rows=holes.filter(p=>p.face===face)
      if(!rows.length&&(face==='B'||book&&holes.length))continue
      for(let i=0;i<Math.max(1,rows.length);i+=7)pages.push({id,w,h,d,dt,rows:rows.slice(i,i+7),all:rows,face})
    }
    requireValue(holes.every(p=>['A','B'].includes(p.face)),'UNKNOWN_FACE')
  }
  if(book)requireValue(pages.length===1&&pages[0].rows.length<=3,'NEEDS_DETAIL_VIEW')
  for(const [index,{id,w,h,d,dt,rows,face,all}] of pages.entries()){
    const page=doc.addPage([210*pt,297*pt])
    const text=(...args)=>label(page,...args)
    function line(x,y,a,b,thickness=.25){
      page.drawLine({start:{x:x*pt,y:y*pt},end:{x:a*pt,y:b*pt},thickness:thickness*pt})
    }
    const ratio=[1,2,5,10,20,50,100].find(n=>w/n<=150&&h/n<=102)
    requireValue(ratio,'SHEET_TOO_LARGE')
    const x=32,y=146
    await text('Image2Product   /   '+id+'   /   R'+revision,18,276,14)
    await text(proof?'测试样张    禁止下料':mark??'单位 mm    以标注为准',140,276,11,55)
    line(18,270,192,270,.5)
    await text(face+' 面正视    板厚 '+mm(d)+' ±'+mm(dt)+' mm    比例 1:'+ratio+'    数值单位 mm',18,260)
    page.drawRectangle({x:x*pt,y:y*pt,width:w/ratio*pt,height:h/ratio*pt,borderWidth:.4*pt,borderColor:rgb(0,0,0)})
    line(x,y-7,x+w/ratio,y-7)
    line(x-7,y,x-7,y+h/ratio)
    for(const dx of [0,w/ratio])line(x+dx,y-2,x+dx,y-10)
    for(const dy of [0,h/ratio])line(x-2,y+dy,x-10,y+dy)
    await text(mm(w),x+w/ratio/2-2,y-13)
    await text(mm(h),12,y+h/ratio/2,9,12)
    const marks=[]
    for(const p of all){
      requireValue(/^[A-Za-z0-9_-]{1,6}$/.test(p.id)&&[p.x,p.y,p.diameter,p.depth,p.tolerance,p.depthTolerance,p.diameterTolerance].every(Number.isFinite)&&
        p.tolerance>=0&&p.depthTolerance>=0&&p.diameterTolerance>=0&&p.diameter>p.diameterTolerance&&
        p.depth>p.depthTolerance&&(p.through||p.depth+p.depthTolerance<d-dt)&&p.diameter/ratio>=1&&p.depth>0&&p.depth<=d&&p.through===(p.depth===d)&&
        Math.min(p.x,w-p.x,p.y,h-p.y)>p.diameter/2,'INVALID_HOLE')
      const cx=x+(face==='A'?p.x:w-p.x)/ratio,cy=y+p.y/ratio,r=p.diameter/(2*ratio)
      const box=[cx-r,cy-r,cx+r+13,cy+Math.max(r,4)]
      requireValue(box[2]<196&&box[3]<256&&marks.every(b=>b[0]>box[2]||b[2]<box[0]||b[1]>box[3]||b[3]<box[1]),'NEEDS_DETAIL_VIEW')
      marks.push(box)
      page.drawCircle({x:cx*pt,y:cy*pt,size:r*pt,borderWidth:.3*pt,borderColor:rgb(0,0,0)})
      line(cx-r-1,cy,cx+r+1,cy,.18)
      line(cx,cy-r-1,cx,cy+r+1,.18)
      await text(p.id,cx+r+1.5,cy+1,9,12)
    }
    await text('坐标原点为 A 面左下角    X 向右    Y 向上    B 面左右翻转',18,122)
    line(18,117,192,117)
    const columns=[18,39,58,77,109,142,163]
    for(const [i,v] of ['孔号','X','Y','直径','深度','类型','坐标公差'].entries())await text(v,columns[i],110,10,24)
    for(const [i,p] of rows.entries()){
      const values=[p.id,mm(p.x),mm(p.y),'Ø'+mm(p.diameter)+' ±'+mm(p.diameterTolerance),mm(p.depth)+' ±'+mm(p.depthTolerance),p.through?'通孔':'盲孔','±'+mm(p.tolerance)]
      for(const [j,v] of values.entries())await text(v,columns[j],100-9*i,10,(columns[j+1]??192)-columns[j]-2)
    }
    await text(proof?'盲孔深度按完整圆柱段计    图示为合成试件':'盲孔深度按完整圆柱段计    平底孔',18,44)
    line(18,39,192,39)
    await text('按原始尺寸打印    校验线 50 mm',18,29)
    line(18,23,68,23,.4)
    for(const xx of [18,68])line(xx,21,xx,25)
    await text('R'+revision+'     /     '+(book?number:index+1)+' of '+(book?total:pages.length),147,23,10,48)
  }
  return doc.save({useObjectStreams:false})
}
