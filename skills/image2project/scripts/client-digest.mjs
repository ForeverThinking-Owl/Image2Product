import fs from 'node:fs/promises'
import {createHash} from 'node:crypto'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

// Same calculation in the release builder and the installed desktop connector.
export async function clientDigest(root=fileURLToPath(new URL('.',import.meta.url))){
  const digest=createHash('sha256')
  async function walk(prefix){
    for(const name of (await fs.readdir(path.join(root,prefix))).sort()){
      const relative=prefix+name
      const file=path.join(root,relative)
      const stat=await fs.lstat(file)
      if(stat.isDirectory()&&name==='__pycache__')continue
      if(stat.isDirectory())await walk(relative+'/')
      else if(stat.isFile()){
        digest.update(relative+'\0'+createHash('sha256').update(await fs.readFile(file)).digest('hex')+'\n')
      }else throw Error('Unexpected client resource')
    }
  }
  await walk('')
  return digest.digest('hex')
}
