// Static tables work offline and remain available if WebGL is unavailable.
const esc=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const fmt=v=>v==null?'—':Array.isArray(v)?v.map(fmt).join(' … '):
  typeof v==='object'?Object.entries(v).map(([k,x])=>esc(k)+' '+fmt(x)).join(' · '):esc(v)
const row=items=>'<tr>'+items.map(v=>'<td>'+fmt(v)+'</td>').join('')+'</tr>'
function table(name,columns,rows,missing){
  return '<article><h3>'+name+'</h3>'+(rows.length?
    '<div><table><thead><tr>'+columns.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+
    rows.map(row).join('')+'</tbody></table></div>':'<p>'+esc(missing)+'</p>')+'</article>'
}
export function evidence(e){
  if(!e)return ''
  return `<style>
  .evidence{margin:20px 4vw;font:15px/1.55 system-ui,sans-serif;color:#173b3a}
  .evidence article{margin:14px auto;background:white;border:1px solid #d6e1de;border-radius:14px;padding:16px}
  .evidence h3{margin:0 0 10px}.evidence article div{overflow:auto}
  .evidence table{border-collapse:collapse;text-align:left;width:100%;font-size:14px;font-variant-numeric:tabular-nums}
  .evidence td,.evidence th{padding:9px;border-top:1px solid #e1e8e4;vertical-align:top;overflow-wrap:anywhere;min-width:90px}
  .evidence th{color:#476a65;background:#f4f8f6}.evidence p{overflow-wrap:anywhere}
  .evidence h2{color:${e.status==='PASS'?'#166554':'#a4471c'}}
  @media print{.evidence article div{overflow:visible}.evidence td,.evidence th{min-width:0;font-size:10px}.evidence tr{break-inside:avoid}}
  </style><div class="evidence"><h2>Engineering review · ${esc(e.status)}</h2>
  <p>${esc(e.source)} · ${e.criteria.length} checks · ${e.failed} failed · ${e.missing.length} open inputs</p>
  ${table('01　Connections',['ID','Method','Parts','Position or edges','Joint rule'],
    e.connections.map(j=>[j.id,[j.method,j.basis].join(' · '),j.parts.join(' ↔ '),j.center_mm??j.edges,j.rule]),'Pair the edges of each cut piece.')}
  ${table('02　Service loads',['Case','Force (N)','Path to support','Joints','Basis'],
    e.loads.map(l=>[l.id,l.force_N,l.sequence.join(' → '),l.path.join(' → '),l.source]),'Specify force in N, support, load path and source.')}
  ${table('03　Tolerances (mm)',['Joint','First ±','Second ±','Difference','Permitted','Margin'],
    e.tolerances.map(t=>[t.target,...[t.first,t.second].map(x=>x.nominal_mm+' ± '+x.plus_minus_mm),t.difference_mm,t.limits_mm,t.margin_mm]),
    'Supply the deviations and acceptance limits listed below.')}
  ${table('04　Operations',['ID','Step','Part or joint','After','Details'],
    e.operations.map(({id,action,target,after,...detail})=>[id,action,target,after.join(', ')||'Start',Object.keys(detail).length?detail:'—']))}
  ${table('05　Acceptance criteria',['Target','Check','Calculated','Limit','Result','Source or next step'],
    e.criteria.map(c=>[c.target,c.metric,c.actual,c.limit,c.status,c.action??c.source]))}
  <p>Design review only. ${e.limitations.map(esc).join(' ')} No production release.</p></div>`
}

export function patternSheet(e){
  const items=Object.entries(e.parts)
  const width=Math.max(...items.map(([,p])=>p.cut_mm[0]))+80
  let y=0
  const blocks=items.map(([key,p])=>{
    const [w,h]=p.cut_mm,[a,b]=p.size_mm
    const x=(width-w)/2,t=y+42,d=(w-a)/2
    y+=h+84
    const labels=['top','right','bottom','left'].map((edge,i)=>{
      const j=e.connections.find(j=>j.edges.some(r=>r.piece===key&&r.edge===edge))
      return `<text x="${[width/2,x+w+16,width/2,x-16][i]}" y="${[t-5,t+h/2,t+h+13,t+h/2][i]}">${esc(j?.id??'?')}</text>`
    })
    return `<text x="${width/2}" y="${t-23}">${esc(key)} · ${w} × ${h} mm</text>
      <rect x="${x}" y="${t}" width="${w}" height="${h}" fill="#ebf6f3" stroke="#155f52"/>
      <rect x="${x+d}" y="${t+d}" width="${a}" height="${b}" fill="none" stroke="#b45820" stroke-dasharray="4 2"/>
      ${labels.join('')}`
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${y}" width="${width}mm" height="${y}mm" font-family="sans-serif" text-anchor="middle" font-size="8" fill="#183b3b">${blocks.join('')}</svg>`
}

export function patternPage(e,image){
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
    <title>Pattern review</title><body style="background:#f4f5f0;font:16px system-ui;color:#183b3b">
    <div style="margin:24px 4vw"><h1>Pattern review</h1><p>Solid cut line · Dashed stitch line · Edge labels identify paired seams · Dimensions in mm</p>
    <img style="background:white;max-width:100%;max-height:70vh" src="data:image/svg+xml;base64,${image}" alt="Flat cut patterns"></div>
    ${evidence(e)}</body></html>`
}
