import fs from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
const root = new URL('../', import.meta.url)
const read = file => fs.readFile(new URL(file,root),'utf8')
const skill = (await read('skills/image2product/SKILL.md')).replace(/^---\n[\s\S]*?\n---\n\n/,'').trimEnd()
const workflow = (await read('skills/image2product/references/workflow.md')).trimEnd()
const prefix = "# Image2Product (DSH)\n\nGenerated from the shared root Skill and workflow.md. DSH uses native i2p_* tools, read_image and ask_user_question without CLI/MCP. Edit the shared source and run npm run sync:dsh-skill.\n\n"
const target = fileURLToPath(new URL('platforms/dsh/skill/image2product.md',root))
// The generated DSH skill embeds the workflow in this same document.
const expected = prefix + skill.replaceAll('](references/workflow.md#', '](#') + '\n\n---\n\n' + workflow + '\n'
if (process.argv.includes('--check')) {
  if (await fs.readFile(target, 'utf8') !== expected) throw Error('Run npm run sync:dsh-skill before packaging')
} else {
  await fs.writeFile(target, expected)
}
