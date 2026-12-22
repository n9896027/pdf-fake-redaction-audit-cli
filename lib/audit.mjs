import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { inspectPDF } from './pdf.mjs'
import { inspectPNG,inspectJPEG } from './images.mjs'

export const classes={
  overlay:['Text overlays','Apply true redactions that remove text. Export a new copy and check text selection and rendering.'],
  annotation:['Annotations','Remove review comments and linked popups on a copy. Inspect the annotation list again.'],
  revision:['Old revisions','Rewrite to a new file without incremental history. Preserve the signed original separately.'],
  form:['Form values','Clear current and default values, then flatten only the intended appearance in a new copy.'],
  metadata:['Image metadata','Strip ancillary metadata from an export. Check orientation, colors and the resulting tags.']
}
const limit=16*1024*1024
function incomplete(file,reason,format=null,findings=[]) {
  return {file,format,status:'incomplete',risk:findings.length?'high':'unknown',findings,reason,
    advice:'Hold for manual review. Check the format and open a trusted copy in a full document or image inspector.'}
}
export function audit(data,file='input') {
  const findings=[]
  let format=null
  function hit(type,offset,object,evidence,fallback=false,details={}) {
    if(fallback && findings.some(x=>x.type===type)) return
    if(findings.length>=1000) throw Error('Finding limit')
    findings.push({type,risk:'high',offset,object,evidence,...details,advice:classes[type][1]})
  }
  if(data.length>limit) return incomplete(file,'File exceeds 16 MiB')
  try {
    if(data.toString('latin1',0,5)==='%PDF-'){
      format='PDF';inspectPDF(data,hit)
    } else if(data.toString('hex',0,8)==='89504e470d0a1a0a'){
      format='PNG';inspectPNG(data,hit)
    } else if(data.toString('hex',0,2)==='ffd8'){
      format='JPEG';inspectJPEG(data,hit)
    } else return incomplete(file,'Unsupported file signature')
  } catch {
    return incomplete(file,'Malformed, unsupported or over inspection limits',format,findings)
  }
  return {file,format,status:'complete',risk:findings.length?'high':'none',findings}
}
export function scanFile(file){
  try {
    const info=lstatSync(file)
    if(!info.isFile()) return incomplete(file,'Expected a regular file')
    if(info.size>limit) return incomplete(file,'File exceeds 16 MiB')
    return audit(readFileSync(file),file)
  } catch {return incomplete(file,'Unable to read input')}
}
export function scanDirectoryOrFile(path){
  const results=[]
  function visit(file,level){
    try {
      const info=lstatSync(file)
      if(info.isDirectory()){
        if(level>32) throw Error()
        for(const name of readdirSync(file).sort()){
          if(name.startsWith('.')) continue
          const child=join(file,name)
          if(/\.(?:pdf|png|jpe?g)$/i.test(name) || lstatSync(child).isDirectory()) visit(child,level+1)
        }
      } else results.push(scanFile(file))
    } catch {results.push(incomplete(file,'Directory traversal or read failed'))}
  }
  visit(path,0)
  return results.length ? results : [incomplete(path,'No supported inputs found')]
}
