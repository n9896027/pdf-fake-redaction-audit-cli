// Independent writer. Record byte positions as structures are serialized.
import { mkdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { crc32, deflateSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'

const bytes = s => Buffer.from(s, 'latin1')
const join = (...parts) => Buffer.concat(parts.map(p => typeof p === 'string' ? bytes(p) : p))
const u16 = x => { const b = Buffer.alloc(2); b.writeUInt16BE(x); return b }
const u32 = x => { const b = Buffer.alloc(4); b.writeUInt32BE(x); return b }
const corpus = fileURLToPath(new URL('../corpus/', import.meta.url))
const records = []
function save(file, data, expected, note) {
  mkdirSync(corpus + file.split('/')[0], {recursive:true})
  writeFileSync(corpus + file, data)
  records.push({file, note, sha256:createHash('sha256').update(data).digest('hex'), expected})
}

const pageHead = '0.04 0.22 0.24 rg 0 324 432 36 re f\n' +
  '1 g BT /F1 12 Tf 24 338 Td (ARCHIVE    /    SYNTHETIC DOCUMENT) Tj ET\n' +
  '0 g BT /F1 19 Tf 24 272 Td (Release copy) Tj ET\n' +
  '0.2 g BT /F1 10 Tf 24 26 Td (Training material   /   No personal data) Tj ET\n0 g\n'
function stream(content, compressed=false) {
  const raw = bytes(content)
  const data = compressed ? deflateSync(raw) : raw
  return join('<< /Length '+data.length+(compressed?' /Filter /FlateDecode':'')+' >>\nstream\n', data, '\nendstream')
}
function pdf({body='', extras=[], annots='', form='', replace, split='', zip=false, target}) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R '+form+' >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 432 360] /Resources << /Font << /F1 5 0 R >> >> /Contents '+
      (split?'[4 0 R 6 0 R]':'4 0 R')+' '+annots+' >>',
    stream(pageHead+body,zip),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...(split?[stream(split)]:extras)
  ]
  let data = bytes('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n')
  let prev = 0, expected = null
  function revision(first, list) {
    const offsets = []
    list.forEach((val,i)=>{
      const id = i+first
      const offset = data.length
      offsets.push(offset)
      const prefix = id+' 0 obj\n'
      if (target && target.object===id && !prev) {
        const {type, token} = target
        const index = token ? bytes(val)[target.type==='overlay' && !zip?'lastIndexOf':'indexOf'](bytes(token)) : 0
        if (index < 0) throw Error('Missing fixture anchor')
        expected = {type, object:id, offset:token ? offset+prefix.length+index : offset}
        if (zip) expected.decodedOffset = bytes(pageHead+body).lastIndexOf(bytes('re '))
      }
      data = join(data,prefix,val,'\nendobj\n')
    })
    const at = data.length
    const head = prev ? '0 1\n0000000000 65535 f \n'+first+' '+list.length+'\n' : '0 '+(list.length+1)+'\n0000000000 65535 f \n'
    const rows = offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')
    data = join(data,'xref\n'+head+rows+'trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R'+
      (prev?' /Prev '+prev:'')+' >>\nstartxref\n'+at+'\n%%EOF\n')
    prev=at
  }
  revision(1, objects)
  if (replace!==undefined) revision(4,[stream(pageHead+replace)])
  return {data,expected}
}
function document(folder,name,opts,note) {
  const {data,expected} = pdf(opts)
  save(folder+'/'+name+'.pdf',data,expected,note)
}
const names = ['invoice','brief','source','payroll','contract']
const l = (s,y=180) => 'BT /F1 14 Tf 48 '+y+' Td ('+s+') Tj ET\n'
for(let i=0;i<5;i++){
  const name = names[i]
  const label = 'FICTIONAL-'+name.toUpperCase()+'-0'+(i+1)
  const y = 166+i*9
  const rect = ['0 g','0 0 0 rg','1 1 1 1 k','0 g','0.03 g'][i]+' 40 '+(y-5)+' 255 22 re '+['f','f*','F','f','f'][i]+'\n'
  const line = [l(label,y), 'BT /F1 14 Tf 1 0 0 1 48 '+y+' Tm [('+label+') 10 ( X)] TJ ET\n',
    'BT /F1 14 Tf 48 '+y+' Td <'+bytes(label).toString('hex')+'> Tj ET\n',l(label,y),l(label,y)][i]
  document('overlay',name,{body:line+(i===3?'':rect),split:i===3?rect:'',zip:i===4,
    target:{type:'overlay',object:i===3?6:4,token:i===4?'stream\n':'re '}},
    ['Black fill after literal text','RGB fill over a text array','CMYK fill over hexadecimal text',
      'Separate text and paint streams','Compressed text and rectangle'][i])

  const popup = i===1 || i===4
  const subtype = ['Text','Text','FreeText','Text','Text'][i]
  const extra = popup?' /Popup 7 0 R':i===2?' /DA (/F1 10 Tf 0 g)':''
  const annotation = '<< /Type /Annot /Subtype /'+subtype+' /Rect [40 120 210 150] /P 3 0 R /F '+
    [2,2,32,3,32][i]+' /Contents ('+label+')'+extra+' >>'
  const extras = [annotation]
  if(popup) extras.push('<< /Type /Annot /Subtype /Popup /Parent 6 0 R /Rect [90 70 310 180] /F 2 /Open false /P 3 0 R >>')
  document('annotation',name,{body:l('Public summary'),annots:' /Annots [6 0 R '+(popup?'7 0 R':'')+']',extras,
    target:{type:'annotation',object:6,token:'/Contents'}},
    ['Hidden sticky note','Hidden note with closed popup','NoView free text','Invisible hidden comment','NoView popup parent'][i])

  document('revision',name,{body:l('Prior draft '+label,y),replace:l(['Approved','Withdrawn','Edited','Reissued','Filed'][i]),
    target:{type:'revision',object:4}},'Replaced page stream retains a prior '+name+' draft')

  const value = ['/V ('+label+')','/DV ('+label+')','/V () /DV ('+label+')','/V <'+bytes(label).toString('hex')+'>','/DV ('+label+')'][i]
  const field = '/FT /Tx /T (record'+i+') '+value
  const widget = '/Type /Annot /Subtype /Widget /P 3 0 R /F 2 /Rect [20 60 190 100]'
  const tree = i>=3
  document('form',name,{body:l('Field withheld'),form:'/AcroForm 6 0 R',annots:'/Annots ['+(tree?8:7)+' 0 R]',
    extras:['<< /Fields [7 0 R] /DR << /Font << /F1 5 0 R >> >> /DA (/F1 12 Tf 0 g) >>',
      ...(tree?['<< '+field+' /Kids [8 0 R] >>','<< '+widget+' /Parent 7 0 R >>']:['<< '+widget+' '+field+' >>'])],
    target:{type:'form',object:7,token:value.includes('/DV')?'/DV':'/V'}},
    ['Hidden current value','Default value only','Blank display with a default','Parent field with a hex value','Parent default behind a widget'][i])
}

