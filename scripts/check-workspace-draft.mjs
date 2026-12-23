// DOM contract test for the shipped workspace template, with no browser or user data.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {Script} from 'node:vm'
const source=readFileSync(new URL('../dist/image2project-plugin/skills/image2project/scripts/workspace.html',import.meta.url),'utf8')
const js=source.split('<script>')[1].split('</script>')[0]
new Script(js)
assert.ok(!source.includes('design.zip'))
const dialog=new Script(js.slice(js.indexOf('function openBrief('),js.indexOf('function filterParts('))+';openBrief')
const pin='a'.repeat(64)
for(const zh of [false,true]){
  const fields=[]
  const elements={}
  const $=id=>elements[id]??={}
  Object.assign($('#dimensionFields'),{replaceChildren(){fields.length=0},appendChild(el){fields.push(el.input)},querySelectorAll(){return fields}})
  $('#brief').showModal=()=>{}
  $('#dismiss').setAttribute=()=>{}
  const document={createElement:()=>({value:'',style:{},validity:{valid:true},appendChild(input){this.input=input}})}
  const ctx={document,$,requests:new Map(),rev:0,t:(en,cn)=>zh?cn:en,num:String}
  const open=dialog.runInNewContext(ctx)
  const p={id:'test',meta:{name:'test'}}
  const v={revision_sha256:pin,number:3,open_design:true,observed:{dimensions_mm:[1200,400,800]}}
  open(p,v)
  assert.equal(fields.length,3)
  assert.ok($('#copyBrief').disabled)
  Object.assign(fields[0],{value:'1300',valueAsNumber:1300})
  fields[0].oninput()
  assert.ok(!$('#copyBrief').disabled)
  assert.ok($('#promptText').value.includes(pin)&&$('#promptText').value.includes('1200 → 1300 mm'))
  assert.equal(v.observed.dimensions_mm[0],1200)
  fields[0].validity.valid=false
  fields[0].oninput()
  assert.equal($('#promptText').value,'')
  assert.ok($('#copyBrief').disabled)
  open(p,v,'H03')
  assert.ok($('#dimensionChange').hidden)
  assert.ok($('#promptText').value.includes('H03'))
  ctx.rev=1
  open(p,v)
  assert.ok($('#dimensionChange').hidden)
}
console.log(JSON.stringify({scope:'isolated template',languages:2,draftOnly:true,pinned:true,part:true,historical:true,invalid:true}))
