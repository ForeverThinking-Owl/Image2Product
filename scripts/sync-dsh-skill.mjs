import fs from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
const root = new URL('../', import.meta.url)
const read = file => fs.readFile(new URL(file,root),'utf8')
const skill = (await read('skills/image2project/SKILL.md')).replace(/^---\n[\s\S]*?\n---\n\n/,'').trimEnd()
const workflow = (await read('skills/image2project/references/workflow.md')).trimEnd()
const prefix = '# Image2Project (DSH)\n\n本文件由根目录标准 Skill 与 workflow.md 生成。DSH 使用原生 i2p_*、read_image 和 ask_user_question，不需要 CLI/MCP。维护时修改根目录 Skill，再运行 npm run sync:dsh-skill。\n\n'
const target = fileURLToPath(new URL('packages/dsh-image2project/skill/image2project.md',root))
const expected = prefix + skill + '\n\n---\n\n' + workflow + '\n'
if (process.argv.includes('--check')) {
  if (await fs.readFile(target,'utf8') !== expected) throw new Error('DSH skill is out of sync; run npm run sync:dsh-skill')
} else await fs.writeFile(target,expected)
