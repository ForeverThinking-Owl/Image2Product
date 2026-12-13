// Offline review. Only the registered Python solver may produce a new layout.
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {safeDir} from './store.js';
import {formatEngineeringNumber as display} from './display-number.js';

const escape = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;')
  .replaceAll('>','&gt;').replaceAll('"','&quot;');
const details = (label, value) => '<details><summary>'+escape(label)+'</summary><pre>'+
  escape(JSON.stringify(value, (_,v)=>typeof v==='number'?display(v):v, 2))+'</pre></details>';
const approvalText = 'I confirm these nominal dimensions, the intended motion, and the displayed assumptions for this design revision only. Manufacturing and hardware remain unverified.';

// Trace the returned paths before reflecting the right wing. The display
// transform faces the bisector toward the reader in all three plan views.
function plans(geometry) {
  const {footprints_mm,pose_convention,derived,assumptions}=geometry;
  const span=derived.straight_aligned_mm[0]*1.16;
  const wing=Object.entries(footprints_mm).map(([id,outline])=>{
    const segments=outline.segments.map(seg=>seg.kind==='LINE'?'L'+seg.to.join(' '):
      'A'+seg.radius+' '+seg.radius+' 0 0 1 '+seg.to.join(' '));
    return '<path class="'+escape(id)+'" d="M'+outline.start.join(' ')+segments.join('')+'Z"/>';
  }).join('');
  const labels=['Inside corner','Straight','Outside corner'];
  return pose_convention.presets.map((pose,i)=>`<figure>
    <svg role="img" aria-label="${labels[i]} plan" viewBox="${-span/2} ${-span*.44} ${span} ${span*.88}">
      <g transform="rotate(135) scale(1 -1)" stroke-width="${span/360}" stroke="#67462e">
        <g fill="#d8a26a" transform="rotate(${pose.left_delta_deg})">${wing}</g>
        <g fill="#f6ce99" transform="rotate(${pose.right_delta_deg}) matrix(0 1 1 0 0 0)">${wing}</g>
        <circle r="${assumptions.cap_diameter_mm/2}" fill="#173e38" stroke="#fff"/>
      </g>
    </svg>
    <figcaption>${labels[i]} <strong>${display(pose.opening_deg)}°</strong></figcaption>
  </figure>`).join('');
}

function snapshot(geometry,preflight,labels) {
  if(!geometry) {
    const missing=preflight.missing_fields.map(k=>labels[k]).join(', ');
    const issues=preflight.conflicts.map(c=>
      '<li>'+escape(c.fields.map(k=>labels[k]).join(', '))+' · '+escape(c.code.replaceAll('_',' ').toLowerCase())+'</li>');
    return '<h2>Complete the layout</h2>'+(missing?'<p>Missing inputs — '+escape(missing)+'</p>':'')+
      (issues.length?'<ul>'+issues.join('')+'</ul>':'')+'<p>Export a recalculation request after correcting the inputs.</p>';
  }
  const m=geometry.derived, a=geometry.assumptions;
  const metrics=[['Panels',m.panels],['Solids',m.solids],['Level pitch',display(m.pitch_mm)+' mm'],
    ['Overlap gap',display(m.overlap_gap_mm)+' mm'],['Radial gap',display(m.radial_gap_mm)+' mm']];
  return `<h2>Top views</h2><div class="plans">${plans(geometry)}</div>
    <p>Angles follow the open side. The preview assumes equal turns around one vertical axis. Hardware limits and room clearance remain unchecked.</p>
    <dl>${metrics.map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+v+'</dd></div>').join('')}</dl>
    <p>The end radius follows wing depth. The lower and upper caps are ${display(a.bottom_mm)} mm and ${display(a.top_mm)} mm high, with a diameter of ${display(a.cap_diameter_mm)} mm. The rear corner radius is ${display(a.back_corner_fillet_mm)} mm.</p>
    <details><summary>Open engineering questions</summary><ul>${geometry.engineering_blockers.map(s=>'<li>'+escape(s)+'</li>').join('')}</ul></details>`;
}

