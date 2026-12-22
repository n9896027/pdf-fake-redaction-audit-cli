import { inflateSync } from 'node:zlib'

const fail = () => { throw Error('Unrecognized or incomplete PDF structure') }
const check = ok => { if (!ok) fail() }
const integer = x => Number.isSafeInteger(x) && x >= 0
const space = /[\x00\t\n\f\r ]/
const delimiter = /[\x00\t\n\f\r ()<>{}\[\]\/%]/
const number = /^[+-]?(?:\d+\.?\d*|\.\d+)$/

// Latin-1 preserves a one-to-one mapping between code units and byte offsets.
// A token retains its start position, even inside nested arrays and dictionaries.
class Reader {
  constructor(s, at=0) { this.s=s; this.i=at; this.count=0 }
  skip(){
    while(this.i<this.s.length) {
      if(space.test(this.s[this.i])) this.i++
      else if(this.s[this.i]==='%'){
        while(this.i<this.s.length && !/[\r\n]/.test(this.s[this.i])) this.i++
      } else break
    }
    return this.i
  }
  word(){
    const start=this.skip()
    while(this.i<this.s.length && !delimiter.test(this.s[this.i])) this.i++
    check(this.i>start)
    return this.s.slice(start,this.i)
  }
  uint(){
    const w=this.word()
    check(/^\d+$/.test(w) && integer(+w))
    return +w
  }
  value(depth=0){
    check(depth<48 && ++this.count<=250000)
    const at=this.skip(), s=this.s, c=s[at]
    check(at<s.length)
    if(c==='/'){
      this.i++
      while(this.i<s.length && !delimiter.test(s[this.i])) this.i++
      return {kind:'name',at,v:s.slice(at+1,this.i).replace(/#([0-9a-f]{2})/gi,(_,h)=>String.fromCharCode(parseInt(h,16)))}
    }
    if(c==='('){
      this.i++
      let balance=1
      while(this.i<s.length && balance){
        const t=s[this.i++]
        if(t==='\\') this.i++
        else if(t==='(') balance++
        else if(t===')') balance--
      }
      check(!balance)
      return {kind:'string',at,length:this.i-at-2}
    }
    if(s.startsWith('<<',at)){
      this.i+=2
      const v=new Map()
      while(!s.startsWith('>>',this.skip())){
        const key=this.value(depth+1)
        check(key.kind==='name' && !v.has(key.v))
        v.set(key.v,{...this.value(depth+1),keyAt:key.at})
      }
      this.i+=2
      return {kind:'dict',at,v}
    }
    if(c==='<'){
      const end=s.indexOf('>',at+1)
      check(end>at && !/[^\da-f\s]/i.test(s.slice(at+1,end)))
      this.i=end+1
      return {kind:'string',at,length:Math.ceil(s.slice(at+1,end).replace(/\s/g,'').length/2)}
    }
    if(c==='['){
      this.i++
      const v=[]
      while(s[this.skip()]!==']') v.push(this.value(depth+1))
      this.i++
      return {kind:'array',at,v}
    }
    const w=this.word()
    if(number.test(w)){
      // References are allowed only in object values, never in paint commands.
      if(!this.paint && /^\d+$/.test(w)){
        const re=/[\s\x00]+(\d+)[\s\x00]+R(?=[\s\x00<>\[\]\/%()]|$)/y
        re.lastIndex=this.i
        const m=re.exec(s)
        if(m){this.i=re.lastIndex; return {kind:'ref',at,v:+w,gen:+m[1]}}
      }
      check(Number.isFinite(+w))
      return {kind:'number',at,v:+w}
    }
    check(this.paint || ['true','false','null'].includes(w))
    return {kind:'word',at,v:w}
  }
}
const get = (d,k) => d?.kind==='dict' ? d.v.get(k) : undefined
const val = (d,k) => get(d,k)?.v
const array = a => {check(a?.kind==='array');return a.v}

function readFile(data,hit) {
  const s=data.toString('latin1')
  const last=/startxref\s+(\d+)\s+%%EOF\s*$/.exec(s.slice(-2048))
  check(last && /^%PDF-\d\.\d/.test(s))
  let at=+last[1], root, previous
  const index=new Map(), visited=new Set()
  let entries=0
  while(at!==undefined){
    check(integer(at) && at<s.length && !visited.has(at) && visited.size<128)
    visited.add(at)
    const r=new Reader(s,at)
    check(r.word()==='xref')
    const section=new Set()
    while(!s.startsWith('trailer',r.skip())){
      const first=r.uint(), count=r.uint()
      entries+=count
      check(entries<=100000)
      for(let n=first;n<first+count;n++){
        check(integer(n) && !section.has(n)); section.add(n)
        const start=r.uint(), gen=r.uint(), state=r.word()
        check(state==='f'||state==='n')
        if(state==='n'){
          const test=new Reader(s,start)
          check(start<at && test.uint()===n && test.uint()===gen && test.word()==='obj')
          if(index.has(n) && index.get(n)?.start!==start){
            hit('revision',start,n,'Superseded object retained in an earlier cross-reference table')
          }
        }
        if(!index.has(n)) index.set(n,state==='n'?{start,gen}:null)
      }
    }
    check(r.word()==='trailer')
    const trailer=r.value()
    check(trailer.kind==='dict' && !get(trailer,'Encrypt') && !get(trailer,'XRefStm'))
    root??=get(trailer,'Root')
    previous??=get(trailer,'Prev')
    check(r.word()==='startxref' && r.uint()===at && /^\s+%%EOF(?:\s|$)/.test(s.slice(r.i,r.i+128)))
    const next=val(trailer,'Prev')
    check(next===undefined || (integer(next) && next<at))
    at=next
  }
  if(previous) hit('revision',previous.keyAt,null,'Incremental update chain retains earlier file bytes',true)
  const cache=new Map(), resolving=new Set(), ranges=[]
  function resolve(obj){
    if(obj?.kind!=='ref') return obj
    const id=obj.v, entry=index.get(id)
    check(entry && entry.gen===obj.gen && !resolving.has(id) && resolving.size<48)
    if(cache.has(id)) return cache.get(id)
    resolving.add(id)
    const r=new Reader(s,entry.start)
    r.uint();r.uint();r.word()
    const node={...r.value(),id}
    check(node.kind!=='ref')
    if(s.startsWith('stream',r.skip())){
      const anchor=r.i
      check(node.kind==='dict' && r.word()==='stream')
      const eol=/^[ \t]*(\r\n|\n)/.exec(s.slice(r.i,r.i+128))
      check(eol)
      const start=r.i+eol[0].length
      const length=resolve(get(node,'Length'))?.v
      check(integer(length) && start+length<=s.length)
      node.stream={anchor,start,data:data.subarray(start,start+length)}
      r.i=start+length
      check(r.word()==='endstream')
    }
    check(r.word()==='endobj')
    check(!['ObjStm','XRef'].includes(val(node,'Type')))
    ranges.push([entry.start,r.i])
    resolving.delete(id); cache.set(id,node)
    return node
  }
  for(const [v,e] of index) if(e) resolve({kind:'ref',v,gen:e.gen})
  // Extra EOF markers between objects can indicate an unlinked earlier copy.
  let cursor=0
  for(const [start,end] of ranges.sort((a,b)=>a[0]-b[0])){
    check(start>=cursor)
    if(!previous && s.slice(cursor,start).includes('%%EOF')) fail()
    cursor=end
  }
  check(previous || !s.slice(cursor,last.index+Math.max(0,s.length-2048)).includes('%%EOF'))
  const catalog=resolve(root)
  check(val(catalog,'Type')==='Catalog')
  return {catalog,resolve,objects:cache}
}

function paintPage(contents, hit, budget){
  let state={dark:true, x:0,y:0,sx:1,sy:1, size:12,leading:0}
  let tx=0, lx=0, ty=0, inText=false, rects=[], lines=[], stack=[]
  function move(x,y){ lx+=x;tx=lx;ty+=y }
  function draw(arg,stream,position) {
    check(inText)
    const chunks=arg?.kind==='array'?arg.v:[arg]
    let len=0
    for(const part of chunks){
      check(['number','string'].includes(part?.kind))
      len+=part.length||0
    }
    if(!len) return
    const {x,y,sx,sy,size}=state
    const end=tx+len*size*0.56
    const left=x+sx*tx, right=x+sx*end
    lines.push({min:Math.min(left,right),max:Math.max(left,right),y:y+sy*(ty+size*0.3),...position,object:stream.id})
    tx=end
  }
  for(const node of contents){
    check(node?.stream)
    const {data,start,anchor}=node.stream
    let filter=get(node,'Filter')
    if(filter?.kind==='array') { check(filter.v.length===1); filter=filter.v[0] }
    check(!filter || (filter.v==='FlateDecode' && !get(node,'DecodeParms')))
    const raw=filter?inflateSync(data,{maxOutputLength:16*1024*1024}):data
    budget.bytes-=raw.length; check(budget.bytes>=0)
    const r=new Reader(raw.toString('latin1'));r.paint=true
    const pos=at=>filter?{offset:anchor,decodedOffset:at}:{offset:start+at}
    let args=[]
    while(r.skip()<raw.length){
      const t=r.value()
      if(t.kind!=='word'){args.push(t);check(args.length<=128);continue}
      const op=t.v
      const nums=n=>{
        check(args.length===n && args.every(a=>a.kind==='number'))
        return args.map(a=>a.v)
      }
      switch(op){
        case 'q': stack.push({...state});break
        case 'Q': check(stack.length); state=stack.pop();break
        case 'cm': {
          const [a,b,c,d,e,f]=nums(6);check(!b && !c && a && d)
          state.x+=e*state.sx;state.y+=f*state.sy;state.sx*=a;state.sy*=d;break
        }
        case 'g':state.dark=nums(1)[0]<=0.12;break
        case 'rg':state.dark=nums(3).every(n=>n<=0.12);break
        case 'k':state.dark=nums(4)[3]>=0.88;break
        case 'BT':check(!inText);inText=true;tx=lx=ty=0;break
        case 'ET':check(inText);inText=false;break
        case 'Tf':check(args.length===2 && args[1].kind==='number');state.size=Math.abs(args[1].v);break
        case 'Tm': {
          const [a,b,c,d,x,y]=nums(6);check(a===1 && d===1 && !b && !c);tx=lx=x;ty=y;break
        }
        case 'Td': case 'TD': {
          const [x,y]=nums(2); if(op==='TD') state.leading=-y
          move(x,y); break
        }
        case 'TL':state.leading=nums(1)[0];break
        case 'T*':move(0,-state.leading);break
        case "'":case '"':move(0,-state.leading);draw(args.at(-1),node,pos(t.at));break
        case 'Tj':case 'TJ':draw(args[0],node,pos(t.at));break
        case 're': {
          const [x,y,w,h]=nums(4)
          const ax=state.x+state.sx*x, ay=state.y+state.sy*y
          const bx=ax+state.sx*w, by=ay+state.sy*h
          rects.push({x:Math.min(ax,bx),right:Math.max(ax,bx),y:Math.min(ay,by),top:Math.max(ay,by),...pos(t.at),object:node.id})
          break
        }
        case 'f':case 'F':case 'f*':case 'B':case 'B*':case 'b':case 'b*':
          if(state.dark) for(const box of rects){
            budget.pairs-=lines.length;check(budget.pairs>=0)
            const under=lines.find(line=>line.y>box.y && line.y<box.top && line.min<box.right && line.max>box.x)
            if(under) hit('overlay',box.offset,box.object,'Dark rectangle filled after overlapping text',false,
              {...(box.decodedOffset===undefined?{}:{decodedOffset:box.decodedOffset}),
               text:{object:under.object,offset:under.offset,...(under.decodedOffset===undefined?{}:{decodedOffset:under.decodedOffset})}})
          }
          rects=[];break
        case 'S':case 's':case 'n':rects=[];break
        case 'G':case 'RG':case 'K':case 'w':case 'J':case 'j':case 'M':case 'd':
        case 'm':case 'l':case 'h':case 'c':case 'v':case 'y':case 'ri':case 'i':break
        default:fail()
      }
      args=[]
    }
    check(!args.length)
  }
  check(!stack.length && !inText)
}

export function inspectPDF(data,hit){
  const {catalog,resolve,objects}=readFile(data,hit)
  const list=a=>array(resolve(a)).map(resolve)
  const seen=new Set(), fields=new Set(), budget={bytes:32*1024*1024,pairs:2000000}
  function field(d,owner,depth=0) {
    check(depth<48 && d?.kind==='dict')
    if(fields.has(d)) return
    fields.add(d)
    for(const k of ['DV','V']){
      const key=get(d,k), v=resolve(key)
      if(v && v.length!==0 && !(v.kind==='word' && v.v==='null')){
        hit('form',key.keyAt,d.id??owner,'Interactive field retains '+(k==='DV'?'a default value':'a current value'))
      }
    }
    if(get(d,'Kids')) for(const kid of list(get(d,'Kids'))) field(kid,d.id??owner,depth+1)
  }
  const form=resolve(get(catalog,'AcroForm'))
  if(form){
    check(!get(form,'XFA'))
    for(const item of list(get(form,'Fields'))) field(item,form.id??catalog.id)
  }
  const notes=new Set()
  function annotation(d,owner) {
    check(d?.kind==='dict')
    if(notes.has(d)) return
    notes.add(d)
    if(val(d,'Subtype')==='Widget'){
      field(d,owner)
      if(get(d,'Parent')) field(resolve(get(d,'Parent')),owner)
      return
    }
    const content=get(d,'Contents')??get(d,'RC')
    if(!content && val(d,'Subtype')==='Popup' && get(resolve(get(d,'Parent')),'Popup')?.v===d.id) return
    if(content || val(d,'Subtype')==='Popup' || get(d,'Popup')){
      const flags=val(d,'F')||0
      const popup=get(d,'Popup') || val(d,'Subtype')==='Popup'
      hit('annotation',content?.keyAt??get(d,'Subtype').keyAt,d.id??owner,
        (flags&35?'Hidden or non-viewing':'Reviewable')+' annotation'+(popup?' with popup':'')+(content?' retaining content':''))
    }
  }
  function page(d,depth=0) {
    check(depth<48 && d && !seen.has(d));seen.add(d)
    if(val(d,'Type')==='Pages'){
      for(const child of list(get(d,'Kids'))) page(child,depth+1)
      return
    }
    check(val(d,'Type')==='Page')
    if(get(d,'Annots')) for(const a of list(get(d,'Annots'))) annotation(a,d.id)
    const c=resolve(get(d,'Contents'))
    if(c) paintPage(c.kind==='array'?list(c):[c],hit,budget)
  }
  page(resolve(get(catalog,'Pages')))
  check([...seen].some(d=>val(d,'Type')==='Page'))
  for(const d of objects.values()) {
    if(val(d,'Type')==='Annot' && !notes.has(d)) annotation(d,d.id)
    if(get(d,'FT') && !fields.has(d)) field(d,d.id)
    if(val(d,'Type')==='Page') check(seen.has(d))
  }
}
