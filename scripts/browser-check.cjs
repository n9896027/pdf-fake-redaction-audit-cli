// Optional verification only. Launch one private browser and no persistent user profile.
const {chromium}=require('playwright')
const fs=require('node:fs')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const {createServer}=require('node:http')
const {connect}=require('node:net')
const assert=require('node:assert/strict')
const {once}=require('node:events')
const {execFileSync}=require('node:child_process')
const root=path.resolve(__dirname,'..')
const session='w2-s6-pdf-redaction-audit'
const tmp=path.join(root,'.tmp',session)
const lock=path.join(tmp,'owner')
const report={session,requests:[],external:[],consoleErrors:[],pageErrors:[],views:[]}
const html=path.join(root,'dist/dashboard.html')
const fixtures=JSON.parse(fs.readFileSync(path.join(root,'dist/benchmark.json'))).cases
const fileURL=pathToFileURL(html).href
const server=createServer((req,res)=>{
  if(req.url!=='/dashboard.html'){res.writeHead(404);return res.end()}
  res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'})
  res.end(fs.readFileSync(html))
})
const closePort=port=>new Promise((resolve,reject)=>{
  const socket=connect(port,'127.0.0.1')
  socket.once('connect',()=>{socket.destroy();reject(Error('Port still accepting connections'))})
  socket.once('error',e=>e.code==='ECONNREFUSED'?resolve(e.code):reject(e))
})
const expectedName=file=>path.basename(file)
async function check(page,width,height){
  const view={width,height,states:0,maxOverflow:0,minTarget:Infinity,han:0,filters:[],sorts:[],details:[]}
  const mobile=width<760
  await page.setViewportSize({width,height})
  await page.goto(fileURL)
  await page.locator('#chart rect').first().waitFor()
  assert.equal(await page.locator('#chart rect').count(),25)
  assert.equal(await page.locator('#rate').textContent(),'100%')
  assert.equal(await page.locator('#fp').textContent(),'0%')
  const rows=page.locator('.row')
  const snap=async()=>{
    const metrics=await page.evaluate(()=>{
      const targets=[...document.querySelectorAll('button,select,a,input,[role="button"]')].filter(e=>e.getClientRects().length)
      const min=Math.min(...targets.map(el=>Math.min(el.offsetWidth,el.offsetHeight)))
      const overflow=Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth
      const han=(document.body.innerText.match(/\p{Script=Han}/gu)||[]).length
      const clipped=[...document.querySelectorAll('button,select,.tablehead,.metric,aside,.row strong')].filter(e=>e.clientWidth && e.scrollWidth>e.clientWidth+1)
      return {min,overflow,han,clipped:clipped.map(e=>e.tagName+' '+e.className)}
    })
    view.minTarget=Math.min(view.minTarget,metrics.min)
    view.maxOverflow=Math.max(view.maxOverflow,metrics.overflow)
    view.han+=metrics.han
    view.states++
    assert.deepEqual(metrics.clipped,[])
    assert.ok(metrics.min>=44)
    assert.equal(metrics.overflow,0)
    assert.equal(metrics.han,0)
  }
  const capture=async label=>{
    const name=width+'x'+height+'-'+label+'.png'
    const out=path.join(root,'evidence',name)
    await page.screenshot({path:out,animations:'disabled'})
    const script='from PIL import Image; import sys; im=Image.open(sys.argv[1]).convert("RGB");print(sum(n for n,(r,g,b) in im.getcolors(im.width*im.height) if min(r,b)>=g+12 and max(r,b)>=48))'
    const purple=+execFileSync('python3',['-B','-c',script,out],{encoding:'utf8'})
    assert.equal(purple,0)
    ;(view.screens??=[]).push({name,purple})
  }
  assert.equal(await rows.count(),30)
  await snap()
  await capture('overview')
  const original=await rows.locator('strong').allTextContents()
  for(const mode of ['file','offset','size']){
    await page.selectOption('#sort',mode)
    const sorted=await rows.locator('strong').allTextContents()
    assert.notDeepEqual(sorted,original)
    if(mode==='file') assert.deepEqual(sorted,[...original].sort((a,b)=>a.localeCompare(b,'en')))
    if(mode==='offset') assert.equal(sorted[0],'coordinates.jpg')
    if(mode==='size') assert.equal(sorted[0],expectedName([...fixtures].sort((a,b)=>b.bytes-a.bytes)[0].file))
    view.sorts.push(mode)
    await snap()
  }
  await page.selectOption('#sort','category')
  for(const category of ['overlay','annotation','revision','form','clean','metadata']){
    await page.selectOption('#filter',category)
    assert.equal(await rows.count(),5)
    const files=fixtures.filter(r=>r.category===category)
    assert.deepEqual((await rows.locator('strong').allTextContents()).sort(),files.map(r=>expectedName(r.file)).sort())
    view.filters.push(category)
    await snap()
    const sample=category==='metadata'?'coordinates.jpg':category==='overlay'?'contract.pdf':expectedName(files.at(-1).file)
    const target=files.find(r=>expectedName(r.file)===sample)
    await rows.filter({hasText:sample}).click()
    assert.ok(await page.locator('#detail').isVisible())
    assert.equal(await page.locator('#file').textContent(),target.file)
    assert.equal(await page.locator('#offset').textContent(),String(target.expected?.offset??'—'))
    assert.equal(await page.locator('#object').textContent(),String(target.expected?.object??'—'))
    assert.equal(await page.locator('#size').textContent(),String(target.bytes))
    view.details.push(target.file)
    await snap()
    if(category==='metadata'){
      assert.match(await page.locator('#finding').textContent(),/GPS/)
      await page.evaluate(()=>window.scrollTo(0,document.querySelector('.section').getBoundingClientRect().top+scrollY-12))
      await capture('detail')
    }
    if(mobile){
      await page.click('#back')
      assert.ok(await page.locator('#detail').isHidden())
    }
  }
  await page.selectOption('#filter','all')
  assert.equal(await rows.count(),30)
  await snap()
  report.views.push(view)
}
async function main(){
  fs.mkdirSync(tmp,{recursive:true})
  fs.writeFileSync(lock,String(process.pid),{flag:'wx'})
  let browser,context,port
  try{
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    port=server.address().port
    report.port=port
    const local='http://127.0.0.1:'+port+'/dashboard.html'
    browser=await chromium.launch({headless:true,args:['--use-angle=metal','--disable-background-networking','--disable-component-update'],
      env:{...process.env,TMPDIR:tmp,HOME:tmp,XDG_CACHE_HOME:tmp}})
    report.browser=browser.version()
    context=await browser.newContext({serviceWorkers:'block',locale:'en-US',deviceScaleFactor:1})
    await context.route('**/*',route=>{
      const url=route.request().url()
      if(url===fileURL||url===local) return route.continue()
      report.external.push(url);return route.abort()
    })
    const page=await context.newPage()
    page.setDefaultTimeout(5000)
    page.on('request',r=>report.requests.push(r.url()===fileURL?'file':r.url()===local?'loopback':'other'))
    page.on('pageerror',e=>report.pageErrors.push(e.message))
    page.on('console',m=>{if(m.type()==='error')report.consoleErrors.push(m.text())})
    await page.goto(local)
    assert.equal(await page.locator('.row').count(),30)
    await context.setOffline(true)
    for(const size of [[375,812],[1440,900]]) await check(page,...size)
    assert.deepEqual(report.external,[])
    assert.deepEqual(report.pageErrors,[])
    assert.deepEqual(report.consoleErrors,[])
    assert.ok(!report.requests.includes('other'))
  }finally{
    try{
      try{await context?.close()}finally{await browser?.close()}
    }finally{
      report.closed=!!browser && !browser.isConnected()
      if(server.listening) await new Promise(resolve=>server.close(resolve))
      if(port) report.portCheck=await closePort(port)
      fs.unlinkSync(lock)
      console.log(JSON.stringify(report,null,2))
    }
  }
  assert.ok(report.closed)
  assert.equal(report.portCheck,'ECONNREFUSED')
  fs.writeFileSync(path.join(root,'evidence/browser.json'),JSON.stringify(report,null,2)+'\n')
}
main().catch(error=>{console.error(error);process.exitCode=1})
