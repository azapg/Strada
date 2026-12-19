import {clamp} from './route.js'
import {icon} from './icons.js'

function pedal(gas){
  const paths=gas?
    '<rect x="7" y="3" width="32" height="66" rx="8"/><path d="M16 14v44m7-44v44m7-44v44"/>':
    '<rect x="3" y="6" width="52" height="37" rx="7"/><path d="M13 17h32M13 24.5h32M13 32h32"/>'
  return '<button class="pedal" aria-label="'+(gas?'Accelerate':'Brake or reverse')+'" data-hold="'+(gas?'throttle':'brake')+'">'+
    '<svg viewBox="0 0 '+(gas?'46 72':'58 49')+'" fill="none" stroke="currentColor" aria-hidden="true">'+paths+'</svg></button>'
}
export function touchLayout(){
  return '<div id="touch">'+
    '<div class="touchSteer">'+
      '<button class="handSlide" data-hold="steer" aria-label="Slide left and right to steer">'+
        '<span class="meter"><i></i></span><span class="slideGrip">'+icon('steer',31)+'</span>'+icon('left',20)+icon('arrow',20)+'</button>'+
      '<button data-hold="left" aria-label="Steer left">'+icon('left',30)+'</button>'+
      '<button data-hold="right" aria-label="Steer right">'+icon('arrow',30)+'</button>'+
    '</div>'+
    '<div class="tiltDock" id="tiltDock">'+
      '<button class="tiltAction" id="tiltEnable" type="button" hidden>'+icon('steer',18)+'<span>Enable tilt</span></button>'+
      '<button class="tiltBar" id="tiltBar" type="button" aria-label="Tilt steering level. Tap to recenter">'+
        '<span class="tiltTrack"><i></i></span><span class="tiltGrip">'+icon('steer',20)+'</span></button>'+
    '</div>'+
    '<div class="touchShift" id="paddles" hidden><button data-do="downshift" aria-label="Shift down">−</button><button data-do="upshift" aria-label="Shift up">+</button></div>'+
    '<div class="touchDrive"><button data-hold="hand" aria-label="Handbrake">'+icon('brake',24)+'</button>'+pedal(false)+pedal(true)+'</div>'+
    '</div>'
}
export function setTouch(root,p){
  root.classList.toggle('steerTilt',p.steering===0)
  root.classList.toggle('steerButtons',p.steering===2)
  root.classList.toggle('leftPedals',!!p.leftPedals)
  root.dataset.size=p.controlSize??1
  root.dataset.contrast=p.contrast??1
}
export function steeringAt(position,reach){
  const x=clamp(position/([.54,.72,.92][reach]??.72),-1,1)
  return Math.sign(x)*Math.pow(clamp((Math.abs(x)-.02)/.98,0,1),1.15)
}
// Map relative drag distance (px from thumb touchdown) to steering -1..1.
function steerThrow(width,reach){
  return Math.max(40,width*([.30,.42,.56][reach]??.42))
}
function steeringDrag(dx,throwPx){
  const x=clamp(dx/throwPx,-1,1)
  return Math.sign(x)*Math.pow(clamp((Math.abs(x)-.02)/.98,0,1),1.15)
}
// Gimbal-lock-free steering wheel angle (degrees, +right / -left) from W3C
// DeviceOrientation beta/gamma in any portrait or landscape orientation.
export function tiltDegrees(beta,gamma,orient=0){
  if(!Number.isFinite(beta)||!Number.isFinite(gamma))return 0
  const b=beta*Math.PI/180,g=gamma*Math.PI/180
  const upX=-Math.cos(b)*Math.sin(g),upY=Math.sin(b)
  const a=((orient%360)+360)%360
  let rx=upX,ry=upY
  if(a===90){rx=-upY;ry=upX}
  else if(a===270){rx=upY;ry=-upX}
  else if(a===180){rx=-upX;ry=-upY}
  const denom=Math.max(.55,Math.hypot(rx,ry))
  return Math.asin(clamp(-rx/denom,-1,1))*180/Math.PI
}
export function tiltSteering(deg,reach){
  const maxDeg=[24,32,42][reach]??32
  const x=clamp(deg/maxDeg,-1,1)
  // Tiny ~0.8 deg anti-jitter deadzone, then linear response (no dead start or cliff).
  return Math.sign(x)*clamp((Math.abs(x)-.025)/.975,0,1)
}
function screenAngle(){
  if(typeof screen!=='undefined'&&typeof screen.orientation?.angle==='number')return screen.orientation.angle
  if(typeof window!=='undefined'&&typeof window.orientation==='number')return window.orientation
  return 0
}
const pedalGroup=['throttle','brake']
const steerGroup=['right','left']
function press(node,on){
  if(node)node.classList.toggle('pressed',on)
}
// Bind each finger to one control group for its lifetime. In Tilt mode Brake
// and Gas live on opposite thumbs so both can be modulated independently.
export class TouchDeck{
  constructor(prefs,onToast=()=>{}){
    this.prefs=prefs
    this.onToast=onToast
    this.active=new Map()
    this.tiltRaw=0
    this.tiltZero=0
    this.tiltLevel=0
    this.tiltListening=false
    this.tiltGranted=false
    this.tiltReady=false
    this.hasPressure=false
    this.tiltPrompt=typeof DeviceOrientationEvent!=='undefined'&&typeof DeviceOrientationEvent.requestPermission==='function'
    this.onOrient=e=>{
      if(e.beta==null||e.gamma==null)return
      this.tiltRaw=tiltDegrees(e.beta,e.gamma,screenAngle())
      this.tiltReady=true
    }
    if(typeof addEventListener==='function'){
      addEventListener('orientationchange',()=>{this.tiltZero=0})
      if(typeof screen!=='undefined')screen.orientation?.addEventListener?.('change',()=>{this.tiltZero=0})
    }
    this.syncTilt()
  }
  syncTilt(){
    const tiltMode=this.prefs.steering===0
    if(tiltMode&&!this.tiltPrompt&&!this.tiltListening&&typeof DeviceOrientationEvent!=='undefined'){
      this.attachTilt()
    }
    const enable=typeof document!=='undefined'&&document.getElementById('tiltEnable')
    const bar=typeof document!=='undefined'&&document.getElementById('tiltBar')
    if(enable&&bar){
      const needTap=tiltMode&&this.tiltPrompt&&!this.tiltGranted
      enable.hidden=!needTap
      bar.hidden=needTap
    }
  }
  attachTilt(){
    if(this.tiltListening||typeof addEventListener!=='function')return
    addEventListener('deviceorientation',this.onOrient)
    this.tiltListening=true
  }
  async requestTilt(){
    if(!this.tiltPrompt){
      this.attachTilt()
      this.syncTilt()
      return true
    }
    try{
      const state=await DeviceOrientationEvent.requestPermission()
      if(state==='granted'){
        this.tiltGranted=true
        this.attachTilt()
        this.tiltZero=0
        this.syncTilt()
        this.onToast('Tilt active · steer like a wheel',2.4)
        return true
      }
      this.onToast('Motion access denied · switch to Slider in Settings',3.5)
    }catch{
      this.onToast('Tilt unavailable on this device · switch to Slider in Settings',3.5)
    }
    return false
  }
  recenterTilt(){
    if(!this.tiltReady)return
    this.tiltZero=clamp(this.tiltRaw,-20,20)
    this.tiltLevel=0
    this.onToast('Steering centred',1.4)
  }
  begin(e,node){
    if(this.active.has(e.pointerId))this.end(e.pointerId)
    const type=node.dataset.hold
    if(type==='steer')for(const contact of this.active.values())if(contact.type===type)return
    const splitPedals=this.prefs.steering===0
    const keys=!splitPedals&&pedalGroup.includes(type)?pedalGroup:steerGroup.includes(type)?steerGroup:null
    const lane=keys?.map(name=>{
      const button=node.parentElement.querySelector('[data-hold="'+name+'"]')
      return {button,bounds:button.getBoundingClientRect()}
    })
    node.setPointerCapture(e.pointerId)
    const bounds=node.getBoundingClientRect()
    const control={type,node,bounds,lane,level:type==='steer'?0:type==='brake'?.24:type==='throttle'?.35:1,x0:e.clientX,y0:e.clientY,t0:typeof performance!=='undefined'?performance.now():0}
    this.active.set(e.pointerId,control)
    press(node,true)
    this.move(e)
  }
  move(e){
    const c=this.active.get(e.pointerId)
    if(!c)return
    if(c.type==='steer'){
      const {width}=c.bounds
      const span=steerThrow(width,this.prefs.reach)
      let dx=e.clientX-c.x0
      // Pull the floating anchor along past full lock so reversing direction responds on pixel 1.
      if(dx<-span){c.x0=e.clientX+span;dx=-span}
      else if(dx>span){c.x0=e.clientX-span;dx=span}
      const level=steeringDrag(dx,span)
      c.level=level
      c.node.style.setProperty('--shift',Math.round(level*width*.35)+'px')
      c.node.style.setProperty('--twist',(level*95).toFixed(1)+'deg')
      return
    }
    if(c.lane){
      for(const {button,bounds:b} of c.lane){
        if(button===c.node||e.clientX<b.left+1||e.clientX>b.right-1||e.clientY<b.top-16||e.clientY>b.bottom+24)continue
        const old=c.node
        c.node=button
        c.type=button.dataset.hold
        c.y0=e.clientY
        c.t0=typeof performance!=='undefined'?performance.now():0
        this.lift(old)
        press(button,true)
        break
      }
    }
    if(c.type==='throttle'){
      // Touch anywhere = calm 35% maintenance throttle. Slide thumb UP (~55px)
      // to push smoothly to 100% full throttle; slide down slightly to feather to 12%.
      const up=c.y0-e.clientY
      if(up>=0){
        const span=56
        if(up>span)c.y0=e.clientY+span
        c.level=clamp(.35+.65*(Math.min(up,span)/span),.35,1)
      }else{
        const down=-up,span=36
        if(down>span)c.y0=e.clientY-span
        c.level=clamp(.35-.23*(Math.min(down,span)/span),.12,.35)
      }
      c.node.style.setProperty('--travel',c.level.toFixed(2))
    }else if(c.type==='brake'){
      // Smart progressive brake: quick tap = gentle ~24-40% brush, hold 0.36s = 100%.
      const held=((typeof performance!=='undefined'?performance.now():0)-(c.t0||0))/360
      c.level=clamp(.24+.76*held,.24,1)
      c.node.style.setProperty('--travel',c.level.toFixed(2))
    }
  }
  lift(node){
    for(const contact of this.active.values())if(contact.node===node)return
    press(node,false)
    if(node.dataset.hold==='steer'){
      node.style.removeProperty('--shift')
      node.style.removeProperty('--twist')
    }else if(pedalGroup.includes(node.dataset.hold))node.style.removeProperty('--travel')
  }
  end(id){
    const contact=this.active.get(id)
    if(contact){
      this.active.delete(id)
      this.lift(contact.node)
    }
  }
  clear(){
    for(const id of this.active.keys())this.end(id)
  }
  read(v){
    let left=0,right=0
    const now=typeof performance!=='undefined'?performance.now():0
    for(const c of this.active.values()){
      if(c.type==='steer')v.turn=c.level
      else if(c.type==='left')left=1
      else if(c.type==='right')right=1
      else if(c.type==='brake'){
        const held=(now-(c.t0||now))/360
        c.level=clamp(.24+.76*held,.24,1)
        c.node.style.setProperty('--travel',c.level.toFixed(2))
        v.brake=Math.max(v.brake,c.level)
      }else if(c.type in v)v[c.type]=Math.max(v[c.type],c.level)
    }
    if(this.prefs.steering===0&&this.tiltReady){
      const target=tiltSteering(this.tiltRaw-this.tiltZero,this.prefs.reach)
      this.tiltLevel+=(target-this.tiltLevel)*.55
      v.turn+=this.tiltLevel
      const bar=typeof document!=='undefined'&&document.getElementById('tiltBar')
      if(bar){
        bar.style.setProperty('--tilt',this.tiltLevel.toFixed(3))
        bar.style.setProperty('--twist',(this.tiltLevel*85).toFixed(1)+'deg')
        bar.classList.toggle('active',Math.abs(this.tiltLevel)>.03)
      }
    }
    v.turn+=right-left
  }
}
