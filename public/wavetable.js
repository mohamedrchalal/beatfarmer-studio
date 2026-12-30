const waveBank = Wavetable.build()
const patchKeys = Object.keys(patchSpec)
const envelopeNames = {amp:'Amplitude', scan:'Position', tone:'Filter'}
const fields = {
  wtCut: ['Cutoff',' Hz'], wtMotion: ['Position envelope','%'],
  wtDepth: ['LFO depth','%'], wtRate: ['LFO rate',' Hz'],
  wtRes: ['Resonance','%'], wtSweep: ['Filter envelope',' st'],
  wtVoices: ['Unison',''], wtDetune: ['Detune',' ct'], wtWidth: ['Stereo width','%'],
}
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
let waveDrag, indicator, waveFrame, releasePreview, cacheKey = ''
const backdrop = document.createElement('canvas')

function currentPatch() {
  return Object.fromEntries(patchKeys.map(k => [k, waveDrag?.patch[k] ?? state[k]]))
}

function wavePreview() {
  sound(t => {
    releasePreview?.(t)
    const chords = state.instrument === WT && state.lead !== WT
    releasePreview = synthNote(chords ? chord(choice).notes : [60+state.key], chords ? 0 : 1, t, 0.85)
    releasePreview(t+1.25)
  })
}
function cancelWaveDrag() {
  if (!waveDrag) return
  waveDrag = null
  renderWavetable()
  sendPatch()
}

function beginWaveDrag(e, keys) {
  if (!ready || waveDrag || e.button || !e.isPrimary) return false
  waveDrag = {pointer:e.pointerId, patch:{}, keys, stamps:keys.map(stamp)}
  e.currentTarget.setPointerCapture(e.pointerId)
  return true
}
function updateWaveDrag(patch) {
  waveDrag.patch = patch
  renderWavetable()
  sendPatch()
}
function finishWaveDrag(e) {
  if (waveDrag?.pointer !== e.pointerId) return
  const {patch} = waveDrag
  waveDrag = null
  if (edit(patch) && 'wtPosition' in patch) did('wave')
  renderWavetable()
  sendPatch()
}
function adjust(k,v) {
  return clamp(Math.round(v),...patchSpec[k])
}
function waveKeys(e, horizontal, vertical = horizontal) {
  if (!ready) return
  const key = ['ArrowUp','ArrowDown'].includes(e.key) ? vertical : horizontal
  const delta = {ArrowUp:1,ArrowRight:1,ArrowDown:-1,ArrowLeft:-1}[e.key]
  let value
  if (delta) value = state[key] + delta * (e.shiftKey ? 10 : 1)
  else if (e.key === 'Home' || e.key === 'End') value = patchSpec[key][+(e.key==='End')]
  else if (e.key === ' ' || e.key === 'Enter') {e.preventDefault();wavePreview();return}
  else return
  e.preventDefault()
  if (edit({[key]:adjust(key,value)}) && key === 'wtPosition') did('wave')
  if (!running && !e.repeat) wavePreview()
}
function bindDrag(el, keys, move) {
  el.onpointerdown = e => {
    if (!beginWaveDrag(e,keys)) return
    if (move) move(e)
    if (!running) wavePreview()
  }
  el.onpointermove = e => {
    if (waveDrag?.pointer === e.pointerId && move) move(e)
  }
  el.onpointerup = finishWaveDrag
  el.onpointercancel = el.onlostpointercapture = e => {
    if (waveDrag?.pointer === e.pointerId) cancelWaveDrag()
  }
}