// Serialized into the self-contained page. All save bindings are from the
// original review. A recalculation request never carries an approval.
function bindReview() {
  const byId=id=>document.getElementById(id);
  const {seed,bindings,solved,values,needMotion,approvalText}=JSON.parse(byId('data').textContent);
  const form=byId('review'), confirm=byId('confirm'), result=byId('result'), motion=byId('motion');
  const inputs=Array.from(form.querySelectorAll('input[type=number]'));
  const read=()=>Object.fromEntries(inputs.map(el=>[el.id,el.value===''?null:el.valueAsNumber]));
  function refresh() {
    const current=read();
    const changed=inputs.some(el=>el.validity.badInput||current[el.id]!==values[el.id]);
    const valid=solved&&!changed&&motion.value.length<=1000&&(!needMotion||motion.value.trim().length>0);
    byId('snapshot').hidden=changed;
    byId('stale').hidden=!changed;
    if(!valid)confirm.checked=false;
    confirm.disabled=!valid;
    byId('save').disabled=!valid||!confirm.checked;
    return valid;
  }
  function download(payload,name,tool) {
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));
    link.download=name+'.json';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
    result.textContent='Return '+link.download+' to your agent for '+tool+'.';
  }
  function request() {
    const text=motion.value.trim();
    return {...seed,...(text?{motion_intent:text}:{})};
  }
  form.addEventListener('input',event=>{
    if(event.target!==confirm)confirm.checked=false;
    result.textContent='';
    refresh();
  });
  byId('recheck').addEventListener('click',()=>{
    refresh();
    if(motion.value.length>1000){result.textContent='Limit the motion statement to 1,000 characters.';return;}
    for(const el of inputs)if(!el.reportValidity())return;
    download({...request(),suggestions:read()},'shelf-recalculate','i2p_furniture_parameters');
  });
  form.addEventListener('submit',event=>{
    event.preventDefault();
    if(!refresh()||!confirm.checked||!form.reportValidity())return;
    download({...request(),...bindings,parameters:read(),approval:{confirmed:true,user_answer:approvalText}},
      'shelf-review','i2p_furniture_save');
  });
  confirm.checked=false;
  refresh();
}

const styles=`
*{box-sizing:border-box}body{margin:auto;padding:32px 18px 60px;max-width:980px;font:15px/1.55 system-ui;color:#203c36;background:#f5f3ed;overflow-wrap:anywhere}
header{font-size:12px;letter-spacing:1.5px;text-transform:uppercase;color:#795327}h1{font:36px/1.2 Georgia,serif;margin:9px 0}h2{font-size:19px;margin:0 0 12px}
section{margin:18px 0;padding:22px;background:#fffefa;border:1px solid #deded2;border-radius:16px}
p,small,dt{color:#53675f}p:last-child{margin-bottom:0}.plans,.inputs,dl{display:grid;gap:12px;grid-template-columns:repeat(3,minmax(0,1fr))}
figure{margin:0;background:#edf1ea;border-radius:10px;padding:4px 0 12px;text-align:center}svg{display:block;width:100%}
.back,.divider{fill:#ad744d}figcaption strong{color:#924b19}dl{grid-template-columns:repeat(auto-fit,minmax(104px,1fr));padding:14px 0;border-block:1px solid #e5e3dc}dt{font-size:13px}dd{margin:0;font-size:17px;font-weight:600}
.inputs{grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 20px}small{display:block}input[type=number],textarea,button{font:inherit;padding:10px 14px;border-radius:8px}
input[type=number],textarea{width:100%;border:1px solid #bbcac1;background:white;margin-top:6px;color:inherit}textarea{resize:vertical}
input[type=checkbox]{accent-color:#174137}button{cursor:pointer;border:0;color:#fff;background:#174137;margin-top:14px}
#recheck{background:#e1ebe3;color:#174137}button:disabled{opacity:.5;cursor:default}summary{cursor:pointer;font-weight:600}details{margin-top:10px}pre{white-space:pre-wrap;font-size:13px}
#stale{color:#8d4818;background:#fff1de;padding:12px}#result{font-weight:600}
@media(max-width:590px){.inputs{grid-template-columns:1fr}.plans{gap:5px}figcaption{font-size:12px}figcaption strong{display:block}section{padding:15px}h1{font-size:29px}body{padding:20px 10px}}
`;

