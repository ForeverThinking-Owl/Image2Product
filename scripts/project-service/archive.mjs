// Hash the runtime for an offline historical release, independent of checkout metadata and mtimes.
import fs from 'node:fs/promises'
import path from 'node:path'
import {createHash} from 'node:crypto'


async function runtimeInventory(base) {
  const files = []
  async function visit(relative) {
    const file = path.join(base,relative)
    const stat = await fs.lstat(file)
    if (stat.isSymbolicLink()) throw Error('Unexpected link in Core: '+relative)
    if (stat.isDirectory()) {
      for (const name of (await fs.readdir(file)).sort()) {
        if (name !== '__pycache__') await visit(relative+'/'+name)
      }
    } else if (stat.isFile()) {
      // Only these two non-executable guides are outside the shipped runtime.
      // Keep unknown files (including other Markdown) in the integrity check.
      files.push(relative)
    } else throw Error('Unsupported Core entry: '+relative)
  }
  for (const name of ['LICENSE','assets','engine','native','requirements','src']) await visit(name)
  const digest = createHash('sha256'), original=createHash('sha256')
  for (const file of files) {
    const hash = createHash('sha256').update(await fs.readFile(path.join(base,file))).digest('hex')
    original.update(file+'\0'+hash+'\n')
    if (!['native/README.md','engine/domain/QUANTITATIVE-REVIEW.md'].includes(file)) digest.update(file+'\0'+hash+'\n')
  }
  return [original.digest('hex'),digest.digest('hex')]
}

// Only these two retired deployments support the original project wire format.
// Never search for an installed calculation service or load another repository.
export async function archive(base) {
  if (!base || await fs.realpath(base)!==base) throw Error('Canonical private archive required')
  const [v1,v2]=await runtimeInventory(base)
  const legacy=v1==='6cd9e5828935493f34041e654d882c0b27256ff1dfbb2fa3fe9511f6ad10bf03'
  if (!legacy && v2!=='46b55a8168cbb4bf04a4c8cc8de3a7277c207afc466cd855b20e82a163ad32d9')
    throw Error('Unknown archive')
  const cli=path.join(base,'scripts','project.mjs')
  if (await fs.realpath(cli)!==cli || createHash('sha256').update(await fs.readFile(cli)).digest('hex')!==
      '57f6df190e60a4ab2ff389f20a6cd3b12d04212ac5ccb16856b64ad4122b51ba') throw Error('Unverified CLI')
  return {cli,sha256:legacy?v1:v2,legacy}
}