function showPosition(data) {
  indicator = data
  if (!waveFrame) waveFrame=requestAnimationFrame(() => {
    waveFrame=0
    drawTable()
  })
}
function drawTable() {
  const canvas = $('surface')
  const w = canvas.clientWidth, h = canvas.clientHeight
  if (!w || !h) return
  const p = currentPatch()
  const table = indicator?.table ?? p.wtTable, band = indicator?.band ?? 1
  const data = waveBank[table][band]
  const last = Wavetable.frames-1
  const basePosition = p.wtPosition * last/100
  const active = indicator?.pos ?? basePosition
  const ratio = Math.min(devicePixelRatio,2)
  const key = [w,h,ratio,table,band].join('/')
  const y = f => h*0.79 - f/last*h*0.58
  const x = f => 16 + f/last*w*0.12
  function trace(c,f) {
    c.beginPath()
    for (let i=0;i<=w;i++) {
      const px=x(f)+i/w*(w*0.88-32)
      const py=y(f)-Wavetable.sample(data,(Wavetable.size-0.0001)*i/w,f)*h*0.18
      if (i) c.lineTo(px,py)
      else c.moveTo(px,py)
    }
  }
  if (key !== cacheKey) {
    cacheKey=key
    backdrop.width=canvas.width=Math.round(w*ratio)
    backdrop.height=canvas.height=Math.round(h*ratio)
    const c=backdrop.getContext('2d')
    c.scale(ratio,ratio)
    c.fillStyle='#262335'
    for(let i=14;i<w;i+=16)for(let j=10;j<h;j+=16)c.fillRect(i,j,1.3,1.3)
    for(let f=last;f>=0;f--){
      trace(c,f)
      c.strokeStyle=f%4===0?'#cb8865':'#8c5a43'
      c.lineWidth=f%4===0?1.2:0.85
      c.stroke()
      c.lineTo(x(f)+w*0.88-32,h)
      c.lineTo(x(f),h)
      c.fillStyle='#1d1420cc'
      c.fill()
    }
  }
  const c=canvas.getContext('2d')
  c.setTransform(1,0,0,1,0,0)
  c.clearRect(0,0,canvas.width,canvas.height)
  c.drawImage(backdrop,0,0)
  c.setTransform(ratio,0,0,ratio,0,0)
  trace(c,reduced.matches ? basePosition : active)
  c.lineJoin='round'
  c.strokeStyle='#07060b'
  c.lineWidth=4.8
  c.stroke()
  c.strokeStyle='#ffad80'
  c.lineWidth=2.4
  c.stroke()
  // With reduced motion, only the small right-hand playhead follows modulation.
  c.fillStyle='#ff8455'
  c.fillRect(1,y(basePosition)-2,10,4)
  c.fillStyle='#ffe1cc'
  c.fillRect(w-11,y(active)-2,10,4)
  canvas.setAttribute('aria-valuenow',p.wtPosition)
  canvas.dataset.frame=active.toFixed(3)
  $('positionText').value='Position '+p.wtPosition+'%'
}

function initEnvelope(name,title) {
  const area = document.createElement('div')
  area.className='envelope'
  area.innerHTML='<h3>'+title+'</h3><div class="curve" id="'+name+'Curve"><svg aria-hidden="true"><polygon/><polyline/></svg></div><output></output>'
  $('envelopes').append(area)
  const plot=$(name+'Curve')
  const titles={A:'Attack',D:'Decay and sustain',R:'Release'}
  for (const [stage,label] of Object.entries(titles)) {
    const handle = button(plot.id,title+' '+label,'','handle')
    handle.id=name+stage
    handle.dataset.name=label
    const k=name+stage, joint=stage==='D'
    handle.onkeydown=e=>waveKeys(e,k,joint?name+'S':k)
    handle.onclick=e=>{if(!e.detail)wavePreview()}
    bindDrag(handle, joint?[k,name+'S']:[k], e=>{
      if (e.type==='pointerdown') {
        waveDrag.origin=[e.clientX,e.clientY]
        return
      }
      const [x,y]=waveDrag.origin
      const [min,max]=patchSpec[k]
      const u=Math.sqrt((state[k]-min)/(max-min))+(e.clientX-x)/timeSpan(plot)
      const patch={[k]:adjust(k,min+(max-min)*clamp(u,0,1)**2)}
      if (joint) patch[name+'S']=adjust(name+'S',state[name+'S']-(e.clientY-y)*100/(plot.clientHeight-44))
      updateWaveDrag(patch)
    })
  }
}
// Each time axis uses a square-root scale so short attacks remain editable.
function timeSpan(plot) { return (plot.clientWidth-44-3*45)/3 }
function drawEnvelope(name,p) {
  const plot=$(name+'Curve'), w=plot.clientWidth,h=plot.clientHeight
  if(!w)return
  const span=timeSpan(plot), floor=h-22
  const point = (stage,offset,y) => {
    const k=name+stage, b=$(k), [min,max]=patchSpec[k]
    const x=22+offset+span*Math.sqrt((p[k]-min)/(max-min))
    b.style.left=x+'px'
    b.style.top=y+'px'
    b.setAttribute('aria-label',envelopeNames[name]+' '+b.dataset.name+' '+p[k]+' ms'+
      (stage==='D'?', '+p[name+'S']+'%':''))
    return x+','+y
  }
  const sustain=floor-(h-44)*p[name+'S']/100
  const pts=['4,'+floor,point('A',0,22),point('D',span+45,sustain),
    (22+2*span+90)+','+sustain,point('R',2*span+135,floor)]
  for(const path of plot.querySelector('svg').children)path.setAttribute('points',pts.join(' '))
  plot.nextElementSibling.value='A '+p[name+'A']+' · D '+p[name+'D']+' · S '+p[name+'S']+'% · R '+p[name+'R']+' ms'
}