export async function writeShelfForm({store,state,intent,profile,referenceId,ref,proposals={},sources={},
  preflight,geometry,candidate,origins={},motionConfirmed,source_conflicts=[]}) {
  const fields=profile.fields.map(([id,label,unit])=>({id,label,unit}));
  const labels=Object.fromEntries(fields.map(f=>[f.id,f.label]));
  const analysis=ref?.analysis;
  const needMotion=!['REPORTED_POSE_CHANGE','USER_DESIGN_INTENT'].includes(analysis?.motion_basis);
  const solved=preflight.state==='MATH_SOLVED'&&Boolean(geometry);
  const seed={run_id:store.runId,profile_id:profile.id,intent,
    ...(referenceId?{reference_sha256:referenceId}:{}),
    ...(Object.keys(proposals).length?{design_proposals:proposals}:{}),
    ...(Object.keys(sources).length?{parameter_sources:sources}:{})};
  const bindings={expected_revision:state.head_revision,source_binding_sha256:state.source_binding_sha256};
  const values=Object.fromEntries(fields.map(({id})=>[id,candidate[id]??null]));
  const rows=profile.fields.map(([id,label,unit,min,max])=>`<label>${escape(label)} · ${escape(unit)}
    <input type="number" id="${escape(id)}" min="${min}" max="${max}" step="${unit==='count'?1:'any'}" value="${escape(values[id]??'')}">
    <small>${escape(origins[id]??'Missing')}</small></label>`).join('');
  const payload=JSON.stringify({seed,bindings,values,solved,needMotion,approvalText}).replaceAll('<','\\u003c');
  const page=`<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
    <title>Rotating shelf · Design review</title><style>${styles}</style></head><body>
    <header>Image2Project · ${escape(intent.replaceAll('_',' '))} · Offline review</header>
    <h1>Rotating corner shelf</h1><p>Review the proposed dimensions and movement. This draft contains no verified measurements or production approval.</p>
    <section id="snapshot">${snapshot(geometry,preflight,labels)}</section>
    <form id="review" autocomplete="off"><section><h2>Nominal targets</h2><div class="inputs">${rows}</div>
      <p id="stale" hidden>The dimensions changed. Export a recalculation request and review the updated layout before confirming.</p>
      <button type="button" id="recheck">Export recalculation request</button>
      ${source_conflicts.length?details('Conflicting sources to review',source_conflicts):''}
      ${Object.keys(proposals).length?details('Design proposals and reasons',proposals):''}
      ${Object.keys(sources).length?details('Parameter references',sources):''}
    </section><section><h2>Motion and confirmation</h2>
      ${analysis?details('Reported observations and limitations',analysis):''}
      ${ref?.motion_media?.length?details('Supplemental motion archives · only file bytes verified',ref.motion_media):''}
      <p>${needMotion?'Motion is unresolved. Describe the movement you want before confirming.':'Review the reported movement or stated design intent. You may add a motion statement.'}</p>
      <label>Intended movement${needMotion?' (required)':''}
        <textarea id="motion" rows="2" maxlength="1000"${needMotion?' required':''}>${escape(motionConfirmed??'')}</textarea>
      </label>
      <p><label><input type="checkbox" id="confirm" required disabled> ${escape(approvalText)}</label></p>
      <button id="save" type="submit" disabled>Export confirmed design</button>
    </section><p role="status" id="result"></p></form>
    <p>Return the exported JSON to your agent. Image2Project rechecks the source, revision and calculations before saving. This page only creates a local file.</p>
    <script type="application/json" id="data">${payload}</script><script>(${bindReview.toString()})();</script>
    </body></html>`;
  const dir=await safeDir(store.root,path.join(store.dir,'forms')),file=path.join(dir,randomUUID()+'.html');
  await fs.writeFile(file,page,{flag:'wx'});
  return {ok:true,file,...seed,...bindings,fields,reference_sha256:referenceId??null,preflight,
    design_proposals:proposals,parameter_sources:sources,source_conflicts,candidate_parameters:candidate,
    motion_intent:motionConfirmed??null,production_release:'NONE',
    note:'Return edits for recalculation. Only a solved, unchanged layout can be confirmed.'};
}
