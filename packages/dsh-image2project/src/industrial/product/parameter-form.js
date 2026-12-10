// Offline form for every host. No server, no network and no direct approval bypass.
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {safeDir,intents} from './store.js';
import {solveOpenCabinet,cabinetParameterFields} from '../industries/furniture/parameter-solver.js';
import {suggestFromReference} from '../industries/furniture/reference-fit.js';
import {normalizeDesignProposals,completeDesignParameters} from './design-completion.js';
import {normalizeParameterSources,fillFromSources} from './parameter-sources.js';
import {formatEngineeringNumber} from './display-number.js';
const fields=cabinetParameterFields();
const escape=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
export async function parameterForm(store,{suggestions={},intent='replicate',reference_sha256=null,design_proposals,parameter_sources}={}){
 if(!intents.includes(intent)||!suggestions||typeof suggestions!=='object'||Array.isArray(suggestions))throw Error('invalid suggestions/intent');
 const allowed=new Set(fields.map(f=>f[0]));
 for(const [k,v] of Object.entries(suggestions))if(!allowed.has(k)||(v!==null&&(typeof v!=='number'||!Number.isFinite(v))))throw Error('invalid parameter suggestion '+k);
 return store.locked(async()=>{
  const state=await store.get(),initial=state.product_ir?.nominal_geometry?.nominal_inputs??{};
  const referenceId=reference_sha256??(state.status==='CURRENT'?state.reference_binding?.reference_sha256:null);
  const ref=referenceId?await store.loadReference(referenceId,state.source_binding):null;
  if(ref&&ref.analysis.status!=='CANDIDATE_NEEDS_CONFIRMATION')return {ok:false,error:'CABINET_REFERENCE_NOT_MATCHED',reference_sha256:referenceId,analysis:ref.analysis};
  const proposals=normalizeDesignProposals(design_proposals??(state.status==='CURRENT'?state.product_ir?.design_completion?.proposals??{}:{}));
  const sources=normalizeParameterSources(parameter_sources??(state.status==='CURRENT'?state.product_ir?.parameter_research?.sources??{}:{}));
  const seed={run_id:store.runId,expected_revision:state.head_revision,source_binding_sha256:state.source_binding_sha256,...(ref?{reference_sha256:referenceId}:{}),...(Object.keys(proposals).length?{design_proposals:proposals}:{}),...(Object.keys(sources).length?{parameter_sources:sources}:{})};
  const supplied={...(ref?.input.known_parameters??{}),...initial,...suggestions};
  const estimate=ref?suggestFromReference(ref.analysis.geometry,supplied):{suggestions:{},candidate_parameters:supplied,warnings:[]};
  const researched=fillFromSources(estimate.candidate_parameters,sources);
  const extraEstimate=ref?suggestFromReference(ref.analysis.geometry,researched.candidate_parameters):{suggestions:{},candidate_parameters:researched.candidate_parameters,warnings:[]};
  const completion=completeDesignParameters(extraEstimate.candidate_parameters,proposals);
  const candidate=completion.candidate_parameters;
  const researchBlock=Object.keys(sources).length?'<section><h2>检索到的参数资料（待核对）</h2><p>公开规格、参考产品及标准件数据不是当前原物实测。已有用户输入与图像数学结果优先。</p><ul>'+Object.entries(sources).map(([id,p])=>'<li>'+escape(fields.find(f=>f[0]===id)?.[1]??id)+'：'+escape(p.value)+' '+escape(p.unit)+' · '+escape(p.kind)+'（'+(researched.filled_fields.includes(id)?'已预填':'保留已有值')+'）<br>'+escape(p.publisher)+' / '+escape(p.title)+' / '+escape(p.locator)+' · '+escape(p.accessed_on)+'<br>'+escape(p.applicability)+'<br><a href="'+escape(p.url)+'" target="_blank" rel="noopener noreferrer">查看资料来源</a></li>').join('')+'</ul>'+(researched.conflicts.length?'<p>差异：'+researched.conflicts.map(x=>escape(x.field+'：保留 '+x.retained_value+'，资料 '+x.source_value)).join('；')+'</p>':'')+'<small>资料由宿主检索，插件未独立核实网页内容；确认仅采纳名义设计目标。</small></section>':'';
  const proposalBlock=Object.keys(proposals).length?'<section><h2>Agent 设计补全（待确认）</h2><p>设计建议不是照片观测、实测或制造验证。已有值优先，只补空白。</p><ul>'+Object.entries(proposals).map(([id,p])=>'<li>'+escape(fields.find(f=>f[0]===id)?.[1]??id)+'：'+escape(p.value)+' '+escape(fields.find(f=>f[0]===id)?.[2]??'')+' — '+escape(p.reason)+'（'+(completion.filled_fields.includes(id)?'已预填':'保留原有值，未覆盖')+'）</li>').join('')+'</ul><small>可修改任意建议；确认后仅作为名义设计目标。</small></section>':'';
  let photoBlock='';
  if(ref){
   const {data,info}=await store.referenceImage(state.source_binding);
   const observation=ref.input.observation;
   const valid=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=0&&p[0]<info.width&&p[1]>=0&&p[1]<info.height;
   const poly=(points,closed,color)=>Array.isArray(points)&&points.length>=2&&points.every(valid)?'<polyline points="'+[...points,...(closed?[points[0]]:[])].map(p=>p.join(',')).join(' ')+'" fill="none" stroke="'+color+'" stroke-width="2.5" vector-effect="non-scaling-stroke"/>':'';
   const edges=Object.values(observation.inner_edges??{}).map(e=>poly(e,false,'#ffd166')).join('')+(observation.shelves??[]).map(s=>poly(s.top,false,'#fff')+poly(s.bottom,false,'#fff')).join('');
   photoBlock='<section><h2>参考图片及标注</h2><div style="position:relative;max-width:100%;background:#253238"><img style="width:100%;display:block;image-orientation:none" src="data:'+info.mime+';base64,'+data.toString('base64')+'" alt="归档原图"><svg style="position:absolute;inset:0;width:100%;height:100%" viewBox="0 0 '+info.width+' '+info.height+'" preserveAspectRatio="none">'+poly(observation.front_quad_px,true,'#00e0b5')+poly(observation.right_quad_px,true,'#88b5ff')+edges+'</svg></div><small>轮廓为宿主/用户标注，不是自动检测或实测。确认标注和柜体结构；浅蓝为侧面，黄色/白色为内边/层板。</small><p>模型假设：'+ref.analysis.assumptions.map(escape).join('；')+'</p><p>'+escape(ref.analysis.recommended_next_input)+'</p>'+(ref.analysis.warnings.length?'<p>拟合提示：'+ref.analysis.warnings.map(x=>escape(typeof x==='string'?x:x.reason)).join('；')+'</p>':'')+'</section>';
  }
  const preflight=solveOpenCabinet(candidate);
  const dlabels={internal_width_mm:'内部净宽 (mm)',body_depth_mm:'柜体深度 (mm)',clear_opening_mm:'等距净空 (mm)',opening_count:'开口数量',part_count:'板件数量',solid_volume_mm3:'板件体积 (mm³)'};
  const statusText={NEED_PARAMETERS:'尚需补充参数',CONFLICT:'存在参数冲突',MATH_SOLVED:'名义几何计算已通过（仍需确认）'}[preflight.state]||preflight.state;
  const summary='<section><h2>本轮数学求解：'+escape(statusText)+'</h2>'+
   (preflight.missing_parameters.length?'<p>只需补充：'+preflight.missing_parameters.map(x=>escape(x.label)).join('、')+'</p>':'')+
   (preflight.conflicts.length?'<p>请修正：'+preflight.conflicts.map(x=>escape(x.message)).join('；')+'</p>':'')+
   (Object.keys(preflight.derived).length?'<p>已算出：'+Object.entries(preflight.derived).map(([k,v])=>escape(dlabels[k]||k)+' = '+escape(formatEngineeringNumber(v))).join('；')+'</p>':'')+
   (['replicate','redesign'].includes(intent)&&!state.source_binding.recognition_sha256?'<p>图片复刻/改造尚缺识别记录，不能进入软件执行。</p>':'')+
   '<p><small>这是打开表单前的计算快照。修改并导出后，插件会使用同一数学库重新计算；未通过的结果不会保存为新工程版本。</small></p></section>';
  const rows=fields.map(([id,label,unit,min,max])=>{
   const value=candidate[id];
   const hint=value===null||value===undefined?'未确定':researched.filled_fields.includes(id)?'网络/资料检索参考，非实测，需确认':(Object.hasOwn(estimate.suggestions,id)||Object.hasOwn(extraEstimate.suggestions,id))?'数学反求建议，非实测，需确认':completion.filled_fields.includes(id)?'Agent 主动设计补全，非实测，需确认':Object.hasOwn(suggestions,id)?'本轮提供，需核对':Object.hasOwn(initial,id)?(state.status==='STALE_SOURCE'?'上个版本（来源已变化，需复核）':'上个设计版本'):'原参考输入，需核对';
   return '<label>'+escape(label)+' <small>'+escape(unit)+' · '+escape(hint)+'</small><input required type="number" id="'+id+'" step="'+(id==='shelf_count'?'1':'any')+'" min="'+min+'" max="'+max+'" value="'+(value===undefined||value===null?'':escape(value))+'"></label>'
  }).join('');
  const page='<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Image2Project 参数确认</title><style>body{margin:0 auto;max-width:760px;padding:24px;font:16px/1.6 system-ui;background:#f5f5f2;color:#182829}form{display:grid;grid-template-columns:1fr 1fr;gap:16px}label{display:block;font-weight:600}small{display:block;color:#68736d;font-weight:400}input:not([type=checkbox]),select{box-sizing:border-box;width:100%;padding:10px;border:1px solid #aaa;border-radius:6px;background:white;font:inherit}button{padding:12px;background:#163f35;color:white;border:0;border-radius:8px;font:inherit}section{padding:16px;background:white;border-radius:10px;margin-bottom:16px}section h2{font-size:17px;margin-top:0}#apply{background:#e1ebe3;color:#183e33} .full{grid-column:1/-1}@media(max-width:500px){form{grid-template-columns:1fr}}</style><h1>开放式柜体 · 设计参数</h1><p>只核对六个独立变量；板件和层板位置由内置算法计算。此页不测量照片。数学建议和 Agent 设计补全可以预填，仍需核对。</p><p>全高侧板、顶底板与固定层板夹在侧板之间、可选外贴背板。门、抽屉、五金与材料另行设计。</p>'+photoBlock+researchBlock+proposalBlock+summary+'<form id="f">'+rows+'<label class="full">设计意图<select id="intent">'+intents.map(i=>'<option value="'+i+'"'+(i===intent?' selected':'')+'>'+({replicate:'按参考复刻',redesign:'改造',new_design:'新设计',concept:'概念'}[i])+'</option>').join('')+'</select></label>'+(ref?'<button class="full" type="button" id="apply">根据已填基准尺寸补齐照片比例建议</button><p class="full" id="fit-note"><small>只补空白字段，不覆盖已填写值。建议仍需核对。</small></p>':'')+'<label class="full"><input type="checkbox" id="confirm" required> 我确认这些数值是本版本的名义设计目标，而不是未经验证的实测数据。</label><button class="full">导出确认参数 JSON</button></form><p id="result">导出后将 JSON 交给 Agent；核心会再次校验计算和版本。不会直接调用设备或付费工具。</p><script id="data" type="application/json">'+JSON.stringify({seed,geometry:ref?.analysis.geometry??null}).replace(/</g,'\\u003c')+'</script><script>const payload=JSON.parse(document.getElementById("data").textContent);const seed=payload.seed;const ids='+JSON.stringify(fields.map(f=>f[0]))+';const propose='+suggestFromReference.toString()+';const f=document.getElementById("f"),confirm=document.getElementById("confirm");const read=()=>Object.fromEntries(ids.map(id=>{const el=document.getElementById(id);return [id,el.value===""?null:el.valueAsNumber]}));f.addEventListener("input",e=>{if(e.target!==confirm)confirm.checked=false});if(payload.geometry){document.getElementById("apply").addEventListener("click",()=>{const r=propose(payload.geometry,read());for(const [id,v] of Object.entries(r.suggestions)){const el=document.getElementById(id);if(el.value==="")el.value=v}confirm.checked=false;document.getElementById("fit-note").textContent="已补建议 "+Object.keys(r.suggestions).length+" 项。"+r.warnings.map(x=>x.reason).join("；")+"请核对，所有值仍是名义目标。";});}f.addEventListener("submit",e=>{e.preventDefault();const parameters=Object.fromEntries(ids.map(id=>[id,document.getElementById(id).valueAsNumber]));if(Object.values(parameters).some(v=>!Number.isFinite(v))||!document.getElementById("confirm").checked)return;const output={...seed,intent:document.getElementById("intent").value,parameters,approval:{confirmed:true,user_answer:"我确认这些数值是本版本的名义设计目标，而不是未经验证的实测数据。"}};const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify(output,null,2)],{type:"application/json"}));a.download="cabinet-parameters.json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);document.getElementById("result").textContent="已导出。请把 JSON 交给 Agent 进行版本校验和计算。"});</script></html>';
  const dir=await safeDir(store.root,path.join(store.dir,'forms')),file=path.join(dir,randomUUID()+'.html');
  await fs.writeFile(file,page,{flag:'wx'});
  return {ok:true,file,expected_revision:seed.expected_revision,source_binding_sha256:seed.source_binding_sha256,fields:fields.map(([id,label,unit])=>({id,label,unit})),reference_sha256:referenceId??null,reference_suggestions:{...estimate.suggestions,...extraEstimate.suggestions},parameter_sources:sources,source_filled_fields:researched.filled_fields,source_conflicts:researched.conflicts,design_proposals:proposals,design_filled_fields:completion.filled_fields,preflight,note:'User exports nominal targets; re-run the same preflight after edits. Missing/conflicting inputs require correction; never forge confirmation.'};
 });
}
