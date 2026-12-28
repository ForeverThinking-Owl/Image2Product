import {mkdir,mkdtemp,rename,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {readHead,readHistory,writeNew} from '../design/store.mjs'
import {hash} from '../engineering/cad.mjs'
import {budget,frozen,machine} from './machine.mjs'

const types=['step','glb','stl','3mf','pdf']
export async function exportPdfProductPackage({runsRoot,project_id,output_dir,expected_revision,expected_revision_sha256,export_revision_sha256,formats}){
  const head=await readHead(runsRoot,project_id)
  if(!head.doc.head)throw Error('NO_CONFIRMED_REVISION_PREVIEW_FIRST')
  if(expected_revision!==undefined&&expected_revision!==head.doc.revision)throw Error('STALE_REVISION')
  if(expected_revision_sha256!==undefined&&expected_revision_sha256!==head.doc.head)throw Error('STALE_REVISION_SHA256')
  const item=(await readHistory(head)).find(r=>r.pin===(export_revision_sha256??head.doc.head))
  if(!item)throw Error('REVISION_NOT_FOUND')
  const requested=formats??['all']
  if(!Array.isArray(requested)||!requested.length||requested.some(k=>k!=='all'&&!types.includes(k)))throw Error('INVALID_FORMATS')
  const src=await frozen(item),revision=item.row.revision,revision_sha256=item.pin
  const parent=join(output_dir??join(head.base,'ai-native','packages'),'R'+revision+'-'+item.pin)
  const output=join(parent,'job-'+randomUUID())
  const result={tool:'export_pdf_package',revision,revision_sha256,output_dir:output,manifest_path:join(output,'package-manifest.json'),production_release:'NONE'}
  const records={},data={},entries={},errors={}
  let base={}
  for(const kind of requested.includes('all')?types:new Set(requested)){
    try{
      let files,detail
      if(kind==='pdf'){
        const pdf=await (await import('./pdf.mjs')).renderPdf(src,head)
        result.audit=pdf.audit
        if(!pdf.audit.verified)throw Error('PDF_READBACK_FAILED')
        base=pdf.manifest
        result.completion_state=pdf.completion
        files={[base.deliverables.pdf_document.file]:pdf.pdfBytes}
        detail={unit:'mm',readback:pdf.audit}
      }else ({files,...detail}=machine(src,kind))
      const list=Object.entries(files).map(([file,bytes],i)=>({file,bytes:bytes.length,sha256:hash(bytes),
        ...(kind==='stl'?{part_id:src.ids[i]}:{})}))
      Object.assign(data,files)
      records[kind]={status:'VERIFIED',...detail,files:list}
      if(kind==='stl')result.stl_paths=list.map(r=>join(output,r.file))
      else{
        result[kind+'_path']=join(output,list[0].file)
        result[kind+'_sha256']=list[0].sha256
      }
      if(kind!=='pdf')entries[({step:'step_brep',glb:'glb_mesh'})[kind]??kind]={
        ...(list.length===1?list[0]:{files:list}),authority:kind==='step'?'B_REP_SOLID':'REVIEW_MESH'}
    }catch(error){
      if(['ERR_MODULE_NOT_FOUND','MODULE_NOT_FOUND'].includes(error.code)&&kind==='pdf'){
        errors[kind]='OPTIONAL_PDF_COMPONENTS_REQUIRED'
      }else errors[kind]=error.message
      records[kind]={status:'FAILED',error:errors[kind]}
    }
  }
  result.ok=Object.keys(errors).length===0
  result.available_formats=Object.keys(records).filter(k=>records[k].status==='VERIFIED')
  if(!result.ok)Object.assign(result,{error:'INCOMPLETE_EXPORT',missing:errors,
    message:result.available_formats.length+' verified: '+result.available_formats.join(', ')+' / '+Object.values(errors).join(', ')})
  const manifest={...base,project_id,revision,revision_sha256,production_release:'NONE',use:'REVIEW ONLY',
    source_step_sha256:hash(src.step),tessellation:src.report.tessellation??null,frame:'assembly world XYZ mm, no nesting; measurements in mm and mm3',budget,
    part_map:src.report.members.map(({id},i)=>({id,solid:i+1,stl:records.stl?.files?.find(f=>f.part_id===id)?.file,cmf:src.cmf[id],origin_mm:src.model.parts[id].origin_mm,axes:src.model.parts[id].axes})),
    deliverables:{...base.deliverables,machine_files:entries},formats:records}
  await mkdir(parent,{recursive:true})
  const stage=await mkdtemp(join(parent,'.write-'))
  try{
    for(const [file,bytes] of Object.entries(data))await writeNew(join(stage,file),bytes)
    await writeNew(join(stage,'package-manifest.json'),JSON.stringify(manifest,null,2)+'\n')
    await rename(stage,output)
  }finally{await rm(stage,{recursive:true,force:true})}
  return result
}
