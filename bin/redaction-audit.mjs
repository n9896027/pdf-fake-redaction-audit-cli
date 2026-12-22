#!/usr/bin/env node
import { scanDirectoryOrFile,scanFile } from '../lib/audit.mjs'
import { bench } from '../lib/bench.mjs'

const help = `redaction-audit  •  Local PDF and image privacy checks

  redaction-audit scan <file|directory> [--json]
  redaction-audit verify <file> [--json]
  redaction-audit bench [--json]

scan reports findings without blocking. verify exits 1 on high risk.
Both exit 2 on incomplete inspection or bad input. Offsets start at zero.
bench writes dist/benchmark.json and dist/dashboard.html. A mismatch exits 1.
A clear result covers only the documented checks. Always review the export.`
const args=process.argv.slice(2)
const json=args.includes('--json')
if(json) args.splice(args.indexOf('--json'),1)
const [cmd,path]=args
function output(result){
  if(json) console.log(JSON.stringify(result,null,2))
  else for(const r of result) {
    console.log(JSON.stringify(r.file)+'  '+(r.format??'?')+'  '+r.risk.toUpperCase()+'  '+r.status)
    if(r.reason) console.log('  '+r.reason+'. '+r.advice)
    for(const f of r.findings){
      const object=f.object===null?'':' • object '+f.object
      const decoded=f.decodedOffset===undefined?'':' • decoded +'+f.decodedOffset
      console.log('  '+f.type+' • byte '+f.offset+object+decoded+' • '+f.evidence)
      console.log('  '+f.advice)
    }
  }
}
try {
  if(args.length===1 && ['--help','-h','help'].includes(cmd)) console.log(help)
  else if(args.length===1 && cmd==='bench'){
    const s=bench()
    console.log(json?JSON.stringify(s,null,2):
      'Detected '+s.detected+'/'+s.positive+' • exact '+s.exact+'/'+s.positive+
      ' • false positives '+s.falsePositives+'/'+s.controls+' • incomplete '+s.incomplete+
      '\ndist/benchmark.json\ndist/dashboard.html')
    process.exitCode=s.passed?0:1
  } else if(args.length===2 && ['scan','verify'].includes(cmd) && path && !path.startsWith('--')){
    const rows=cmd==='scan'?scanDirectoryOrFile(path):[scanFile(path)]
    output(rows)
    process.exitCode=rows.some(r=>r.status!=='complete')?2:cmd==='verify' && rows[0].findings.length?1:0
  } else {
    console.error(json?'{"error":"Invalid arguments"}':help)
    process.exitCode=2
  }
} catch {
  console.error(json?'{"error":"Operation failed"}':'Operation failed. Check inputs, fixture hashes and output permissions.')
  process.exitCode=2
}
