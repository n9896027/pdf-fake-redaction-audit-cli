import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { readFileSync,mkdirSync,mkdtempSync,rmSync,writeFileSync } from 'node:fs'
import { crc32,deflateSync } from 'node:zlib'
import { spawnSync } from 'node:child_process'
import { audit } from '../lib/audit.mjs'
import { root } from '../lib/bench.mjs'

const load=name=>readFileSync(join(root,'corpus',name))
const jpeg=load('clean/grayscale.jpg')
const png=load('clean/pixels.png')
const append=(src,at,block)=>Buffer.concat([src.subarray(0,at),block,src.subarray(at)])
const u32=x=>{const n=Buffer.alloc(4);n.writeUInt32BE(x);return n}
function insertPNG(type,payload){
  const body=Buffer.concat([Buffer.from(type),payload])
  return append(png,33,Buffer.concat([u32(payload.length),body,u32(crc32(body))]))
}
function insertJPEG(marker,payload){
  const header=Buffer.from([255,marker,0,0])
  header.writeUInt16BE(payload.length+2,2)
  return append(jpeg,2,Buffer.concat([header,payload]))
}
const software=Buffer.concat([Buffer.from('49492a0008000000010031010200080000001a00000000000000','hex'),Buffer.from('Example\0')])
for(const [name,data,position,pattern] of [
  ['PNG compressed text',insertPNG('zTXt',Buffer.concat([Buffer.from('Author\0\0'),deflateSync('Example')])),37,/zTXt/],
  ['PNG EXIF',insertPNG('eXIf',software),37,/Software/],
  ['JPEG comment',insertJPEG(254,Buffer.from('Example')),2,/comment/],
  ['JPEG little-endian EXIF',insertJPEG(225,Buffer.concat([Buffer.from('Exif\0\0'),software])),2,/Software/]
]){
  test(name+' has a byte-accurate finding without echoing field contents',()=>{
    const r=audit(data)
    assert.equal(r.status,'complete')
    assert.equal(r.findings[0].offset,position)
    assert.match(r.findings[0].evidence,pattern)
    assert.doesNotMatch(JSON.stringify(r),/Example/)
  })
}
test('An error after a valid finding retains the finding and prevents success',()=>{
  const r=audit(load('metadata/coordinates.jpg').subarray(0,-2))
  assert.equal(r.risk,'high')
  assert.equal(r.status,'incomplete')
  assert.match(r.findings[0].evidence,/GPS/)
})
test('Directory and verification fail closed on actual damaged samples',t=>{
  mkdirSync(join(root,'.tmp'),{recursive:true})
  const dir=mkdtempSync(join(root,'.tmp','damaged-'))
  t.after(()=>rmSync(dir,{force:true,recursive:true}))
  for(const file of ['clean/divider.pdf','clean/pixels.png','metadata/coordinates.jpg']){
    const path=join(dir,file.split('/')[1])
    writeFileSync(path,load(file).subarray(0,-12))
    const p=spawnSync(process.execPath,['bin/redaction-audit.mjs','verify',path,'--json'],{cwd:root,encoding:'utf8'})
    assert.equal(p.status,2)
    assert.equal(JSON.parse(p.stdout)[0].status,'incomplete')
  }
  const p=spawnSync(process.execPath,['bin/redaction-audit.mjs','scan',dir,'--json'],{cwd:root,encoding:'utf8'})
  assert.equal(p.status,2)
  assert.equal(JSON.parse(p.stdout).length,3)
})
