import assert from 'node:assert/strict'
import {mkdirSync, writeFileSync} from 'node:fs'
import '../public/model.js'
import '../public/synth.js'
const {patches, patchSpec, initial, restore, valid, merged} = globalThis.patternModel
const {Voice, sample, build, frames, limits, size, octave} = globalThis.Wavetable
const bank=build()
const rate=48000
const round=x=>+x.toFixed(5)
const rms=x=>Math.sqrt(x.reduce((a,v)=>a+v*v,0)/x.length)
const peak=x=>x.reduce((a,v)=>Math.max(a,Math.abs(v)),0)
const report={}
for (const patch of Object.values(patches)) {
  assert.deepEqual(Object.keys(patch), Object.keys(patchSpec))
  assert(merged(initial,patch))
}
const events={d0_13:1,n60_3:4,c_0:2049}
const old={rev:8,state:{...initial,...events,pitch:330,filter:250,volume:300,wave:'sine'},
  stamps:{pitch:'a',wave:'b',volume:'c',filter:'d',n60_3:'x',d1_3:'tombstone'}}
for(const k in patchSpec)delete old.state[k]
const upgraded=restore(old)
assert.deepEqual(upgraded,{rev:8,state:{...initial,...events},stamps:{n60_3:'x',d1_3:'tombstone'}})
for(const k of ['pitch','volume','filter','wave'])assert(!valid(k,old.state[k]))

// Exercise the exact worklet voice, in render quanta, with no speaker or recording.
function render(p,midi,hold,length,cut=Infinity,start=0) {
  const v=new Voice({id:1,lane:0,at:start,level:1},midi,rate,bank,p)
  v.end=hold
  v.cut=cut
  const channels=[new Float32Array(length),new Float32Array(length)]
  for(let offset=0;offset<length;offset+=128) {
    if(!v.render([channels.map(channel=>channel.subarray(offset,offset+128))],offset,p))break
  }
  return channels
}
assert(bank.length>=6 && frames>=32)
let maxStep=0
for(const levels of bank)for(const table of levels){
  for(let f=1;f<frames-1;f++)for(let i=0;i<size;i+=7) {
    const step=Math.abs(sample(table,i,f-1e-6)-sample(table,i,f+1e-6))
    maxStep=Math.max(step,maxStep)
  }
}
assert(maxStep<0.00001)
report.frameBoundaryMaxDelta=maxStep

// An integer number of cycles makes every allowed harmonic orthogonal.
// Subtract their projections. The residual includes images, aliases and numeric noise.
function residual(signal,cycles,partials) {
  const remaining=Float64Array.from(signal)
  const n=signal.length, angle=2*Math.PI*cycles/n
  for(let h=1;h<=partials;h++){
    let a=0,b=0
    for(let i=0;i<n;i++) {
      a+=signal[i]*Math.sin(i*h*angle)
      b+=signal[i]*Math.cos(i*h*angle)
    }
    for(let i=0;i<n;i++)remaining[i]-=2*(a*Math.sin(i*h*angle)+b*Math.cos(i*h*angle))/n
  }
  return 20*Math.log10(rms(remaining)/rms(signal))
}
const n=16384
const steady={...patches.Keys,wtVoices:1,wtRate:1,wtMotion:0,wtDepth:0,wtSweep:0,wtCut:15000,
  wtRes:0,ampA:4,ampS:100}
report.residualDb=[]
for(const cycles of [181,337,359]){
  const freq=cycles*rate/n, midi=69+12*Math.log2(freq/440)
  const h=limits[octave(midi)]
  assert(freq*h*2**(30/1200)<rate/2)
  const levels=[]
  for(let table=0;table<bank.length;table++){
    const p={...steady,wtTable:table,wtPosition:83}
    const signal=render(p,midi,Infinity,n+4096)[0].subarray(4096)
    assert(rms(signal)>0.01)
    levels.push(round(residual(signal,cycles,h)))
  }
  assert(Math.max(...levels)<-65,JSON.stringify(levels))
  report.residualDb.push({hz:round(freq),harmonics:h,worst:Math.max(...levels),levels})
}

