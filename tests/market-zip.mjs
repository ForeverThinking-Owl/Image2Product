import assert from 'node:assert/strict'
import {crc32} from 'node:zlib'

// Only the deterministic STORE subset produced by the shared writer.
export function entries(b){
  const end=b.length-22,files=new Map(),seen=new Set()
  const u32=i=>b.readUInt32LE(i),u16=i=>b.readUInt16LE(i)
  assert(end>=0&&u32(end)===0x06054b50&&!u32(end+4)&&!u16(end+20),'ZIP_END')
  let c=u32(end+16),h=0
  const limit=c
  assert(c+u32(end+12)===end&&u16(end+8)===u16(end+10),'ZIP_DIRECTORY')
  for(let i=0;i<u16(end+10);i++){
    assert(c+46<=end&&u32(c)===0x02014b50&&u32(c+42)===h&&u32(h)===0x04034b50,'ZIP_OFFSET')
    assert(!u32(c+8)&&!u16(c+30)&&!u32(c+32)&&!u16(c+36)&&!u32(c+38),'ZIP_STORE')
    assert(b.subarray(c+6,c+32).equals(b.subarray(h+4,h+30)),'ZIP_HEADER')
    const n=u16(c+28),size=u32(c+20),start=h+30+n
    assert(c+46+n<=end&&start+size<=limit&&size===u32(c+24),'ZIP_SIZE')
    const key=b.subarray(c+46,c+46+n)
    assert(key.equals(b.subarray(h+30,start)),'ZIP_NAME')
    const name=key.toString('latin1')
    assert(name.split('/').every(s=>/^[\w.-]+$/.test(s)&&!s.endsWith('.')),'ZIP_PATH '+name)
    assert(!seen.has(name.toLowerCase()),'ZIP_DUPLICATE '+name)
    seen.add(name.toLowerCase())
    const data=b.subarray(start,start+size)
    assert.equal(crc32(data),u32(c+16),'ZIP_CRC '+name)
    files.set(name,data)
    h=start+size;c+=46+n
  }
  assert(h===limit&&c===end,'ZIP_EXTRA')
  return files
}
export function structure(files,target){
  const prefix=target==='skillhub'?'':'imagine2product/'
  const names=[...files.keys()]
  assert.deepEqual(names.filter(n=>n.endsWith('SKILL.md')),[prefix+'SKILL.md'])
  if(target!=='qoder'){
    assert(!files.has(prefix+'scripts/runtime/LICENSE')||target!=='skillhub','SkillHub scripts/runtime/LICENSE')
    for(const name of names)assert(name.startsWith(prefix)&&/^(SKILL\.md|scripts\/[\w.-]+\.\w+)$/.test(name.slice(prefix.length)),'DEPTH '+name)
    for(const name of ['LICENSE.txt','THIRD-PARTY.txt'])assert(files.has(prefix+'scripts/'+name))
  }
}
