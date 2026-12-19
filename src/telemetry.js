import {curve,sections,stageAt,LENGTH} from './route.js'
import {lineup} from './motor.js'
import {weatherNames} from './climate.js'

const STORAGE_KEY='strada-flags-1'
const MAX_FRAMES=150 // 15 seconds at 10 Hz
const STEP=0.1
const r=(n,d=2)=>Number((n||0).toFixed(d))
const steerNames=['Tilt','Slider','Buttons']
const reachNames=['Short','Standard','Long']
const cameraNames=['Chase','Wide','Hood','Bumper','Driver']

export class TelemetryRecorder{
  constructor(){
    this.frames=[]
    this.impacts=[]
    this.nextAt=0
  }
  reset(){
    this.frames.length=0
    this.impacts.length=0
    this.nextAt=0
  }
  sample(s,input,deck){
    if(s.time<this.nextAt&&this.frames.length)return
    if(s.time<this.nextAt-1)this.reset()
    this.nextAt=s.time+STEP
    const speed=Math.abs(s.vel)
    const beta=Math.atan2(s.sideVel,Math.max(2.4,speed))
    this.frames.push({
      t:r(s.time,2),
      d:r(s.d,1),
      l:r(s.l,2),
      kmh:r(s.kmh,1),
      gear:s.gear,
      rpm:Math.round(s.rpm),
      turn:r(input?.turn,3),
      tiltDeg:r((deck?.tiltRaw||0)-(deck?.tiltZero||0),1),
      gas:r(input?.throttle,2),
      brake:r(input?.brake,2),
      hand:r(input?.hand,2),
      steerDeg:r(s.steer*57.2958,2),
      yawDeg:r(s.yaw*57.2958,2),
      betaDeg:r(beta*57.2958,2),
      axG:r(s.ax/9.81,2),
      ayG:r(s.ay/9.81,2),
      fUse:r(s.frontUse,2),
      rUse:r(s.rearUse,2),
      us:r(s.understeer,2),
      os:r(s.oversteer,2),
      k:r(curve(s.d),4),
      grip:r(s.gripMax,1),
      scrape:r(s.scrape,2),
      shoulder:r(s.ride?.shoulder,2)
    })
    if(this.frames.length>MAX_FRAMES)this.frames.shift()
  }
  impact(s,data){
    this.impacts.push({
      t:r(s.time,2),
      d:r(s.d,1),
      l:r(s.l,2),
      kmh:r(s.kmh,1),
      deltaV:r(data?.deltaV,2),
      side:data?.side||0,
      scrape:!!data?.scrape,
      traffic:!!data?.traffic,
      critical:!!data?.critical
    })
    if(this.impacts.length>15)this.impacts.shift()
  }
  snapshot(s,input,deck,prefs){
    const k=curve(s.d)
    const section=sections[stageAt(s.d)]?.name||'Route'
    const speed=Math.abs(s.vel)
    const beta=Math.atan2(s.sideVel,Math.max(2.4,speed))
    return {
      id:'f_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,6),
      createdAt:new Date().toISOString(),
      note:'',
      tags:[],
      location:{
        section,
        d:r(s.d,1),
        l:r(s.l,2),
        progressPct:r(100*s.d/LENGTH,1),
        curve:r(k,4),
        radiusM:Math.abs(k)>1e-4?Math.round(1/Math.abs(k)):null
      },
      setup:{
        car:lineup[s.carId]?.name||'Car '+s.carId,
        assist:s.assist,
        steering:steerNames[prefs.steering]||'Tilt',
        reach:reachNames[prefs.reach]||'Standard',
        weather:weatherNames[prefs.weather]||'Dry',
        camera:cameraNames[prefs.camera]||'Chase',
        hasPressure:!!deck?.hasPressure,
        viewport:typeof innerWidth==='number'?innerWidth+'x'+innerHeight:'unknown'
      },
      current:{
        t:r(s.time,2),
        kmh:r(s.kmh,1),
        gear:s.gear,
        turn:r(input?.turn,3),
        tiltDeg:r((deck?.tiltRaw||0)-(deck?.tiltZero||0),1),
        gas:r(input?.throttle,2),
        brake:r(input?.brake,2),
        steerDeg:r(s.steer*57.2958,2),
        yawDeg:r(s.yaw*57.2958,2),
        betaDeg:r(beta*57.2958,2),
        axG:r(s.ax/9.81,2),
        ayG:r(s.ay/9.81,2),
        frontUse:r(s.frontUse,2),
        rearUse:r(s.rearUse,2),
        understeer:r(s.understeer,2),
        oversteer:r(s.oversteer,2),
        gripMax:r(s.gripMax,1),
        tyreDamage:(s.tyreDamage||[0,0,0,0]).map(v=>r(v,2))
      },
      recentImpacts:this.impacts.filter(x=>s.time-x.t<=15),
      trace:this.frames.slice()
    }
  }
  async saveFlag(flag){
    // Always store locally first so nothing is lost if offline
    try{
      const saved=JSON.parse(localStorage.getItem(STORAGE_KEY)||'[]')
      saved.unshift(flag)
      localStorage.setItem(STORAGE_KEY,JSON.stringify(saved.slice(0,25)))
    }catch{}
    try{
      const res=await fetch('./api/flags',{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify(flag)
      })
      if(res.ok)return await res.json()
    }catch{}
    return {ok:false,localOnly:true,id:flag.id}
  }
}