// Power centroid over the first 85 ms after a 20 ms lead-in, with a Hann window.
function centroid(signal) {
  const n=4096, re=new Float64Array(n), im=new Float64Array(n)
  for(let i=0,j=0;i<n;i++){
    re[j]=signal[960+i]*(0.5-0.5*Math.cos(2*Math.PI*i/(n-1)))
    let bit=n>>1
    while(j&bit){j^=bit;bit>>=1}
    j|=bit
  }
  for(let len=2;len<=n;len*=2)for(let i=0;i<n;i+=len)for(let j=0;j<len/2;j++){
    const a=i+j,b=a+len/2,t=-2*Math.PI*j/len
    const r=re[b]*Math.cos(t)-im[b]*Math.sin(t),s=re[b]*Math.sin(t)+im[b]*Math.cos(t)
    re[b]=re[a]-r;im[b]=im[a]-s;re[a]+=r;im[a]+=s
  }
  let energy=0,sum=0
  for(let i=0;i<=n/2;i++){
    const power=re[i]**2+im[i]**2
    energy+=power
    sum+=power*i*rate/n
  }
  return Math.round(sum/energy)
}
report.presets={}
for(const [name,p] of Object.entries(patches)){
  const [l,r]=render(p,57,rate,rate*3)
  const signal=l.map((v,i)=>(v+r[i])*0.5)
  const levels=Array.from({length:300},(_,i)=>rms(signal.subarray(i*480,i*480+480)))
  const top=Math.max(...levels)
  const at=ms=>round(levels[ms/10]/top)
  const stereo=rms(l.map((v,i)=>v-r[i]))
  assert(top>0.01 && peak(l)<1 && peak(r)<1)
  assert(p.wtVoices===1 ? stereo===0 : stereo>0.01)
  report.presets[name]={hz:centroid(signal),attack80ms:levels.findIndex(v=>v>=top*0.8)*10,
    at50:at(50),at500:at(500),after200:at(1200),side:round(stereo)}
}
const sounds=Object.values(report.presets)
for(let i=0;i<sounds.length;i++)for(let j=0;j<i;j++){
  const a=sounds[i],b=sounds[j]
  assert(Math.abs(a.hz-b.hz)>40)
  assert(Math.max(Math.abs(a.at500-b.at500),Math.abs(a.at50-b.at50),Math.abs(a.after200-b.after200))>0.06)
}
const pitch=render({...steady,wtTable:0,wtPosition:0},69,Infinity,rate)[0]
const starts=[]
for(let i=4096;i<pitch.length;i++)if(pitch[i-1]<0&&pitch[i]>=0)
  starts.push(i-pitch[i]/(pitch[i]-pitch[i-1]))
report.a4Hz=round(rate*(starts.length-1)/(starts.at(-1)-starts[0]))
assert(Math.abs(report.a4Hz-440)<0.01)

// Test unaligned boundaries, short stops, normal releases and cuts under retrigger.
let maxEdge=0,maxJump=0
for(const p of Object.values(patches))for(const gate of [113,3821,24365]){
  for(const fast of [false,true]){
    const end=gate+(fast?8:p.ampR)*48
    const [a]=render(p,67,fast?Infinity:gate,end+257,fast?gate:Infinity,57)
    assert.equal(peak(a.subarray(0,57)),0)
    assert.equal(peak(a.subarray(end)),0)
    assert(peak(a)>0)
    const [b]=render(p,67,Infinity,end+257,Infinity,gate)
    maxEdge=Math.max(maxEdge,Math.abs(a[57]),Math.abs(a[end-1]),Math.abs(b[gate]))
    // Compare to a held voice at the cut and to the new note alone at the tail.
    // This removes the underlying oscillator slope from the discontinuity measurement.
    const [held]=render(p,67,Infinity,gate+1,Infinity,57)
    const cutDelta=a[gate]+b[gate]-a[gate-1]-(held[gate]-held[gate-1])
    const tailDelta=a[end]+b[end]-a[end-1]-b[end-1]-(b[end]-b[end-1])
    maxJump=Math.max(maxJump,Math.abs(cutDelta),Math.abs(tailDelta))
  }
}
report.maxEdge=maxEdge
report.maxTransitionDelta=round(maxJump)
console.log(JSON.stringify(report))
assert(maxEdge<0.003 && maxJump<0.003)
mkdirSync('evidence',{recursive:true})
writeFileSync('evidence/dsp.json',JSON.stringify(report,null,2))
