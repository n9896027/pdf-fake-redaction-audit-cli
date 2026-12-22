import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('../',import.meta.url)))
const files=execFileSync('git',['ls-files','-z'],{encoding:'utf8'}).split('\0')
  .filter(f=>f && f!=='SHA256SUMS').sort()
if(!files.length) throw Error('Stage public files first')
const rows=files.map(f=>{
  if(!lstatSync(f).isFile() || /[\r\n\\]/.test(f)) throw Error('Unexpected file type or path')
  return createHash('sha256').update(readFileSync(f)).digest('hex')+'  '+f
})
writeFileSync('SHA256SUMS',rows.join('\n')+'\n')
