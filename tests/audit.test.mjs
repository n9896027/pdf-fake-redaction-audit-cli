import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync,writeFileSync,mkdirSync,rmSync,symlinkSync,mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { inflateSync,crc32 } from 'node:zlib'
import { audit,scanFile,scanDirectoryOrFile } from '../lib/audit.mjs'
import { root,measure,render } from '../lib/bench.mjs'

const load=file=>readFileSync(join(root,'corpus',file))
const truth=JSON.parse(load('truth.json'))
const cli=(...args)=>spawnSync(process.execPath,['bin/redaction-audit.mjs',...args],{cwd:root,encoding:'utf8'})
function replace(data,from,to) {
  assert.equal(from.length,to.length)
  const buf=Buffer.from(data), start=buf.indexOf(from)
  assert.ok(start>=0)
  buf.write(to,start,'latin1')
  return buf
}

for(const {file,expected} of truth) test('Fixture and verify exit • '+file,()=>{
  const data=load(file), result=audit(data,'unnamed')
  assert.equal(result.status,'complete')
  assert.equal(result.findings.length,expected?1:0)
  const proc=cli('verify','corpus/'+file,'--json')
  assert.equal(proc.status,expected?1:0)
  assert.deepEqual(JSON.parse(proc.stdout)[0].findings,result.findings)
  assert.doesNotMatch(proc.stdout,/FICTIONAL|Synthetic Reporter|Fictional Desk|Example Editor/i)
  if(!expected) return assert.equal(result.risk,'none')
  assert.equal(result.risk,'high')
  const [f]=result.findings
  for(const [key,v] of Object.entries(expected)) assert.equal(f[key],v)
  assert.ok(f.advice.length>20)
  const tail=data.subarray(f.offset)
  if(f.type==='overlay'){
    assert.ok(f.text.object && f.text.offset<=f.offset)
    if(f.decodedOffset!=null){
      assert.equal(tail.toString('ascii',0,7),'stream\n')
      const raw=inflateSync(tail.subarray(7))
      assert.equal(raw.toString('ascii',f.decodedOffset,f.decodedOffset+2),'re')
      assert.equal(raw.toString('ascii',f.text.decodedOffset,f.text.decodedOffset+2),'Tj')
    } else {
      assert.equal(tail.toString('ascii',0,2),'re')
      assert.match(data.toString('ascii',f.text.offset,f.text.offset+2),/^T[jJ]$/)
    }
  }
  if(f.type==='annotation') assert.match(tail.toString('latin1'),/^\/Contents\b/)
  if(f.type==='form') assert.match(tail.toString('latin1'),/^\/D?V\b/)
  if(f.type==='revision'){
    assert.ok(tail.toString('latin1').startsWith(f.object+' 0 obj'))
    assert.match(tail.subarray(0,tail.indexOf('endobj')).toString('latin1'),/FICTIONAL/)
  }
  if(f.type==='metadata'){
    if(file.endsWith('jpg')) assert.equal(tail.readUInt16BE(0),0xffe1)
    else assert.match(tail.toString('ascii',0,4),/^(?:iTXt|tEXt)$/)
    if(file.includes('coordinates')) assert.match(f.evidence,/GPS/)
    if(/packet|creator/.test(file)) assert.match(f.evidence,/XMP/)
    if(file.includes('software')) assert.match(f.evidence,/Software/)
  }
})
test('Benchmark checks all classes, all offsets and independent hashes',()=>{
  const result=measure(truth,load)
  assert.equal(result.summary.passed,true)
  assert.equal(result.summary.exact,25)
  assert.equal(result.summary.falsePositives,0)
  assert.equal(result.groups.length,6)
  assert.throws(()=>measure([],load))
  assert.throws(()=>measure(truth,()=>Buffer.alloc(0)))
  const changed=structuredClone(truth)
  changed[0].expected.offset++
  assert.equal(measure(changed,load).summary.passed,false)
  changed[0].file='../outside'
  assert.throws(()=>measure(changed,load))
})
test('No results from file names or file extensions',()=>{
  assert.equal(audit(load('clean/pixels.png'),'overlay.pdf').risk,'none')
  assert.equal(audit(load('form/source.pdf'),'pixels.png').risk,'high')
})
test('A dark rectangle must be filled and intersect earlier text',()=>{
  const sample=load('overlay/invoice.pdf')
  for(const [a,b] of [['re f\n\nendstream','re S\n\nendstream'],['40 161','40 101'],['0 g 40','1 g 40']]){
    const r=audit(replace(sample,a,b))
    assert.equal(r.status,'complete')
    assert.equal(r.risk,'none')
  }
})
test('Different text and coordinates still trigger',()=>{
  let sample=replace(load('overlay/invoice.pdf'),'FICTIONAL','SYNTHETIC')
  sample=replace(sample,'48 166','75 166')
  assert.equal(audit(sample).findings[0].type,'overlay')
})
test('Valid syntax terms inside text are not structure',()=>{
  assert.equal(audit(load('clean/manual.pdf')).risk,'none')
})
test('Missing, unknown or truncated input is never cleared',()=>{
  for(const sample of [Buffer.from(''),Buffer.from('%PDF-1.6'),Buffer.from('plain'),...truth.map(x=>load(x.file).subarray(0,-8))]){
    assert.equal(audit(sample).status,'incomplete')
  }
  for(const args of [['verify','missing.pdf'],['verify','corpus'],['verify','README.md'],['scan'],['bench','extra'],['verify','x','y']]){
    assert.equal(cli(...args).status,2)
  }
})
test('Unknown operators, broken xrefs, cycles and damaged streams stop verification',()=>{
  const sample=load('clean/bar.pdf')
  const broken=[replace(sample,'re f','re Z'),replace(sample,'xref\n','oops\n'),
    replace(sample,'/Kids [3','/Kids [2'),replace(sample,'/Root','/Fake'),
    replace(load('overlay/contract.pdf'),'FlateDecode','OtherDecode')]
  for(const b of broken) assert.equal(audit(b).status,'incomplete')
})
test('PNG CRC or invalid pixel stream fails, including with valid chunk CRC',()=>{
  const sample=load('clean/pixels.png')
  const p=sample.indexOf('IDAT'),end=p+4+sample.readUInt32BE(p-4)
  sample[p+4]^=1
  assert.equal(audit(sample).status,'incomplete')
  sample.writeUInt32BE(crc32(sample.subarray(p,end)),end)
  assert.equal(audit(sample).status,'incomplete')
})
test('Oversize, corrupt EXIF and trailing garbage are held',()=>{
  const jpg=load('metadata/coordinates.jpg')
  for(const sample of [Buffer.alloc(16*1024*1024+1),replace(jpg,'MM','XX'),
    Buffer.concat([load('clean/grayscale.jpg'),Buffer.from('tail')])]){
    assert.equal(audit(sample).status,'incomplete')
  }
})
test('Directory scan is read-only and rejects links and unreadable inputs',t=>{
  mkdirSync(join(root,'.tmp'),{recursive:true})
  const path=mkdtempSync(join(root,'.tmp','files-'))
  t.after(()=>rmSync(path,{recursive:true,force:true}))
  assert.equal(scanDirectoryOrFile(path)[0].status,'incomplete')
  writeFileSync(join(path,'input.PDF'),load('form/invoice.pdf'))
  symlinkSync('input.PDF',join(path,'other.pdf'))
  assert.equal(scanFile(join(path,'other.pdf')).status,'incomplete')
  assert.equal(cli('scan',path).status,2)
  assert.deepEqual(readFileSync(join(path,'input.PDF')),load('form/invoice.pdf'))
})
test('Scan reports all supported files. A finding alone does not break scan',()=>{
  const r=cli('scan','corpus','--json')
  assert.equal(r.status,0)
  const all=JSON.parse(r.stdout)
  assert.equal(all.length,30)
  assert.equal(all.filter(x=>x.risk==='high').length,25)
  assert.match(cli('--help').stdout,/verify/)
  assert.match(cli('scan','corpus/form/brief.pdf').stdout,/byte \d+.*object 7/)
})
test('Dashboard protects the script boundary and contains no remote assets',()=>{
  const report=measure(truth,load)
  report.cases[0].note='</script><img src=x>'
  const html=render(report)
  assert.doesNotMatch(html,/<img src=x>|<script.*?src=|<link |@import|url\(|\p{Script=Han}/u)
  assert.equal(html.split('</script>').length,2)
})
