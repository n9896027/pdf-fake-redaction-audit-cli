import { readFileSync, writeFileSync, mkdirSync, lstatSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { audit,classes } from './audit.mjs'

export const root=fileURLToPath(new URL('../',import.meta.url))
function ensure(test){ if(!test) throw Error('Invalid benchmark inputs') }
export function measure(records,read){
  ensure(Array.isArray(records) && records.length===30)
  const names=new Set(), hashes=new Set()
  const cases=records.map(({file,note,expected,sha256})=>{
    ensure(/^[a-z]+\/[a-z-]+\.(pdf|png|jpg)$/.test(file) && !names.has(file) && !hashes.has(sha256))
    names.add(file);hashes.add(sha256)
    const category=file.split('/')[0]
    ensure(category==='clean'?expected===null:Object.hasOwn(classes,category) && expected?.type===category)
    const data=read(file)
    ensure(createHash('sha256').update(data).digest('hex')===sha256)
    const result=audit(data,file), {findings,status}=result
    const exact=status==='complete' && (expected===null?findings.length===0:
      findings.length===1 && findings[0].risk==='high' &&
      Object.entries(expected).every(([k,v])=>findings[0][k]===v))
    return {...result,note,bytes:data.length,sha256,expected,exact,category}
  })
  const groups=[...Object.keys(classes),'clean'].map(id=>{
    const rows=cases.filter(x=>x.category===id)
    ensure(rows.length===5)
    return {id,label:classes[id]?.[0]??'Clean controls',count:rows.length,
      flagged:rows.filter(x=>x.findings.length).length,matched:rows.filter(x=>x.exact).length}
  })
  const risks=cases.filter(x=>x.expected)
  const detected=risks.filter(x=>x.findings.some(f=>f.type===x.category)).length
  const falsePositives=groups.at(-1).flagged
  const exact=risks.filter(x=>x.exact).length
  const incomplete=cases.filter(x=>x.status!=='complete').length
  return {summary:{samples:cases.length,positive:risks.length,controls:5,detected,exact,falsePositives,
    detectionRate:detected/risks.length,falsePositiveRate:falsePositives/5,incomplete,
    passed:cases.every(x=>x.exact)},groups,cases}
}
export function render(report) {
  const template=readFileSync(join(root,'lib/dashboard.html'),'utf8')
  return template.replace('/*DATA*/',()=>JSON.stringify(report).replaceAll('<','\\u003c'))
}
export function bench(){
  const path=join(root,'corpus')
  const records=JSON.parse(readFileSync(join(path,'truth.json'),'utf8'))
  const report=measure(records,file=>{
    const src=join(path,file)
    ensure(lstatSync(src).isFile() && lstatSync(src).size<=16*1024*1024)
    return readFileSync(src)
  })
  const dist=join(root,'dist')
  mkdirSync(dist,{recursive:true})
  writeFileSync(join(dist,'benchmark.json'),JSON.stringify(report,null,2)+'\n')
  writeFileSync(join(dist,'dashboard.html'),render(report))
  return report.summary
}
