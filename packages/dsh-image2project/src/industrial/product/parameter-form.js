// Offline form for every host. No server, no network and no direct approval bypass.
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {safeDir,intents} from './store.js';
const fields=[['width_mm','总宽 W','mm'],['height_mm','总高 H','mm'],['depth_mm','总深 D（含背板）','mm'],['panel_mm','统一板厚 t','mm'],['back_mm','外贴背板厚度（0 表示无）','mm'],['shelf_count','内部等距固定层板数量','count']];
const escape=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
export async function parameterForm(store,{suggestions={},intent='replicate'}={}){
 if(!intents.includes(intent)||!suggestions||typeof suggestions!=='object'||Array.isArray(suggestions))throw Error('invalid suggestions/intent');
 const allowed=new Set(fields.map(f=>f[0]));
 for(const [k,v] of Object.entries(suggestions))if(!allowed.has(k)||typeof v!=='number'||!Number.isFinite(v)||v<0||v>100000||(k==='shelf_count'&&(!Number.isInteger(v)||v>50)))throw Error('invalid parameter suggestion '+k);
 return store.locked(async()=>{
  const state=await store.get(),initial=state.product_ir?.nominal_geometry?.nominal_inputs??{};
  const seed={run_id:store.runId,expected_revision:state.head_revision,source_binding_sha256:state.source_binding_sha256};
  const rows=fields.map(([id,label,unit])=>{
   const value=Object.hasOwn(suggestions,id)?suggestions[id]:initial[id];
   const hint=Object.hasOwn(suggestions,id)?'图片/Agent 建议，需确认':value!==undefined?'上个设计版本':'未确定';
   return '<label>'+escape(label)+' <small>'+escape(unit)+' · '+escape(hint)+'</small><input required type="number" id="'+id+'" step="'+(id==='shelf_count'?'1':'any')+'" min="'+(['back_mm','shelf_count'].includes(id)?'0':'0.000001')+'" max="'+(id==='shelf_count'?'50':'100000')+'" value="'+(value===undefined?'':escape(value))+'"></label>'
  }).join('');
  const page='<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Image2Project 参数确认</title><style>body{margin:0 auto;max-width:760px;padding:24px;font:16px/1.6 system-ui;background:#f5f5f2;color:#182829}form{display:grid;grid-template-columns:1fr 1fr;gap:16px}label{display:block;font-weight:600}small{display:block;color:#68736d;font-weight:400}input:not([type=checkbox]),select{box-sizing:border-box;width:100%;padding:10px;border:1px solid #aaa;border-radius:6px;background:white;font:inherit}button{padding:12px;background:#163f35;color:white;border:0;border-radius:8px;font:inherit}.full{grid-column:1/-1}@media(max-width:500px){form{grid-template-columns:1fr}}</style><h1>开放式柜体 · 设计参数</h1><p>只核对六个独立变量；板件和层板位置由内置算法计算。此页不测量照片，不自动生成未知尺寸。</p><p>全高侧板、顶底板与固定层板夹在侧板之间、可选外贴背板。门、抽屉、五金与材料另行设计。</p><form id="f">'+rows+'<label class="full">设计意图<select id="intent">'+intents.map(i=>'<option value="'+i+'"'+(i===intent?' selected':'')+'>'+({replicate:'按参考复刻',redesign:'改造',new_design:'新设计',concept:'概念'}[i])+'</option>').join('')+'</select></label><label class="full"><input type="checkbox" id="confirm" required> 我确认这些数值是本版本的名义设计目标，而不是未经验证的实测数据。</label><button class="full">导出确认参数 JSON</button></form><p id="result">导出后将 JSON 交给 Agent；核心会再次校验计算和版本。不会直接调用设备或付费工具。</p><script id="data" type="application/json">'+JSON.stringify(seed).replace(/</g,'\\u003c')+'</script><script>const seed=JSON.parse(document.getElementById("data").textContent);const ids='+JSON.stringify(fields.map(f=>f[0]))+';document.getElementById("f").addEventListener("submit",e=>{e.preventDefault();const parameters=Object.fromEntries(ids.map(id=>[id,document.getElementById(id).valueAsNumber]));if(Object.values(parameters).some(v=>!Number.isFinite(v))||!document.getElementById("confirm").checked)return;const output={...seed,intent:document.getElementById("intent").value,parameters,approval:{confirmed:true,user_answer:"我确认这些数值是本版本的名义设计目标，而不是未经验证的实测数据。"}};const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify(output,null,2)],{type:"application/json"}));a.download="cabinet-parameters.json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);document.getElementById("result").textContent="已导出。请把 JSON 交给 Agent 进行版本校验和计算。"});</script></html>';
  const dir=await safeDir(store.root,path.join(store.dir,'forms')),file=path.join(dir,randomUUID()+'.html');
  await fs.writeFile(file,page,{flag:'wx'});
  return {ok:true,file,expected_revision:seed.expected_revision,source_binding_sha256:seed.source_binding_sha256,fields:fields.map(([id,label,unit])=>({id,label,unit})),note:'User exports confirmed nominal targets; never forge the response. Core validates before saving.'};
 });
}
