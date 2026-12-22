import { crc32, inflateSync } from 'node:zlib'

function requireValid(ok) {
  if(!ok) throw Error('Invalid image structure')
}
function exifLabel(tiff) {
  const endian=tiff.toString('latin1',0,2)
  requireValid(['II','MM'].includes(endian))
  const u16=i=>endian==='II'?tiff.readUInt16LE(i):tiff.readUInt16BE(i)
  const u32=i=>endian==='II'?tiff.readUInt32LE(i):tiff.readUInt32BE(i)
  requireValid(u16(2)===42)
  const start=u32(4), count=u16(start)
  requireValid(start+6+12*count<=tiff.length)
  const tags=new Set()
  for(let i=0;i<count;i++) tags.add(u16(start+2+i*12))
  return tags.has(0x8825)?'EXIF GPS directory':tags.has(0x0131)?'EXIF Software tag':'EXIF directory'
}

export function inspectPNG(data,hit){
  let at=8,width,height,channels,ended=false,blocks=[]
  while(at<data.length){
    const size=data.readUInt32BE(at), end=at+8+size
    const tag=data.toString('latin1',at+4,at+8)
    requireValid(end+4<=data.length && crc32(data.subarray(at+4,end))===data.readUInt32BE(end))
    const payload=data.subarray(at+8,end)
    if(at===8) requireValid(tag==='IHDR')
    if(tag==='IHDR'){
      requireValid(at===8 && size===13)
      width=payload.readUInt32BE(0);height=payload.readUInt32BE(4)
      channels=({0:1,2:3,3:1,4:2,6:4})[payload[9]]
      requireValid(width && height && channels && payload[8]===8 && !payload.slice(10).some(Boolean))
    } else if(tag==='IDAT'){
      blocks.push(payload); requireValid(blocks.length<=50000)
    } else if(tag==='IEND'){
      requireValid(!size && end+4===data.length)
      ended=true
    } else if(['tEXt','zTXt','iTXt','eXIf'].includes(tag)){
      let label
      if(tag==='eXIf') label=exifLabel(payload)
      else {
        const split=payload.indexOf(0)
        requireValid(split>0 && split<=79)
        const key=payload.toString('latin1',0,split)
        label=/xmp/i.test(key)?'XMP packet':/^software$/i.test(key)?'Software tag':'text field'
      }
      hit('metadata',at+4,null,'PNG '+tag+' • '+label)
    } else requireValid(['PLTE','sRGB','gAMA','cHRM','pHYs','tRNS','bKGD','sBIT'].includes(tag))
    at=end+4
  }
  requireValid(ended && blocks.length)
  const stride=width*channels+1
  const raw=inflateSync(Buffer.concat(blocks),{maxOutputLength:32*1024*1024})
  requireValid(raw.length===stride*height)
  for(let i=0;i<raw.length;i+=stride) requireValid(raw[i]<=4)
}

export function inspectJPEG(data,hit){
  let at=2,frame=false,scan=false
  while(at<data.length){
    const start=at
    requireValid(data[at++]===255)
    while(data[at]===255) at++
    const code=data[at++]
    if(code===217){
      requireValid(scan && frame && at===data.length)
      return
    }
    const size=data.readUInt16BE(at)
    requireValid(size>=2 && at+size<=data.length)
    const payload=data.subarray(at+2,at+size)
    at+=size
    if([192,193,194].includes(code)){
      requireValid(payload.length>=9 && payload.readUInt16BE(1) && payload.readUInt16BE(3))
      frame=true
    } else if(code===218){
      requireValid(frame && size>=8)
      scan=true
      const body=at
      while(at<data.length){
        if(data[at]!==255){ at++;continue }
        if(data[at+1]===0 || (data[at+1]>=208 && data[at+1]<=215)) at+=2
        else break
      }
      requireValid(at>body)
    } else if([225,237,254].includes(code)){
      const prefix=payload.toString('latin1',0,80)
      const label=code===254?'COM comment':code===237?'APP13 metadata':
        'APP1 '+(prefix.startsWith('Exif\0\0')?exifLabel(payload.subarray(6)):
          /adobe.com\/x(ap|mp)/i.test(prefix)?'XMP packet':'metadata')
      hit('metadata',start,null,'JPEG '+label)
    } else requireValid([196,219,221,224,226,238].includes(code))
  }
  requireValid(false)
}
