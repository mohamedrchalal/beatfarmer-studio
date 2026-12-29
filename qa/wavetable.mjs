import {once} from 'node:events'
import {writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {launch} from '../server.mjs'
import {browser,close,wait} from './browser.mjs'

const server=launch({test:true})
await once(server,'listening')
const port=server.address().port
const report={}

async function stress() {
  const rate=48000, seconds=8
  const ctx=new OfflineAudioContext(2,rate*seconds,rate)
  await ctx.audioWorklet.addModule('/synth.js')
  // At 180 BPM retrigger a seventh chord plus three melody pitches every eighth.
  const score=[]
  for(let at=0,id=0;at<ctx.length;at+=8000) {
    const degree=8+((at/8000)%7)
    for (const [lane,notes] of [[0,chord(degree).notes],[1,[72,76,79]]]) {
      score.push({id:++id,at,lane,notes,level:0.85},{id,at:at+8000})
    }
  }
  const patch={...patches.Lead,wtVoices:5,wtWidth:90,wtDepth:29,wtRate:67,wtRes:50}
  const start=performance.now()
  const node=new AudioWorkletNode(ctx,'beatfarmer-wavetable',{
    numberOfInputs:0,numberOfOutputs:2,outputChannelCount:[2,2],
    processorOptions:{patch,bank:waveBank,score}
  })
  const out=ctx.createDynamicsCompressor()
  out.threshold.value=-11;out.knee.value=8;out.ratio.value=15;out.attack.value=.001;out.release.value=.14
  for(let lane=0;lane<2;lane++) {
    const bus=ctx.createGain()
    bus.gain.value=1
    node.connect(bus,lane)
    bus.connect(out)
  }
  const master=ctx.createGain(),limit=ctx.createWaveShaper()
  master.gain.value=.69
  limit.curve=Float32Array.from({length:4097},(_,i)=>.91*Math.tanh((i-2048)/1800))
  out.connect(master).connect(limit).connect(ctx.destination)
  const result=await ctx.startRendering()
  const elapsed=performance.now()-start
  const channels=[]
  for(let i=0;i<2;i++){
    const samples=result.getChannelData(i)
    let peak=0,quiet=0,bad=0,blocks=0
    // Skip the compressor's initial lookahead only.
    for(let off=512;off<samples.length;off+=128){
      let block=0
      for(let j=off;j<off+128;j++){
        if(!Number.isFinite(samples[j]))bad++
        block=Math.max(block,Math.abs(samples[j]))
      }
      peak=Math.max(block,peak)
      if(block<1e-5)quiet++
      blocks++
    }
    channels.push({peak,quiet,bad,blocks})
  }
  return {seconds,elapsed,speed:1000*seconds/elapsed,channels}
}

async function shared(a,b) {
  const settled=page=>page.check('!pending.length && online')
  await a.js('edit({...patches.Lead,lead:WT,instrument:WT,bpm:120,swing:40,c_0:packedChord(8,4),n69_0:4,n72_4:4})')
  await settled(a)
  await b.check('state.n72_4 && state.lead===WT && state.instrument===WT')
  const connection=offline=>a.send('Network.emulateNetworkConditions',{
    offline,latency:0,downloadThroughput:-1,uploadThroughput:-1})
  await connection(true)
  await a.js('edit({wtPosition:17})')
  await a.check('pending.length===1&&!online')
  await b.js('edit({wtCut:3600})')
  await settled(b)
  await connection(false)
  await settled(a)
  for(const page of [a,b])await page.check('state.wtCut===3600 && state.wtPosition===17')
  assert.deepEqual(await a.js('currentPatch()'),await b.js('currentPatch()'))
  const hashes=[]
  for(const page of [a,b]){
    hashes.push(await page.js(`(async()=>{
      const offline=new OfflineAudioContext(2,24000,48000)
      await offline.audioWorklet.addModule('/synth.js')
      const score=[{at:0,notes:chord(8).notes,id:1,level:.65,lane:0},
        {at:0,notes:[69],id:2,level:.82,lane:1},{at:14400,id:1},{at:14400,id:2}]
      const voice=new AudioWorkletNode(offline,'beatfarmer-wavetable',{
        numberOfInputs:0,numberOfOutputs:2,outputChannelCount:[2,2],
        processorOptions:{bank:waveBank,score,patch:currentPatch()}})
      voice.connect(offline.destination,0)
      voice.connect(offline.destination,1)
      const audio=await offline.startRendering()
      return Promise.all([0,1].map(async ch=>{
        const signal=audio.getChannelData(ch)
        if(!signal.some(x=>Math.abs(x)>.001))throw Error('Silent synthesis')
        return [...new Uint8Array(await crypto.subtle.digest("SHA-256",signal))]
      }))
    })()`))
  }
  assert.deepEqual(hashes[0],hashes[1])
  assert.notDeepEqual(hashes[0][0],hashes[0][1])
  await a.js(`window.scoreLog=[]
    const post=synth.port.postMessage.bind(synth.port)
    synth.port.postMessage=e=>{if(e.id)scoreLog.push(e);post(e)}
    window.levelMeters=[chordBus,leadBus,finalNode].map(bus=>{
      const meter=ctx.createAnalyser()
      meter.fftSize=4096;bus.connect(meter)
      return ()=>{const signal=new Float32Array(4096);meter.getFloatTimeDomainData(signal);return Math.max(...signal.map(Math.abs))}
    })
    window.mixed=()=>levelMeters.map(m=>m())`)
  await a.click('#play')
  await a.check('running && synthActive && mixed().every(x=>x>0.001) && !!indicator')
  const peaks=await a.js('mixed()')
  await a.check('scoreLog.length>=6')
  const score=await a.js('scoreLog')
  const chordStart=score.find(x=>x.notes&&x.lane===0)
  const melodyStart=score.find(x=>x.notes&&x.lane===1)
  assert.equal(chordStart.at,melodyStart.at)
  assert.equal(chordStart.notes.length,5)
  assert.deepEqual(melodyStart.notes,[69])
  for(const start of [chordStart,melodyStart]){
    assert.equal(score.find(x=>x.id===start.id&&!x.notes).at-start.at,14400)
  }
  assert.equal(score.find(x=>x.notes?.[0]===72).at-melodyStart.at,14400)
  await a.click('#play')
  await a.check('!running && mixed().every(x=>x<0.0001)')
  await a.js('edit({bpm:180,level:0});scoreLog.length=0')
  await a.click('#play')
  await a.check('running && mixed()[1]>.001 && scoreLog.length>=5')
  const muted=await a.js('mixed()')
  assert(muted[0]<0.0001)
  assert.equal(await a.js('scoreLog.find(x=>x.notes?.[0]===72).at-scoreLog[0].at'),9600)
  await a.click('#play')
  await settled(a)
  return {matchingStereo:true,peaks,muted,swingMs:[300,200]}
}

async function checkPanel(page,mobile) {
  const {js,pos,mouse,touch,key,check,click}=page
  const input=mobile ? touch : mouse
  const [start,move,end]=mobile?['touchStart','touchMove','touchEnd']:['mousePressed','mouseMoved','mouseReleased']
  async function tap(selector){
    if(!mobile)return click(selector)
    const xy=await pos(selector)
    await input(start,xy)
    await wait(50)
    await input(end,xy)
    await wait(110)
  }
  async function slide(selector,fx,fy,dx,dy) {
    const xy=await pos(selector,fx,fy)
    await wait(60)
    await input(start,xy)
    for(let i=1;i<=5;i++)await input(move,{x:xy.x+dx*i/5,y:xy.y+dy*i/5})
    await input(end,{x:xy.x+dx,y:xy.y+dy})
    await wait(110)
  }
  await tap('#solo')
  await tap('nav a[href="#synth"]')
  const t=Date.now()
  await tap('#patches button:nth-child(4)')
  await check('state.lead===WT && !!synth && synthActive')
  await slide('#surface',.45,.6,0,-47)
  await check('state.wtPosition>60 && !waveDrag')
  const first=Date.now()-t
  assert(first<10000)
  assert.equal(await js('stack().length'),2)
  await tap('#undo')
  await check('state.wtPosition===patches.Pad.wtPosition')
  await tap('#wtChords')
  await check('state.instrument===WT')
  await tap('#wtHear')
  await tap('#more')
  await check("!$('details').hidden")
  const targets=await js(`[...$('synth').querySelectorAll('canvas,button,input,select')].map(el=>[el.id||el.innerText,el.offsetWidth,el.offsetHeight])`)
  assert(targets.every(([,w,h])=>w>=44&&h>=44),JSON.stringify(targets))
  assert(await js("document.documentElement.scrollWidth<=innerWidth"))
  for(const name of ['amp','scan','tone'])for(const stage of ['A','D','R']){
    const k=name+stage
    // A small drawn circle still needs the full invisible square to catch a touch.
    await pos('#'+k)
    assert(await js(`(()=>{
      const handle=$('${k}'), r=handle.getBoundingClientRect()
      return [[1,1],[43,1],[1,43],[43,43]].every(([x,y])=>
        document.elementFromPoint(r.x+x,r.y+y)===handle)
    })()`),k+' hit area')
    const before=await js('[state.'+k+',state.'+name+'S,stack().length]')
    await slide('#'+k,.5,.5,before[0]>450?-16:16,stage==='D'?20:0)
    const after=await js('[state.'+k+',state.'+name+'S,stack().length]')
    assert.notEqual(after[0],before[0],k)
    if(stage==='D')assert.notEqual(after[1],before[1],name+'S')
    assert.equal(after[2],before[2]+1,k)
    await js("$('"+k+"').focus()")
    await key('ArrowRight')
    assert.equal(await js('state.'+k),after[0]+1,k+' keyboard')
    if(stage==='D'){
      await key('ArrowUp')
      assert.equal(await js('state.'+name+'S'),after[1]+1,name+'S keyboard')
    }
  }
  for(const id of await js('Object.keys(fields)')){
    const before=await js('[state.'+id+',stack().length]')
    await slide('#'+id,.35,.5,30,0)
    const after=await js('[state.'+id+',stack().length]')
    assert.notEqual(after[0],before[0],id)
    assert.equal(after[1],before[1]+1,id)
    await js("$('"+id+"').focus()")
    await key('ArrowRight')
    assert.equal(await js('state.'+id),after[0]+1,id+' keyboard')
  }
  await js("$('surface').focus()")
  await key('ArrowUp')
  assert.equal(await js('state.wtPosition'),39)
  await js("$('wtTable').focus()")
  await key('ArrowDown')
  await check('state.wtTable===4')
  await js('stop()')
  await tap('#more')
  await tap('#jam')
  await check('!solo && ready && online')
  return {first,targets:targets.length}
}
try{
  const a=await browser(port,1440,960)
  report.desktop=await checkPanel(a,false)
  const b=await browser(port,375,812)
  report.touch=await checkPanel(b,true)
  report.shared=await shared(a,b)
  console.log(report)
  assert(a.errors.includes('net::ERR_INTERNET_DISCONNECTED'))
  assert.deepEqual(a.errors.filter(e=>e!=='net::ERR_INTERNET_DISCONNECTED'),[])
  assert.deepEqual(b.errors,[])
  report.stress=await a.js('('+stress.toString()+')()')
  console.log(report.stress)
  assert(report.stress.speed>2)
  for(const ch of report.stress.channels){
    assert(ch.peak>0.02&&ch.peak<1)
    assert.equal(ch.quiet+ch.bad,0)
  }
  writeFileSync('evidence/wavetable.json',JSON.stringify(report,null,2))
}finally{
  await close()
  server.close()
}