function initWavetable() {
  const surface=$('surface')
  surface.onkeydown=e=>waveKeys(e,'wtPosition')
  bindDrag(surface,['wtPosition'],e=>{
    const r=surface.getBoundingClientRect()
    updateWaveDrag({wtPosition:adjust('wtPosition',((r.bottom-e.clientY)/r.height-0.21)*100/0.58)})
  })
  for(const [name,patch] of Object.entries(patches)){
    const b=button('patches',name,name,'')
    b.onclick=()=>{
      const route=state.lead===WT||state.instrument===WT?{}:{lead:WT}
      edit({...patch,...route})
      did('patch')
      wavePreview()
    }
  }
  for(const [buttonId,key] of [['wtMelody','lead'],['wtChords','instrument']]){
    $(buttonId).onclick=()=>{
      const enabled=state[key]!==WT
      if(key==='instrument')personal=false
      edit({[key]:enabled?WT:initial[key]})
      if(enabled) $(key==='lead'?'hear-lead':'hear-instrument').click()
    }
  }
  $('wtHear').onclick=wavePreview
  $('more').onclick=()=>{
    $('details').hidden=!$('details').hidden
    $('more').setAttribute('aria-expanded',!$('details').hidden)
    $('more').textContent=$('details').hidden?'More controls':'Fewer controls'
    renderWavetable()
  }
  Wavetable.names.forEach((name,i)=>$('wtTable').add(new Option(name,i)))
  $('wtTable').onchange=e=>{edit({wtTable:+e.target.value});wavePreview()}
  for(const [k,[name]] of Object.entries(fields)){
    const label=document.createElement('label')
    label.innerHTML=name+'<output></output><input aria-label="'+name+'" type="range" id="'+k+'">'
    $(k==='wtCut'||k==='wtMotion'?'basicSliders':'fineSliders').append(label)
    const input=$(k)
    ;[input.min,input.max]=patchSpec[k]
    bindDrag(input,[k])
    input.oninput=()=>{
      const patch={[k]:+input.value}
      if(waveDrag?.keys.includes(k))updateWaveDrag(patch)
      else edit(patch)
    }
    input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();wavePreview()}}
  }
  for(const [name,title] of Object.entries(envelopeNames))initEnvelope(name,title)
  new ResizeObserver(renderWavetable).observe($('synth'))
}

function renderWavetable() {
  if(waveDrag && waveDrag.keys.some((k,i)=>waveDrag.stamps[i]!==stamp(k)))waveDrag=null
  const p=currentPatch()
  $('wtChords').setAttribute('aria-pressed',state.instrument===WT&&!personal)
  $('wtMelody').setAttribute('aria-pressed',state.lead===WT)
  for(const b of $('patches').children)
    b.setAttribute('aria-pressed',patchKeys.every(k=>patches[b.textContent][k]===p[k]))
  $('wtTable').value=p.wtTable
  for(const [k,[,suffix]] of Object.entries(fields)){
    const input=$(k)
    input.value=p[k]
    input.style.setProperty('--v',(p[k]-input.min)/(input.max-input.min)*100+'%')
    input.previousElementSibling.value=(k==='wtRate'?(p[k]/10).toFixed(1):p[k])+suffix
  }
  drawTable()
  if(!$('details').hidden) for(const k in envelopeNames)drawEnvelope(k,p)
}