function chunk(type,data) {
  return join(u32(data.length),type,data,u32(crc32(join(type,data))))
}
function png(name,tag,payload,note){
  const w=96,h=64
  const head=join('\x89PNG\r\n\x1a\n',chunk('IHDR',join(u32(w),u32(h),'\x08\x02\0\0\0')))
  const pixels=Buffer.alloc(h*(w*3+1))
  for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
    const color = x>=14 && x<82 && y>14 && y<49 ? (y>25 && y<37 ? 0x103b3e : 0xf5f3de) : 0x58b6a2
    pixels.writeUIntBE(color,y*(w*3+1)+1+x*3,3)
  }
  save((tag?'metadata/':'clean/')+name+'.png',join(head,tag?chunk(tag,bytes(payload)):'',
    chunk('IDAT',deflateSync(pixels)),chunk('IEND',bytes(''))),tag?{type:'metadata',object:null,offset:head.length+4}:null,note)
}
// Single-component baseline JPEG. A DC category of zero followed by EOB per 8x8 block.
function segment(marker,payload) {return join(Buffer.from([255,marker]),u16(payload.length+2),payload)}
function jpeg(name,payload,note) {
  const head=join('\xff\xd8',segment(224,bytes('JFIF\0\x01\x01\0\0\x01\0\x01\0\0')))
  const counts=join('\x01',Buffer.alloc(15),'\0')
  const data=join(head,payload?segment(225,payload):'',
    segment(219,join('\0',Buffer.alloc(64,16))),
    segment(192,bytes('\x08\0\x40\0\x60\x01\x01\x11\0')),
    segment(196,join('\0',counts,'\x10',counts)),
    segment(218,bytes('\x01\x01\0\0\x3f\0')),Buffer.alloc(24),'\xff\xd9')
  save((payload?'metadata/':'clean/')+name+'.jpg',data,payload?{type:'metadata',object:null,offset:head.length}:null,note)
}
const entry=(tag,type,n,v)=>join(u16(tag),u16(type),u32(n),u32(v))
const gps=join('MM',u16(42),u32(8),u16(1),entry(0x8825,4,1,26),u32(0),
  u16(4),entry(1,2,2,0x4e000000),entry(2,5,3,80),entry(3,2,2,0x45000000),entry(4,5,3,104),u32(0),
  ...Array.from({length:6},()=>join(u32(0),u32(1))))
const xmp='<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmp:CreatorTool="Fictional Desk"/></rdf:RDF></x:xmpmeta>'
png('author','tEXt','Author\0Synthetic Reporter','PNG text author')
png('software','tEXt','Software\0Example Editor','PNG software string')
png('packet','iTXt','XML:com.adobe.xmp\0\0\0\0\0'+xmp,'PNG international text with XMP')
jpeg('coordinates',join('Exif\0\0',gps),'EXIF GPS IFD with fictional zero coordinates')
jpeg('creator',join('http://ns.adobe.com/xap/1.0/\0',xmp),'JPEG APP1 XMP creator tool')
document('clean','bar',{body:'0 g 40 175 255 22 re f\n'},'Black bar with no underlying text')
document('clean','divider',{body:l('Public heading',230)+'0 g 40 175 255 3 re f\n'},'Black divider below visible text')
document('clean','manual',{body:l('/Annots /Contents /DV %%EOF 0 g re f')},'PDF terms printed as ordinary text')
png('pixels',null,null,'PNG pixels only')
jpeg('grayscale',null,'JPEG with only a JFIF header')
writeFileSync(corpus+'truth.json',JSON.stringify(records,null,2)+'\n')
