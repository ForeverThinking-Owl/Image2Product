// Review an external, read-only set of oracle inputs and results. Never load project code.
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'

const examples = JSON.parse(readFileSync(new URL('../src/engineering/data/tool_examples.json',import.meta.url)))
const names=Object.keys(examples).sort()
const rows = names.map(name=>{
  const bytes = readFileSync(join(process.argv[2],name+'.json'))
  const {input,expected,invalid,failure,description} = JSON.parse(bytes)
  assert.deepEqual(input,examples[name],name)
  assert.equal(description.method,name)
  assert.equal(expected.algorithm,name)
  assert.ok(expected.result && Object.keys(expected.result).length && failure,name)
  assert.deepEqual(invalid,{})
  return {name,version:expected.version,failure,sha256:createHash('sha256').update(bytes).digest('hex')}
})
console.log(JSON.stringify(rows,null,2))
