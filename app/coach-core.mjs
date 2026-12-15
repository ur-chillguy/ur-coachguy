// Pure, deterministic training decisions. No credentials, network or health diagnosis.
export const isoDate = (date = new Date()) => [date.getFullYear(),String(date.getMonth()+1).padStart(2,"0"),String(date.getDate()).padStart(2,"0")].join("-");
export function addDays(date, n) {
  const d = new Date(date+"T12:00:00"); d.setDate(d.getDate()+n); return isoDate(d);
}
const finite = x => x !== null && x !== "" && Number.isFinite(Number(x)) ? Number(x) : null;
export function normalizeActivities(rows) {
  if (!Array.isArray(rows)) throw new Error("Format activity Garmin belum dikenali");
  const seen = new Map();
  for (const a of rows) {
    if (a.activityId == null) continue;
    const key = String(a.activityType?.typeKey || a.activityType || "").toLowerCase();
    const sport = /run/.test(key) ? "run" : /cycl|bik/.test(key) ? "bike" : /swim/.test(key) ? "swim" : "other";
    const date=String(a.startTimeLocal || "").slice(0,10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const duration=finite(a.duration);
    seen.set(String(a.activityId),{id:String(a.activityId),date,sport,title:String(a.activityName || key).slice(0,100),minutes:duration===null?null:Math.round(duration/60),distanceM:finite(a.distance),heartRate:finite(a.averageHR),powerW:finite(a.avgPower ?? a.averagePower),source:"garmin"});
  }
  return [...seen.values()].sort((a,b)=>b.date.localeCompare(a.date));
}
export function mergeActivities(old, fresh) {
  return [...new Map([...old,...fresh].map(x=>[x.id,x])).values()].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,1000);
}
export function readiness({today,feedback=[],wellness=null,logs=[]}) {
  const recent=feedback.filter(x=>x.date>=addDays(today,-2)&&x.date<=today);
  const flags=[]; const critical=recent.find(x=>x.pain||x.ill||x.redFlag);
  if(critical) return {status:"stop",flags:["Nyeri/gejala sakit dilaporkan; jangan otomatis mengganti dengan sesi berat."],action:"rest"};
  const high=recent.some(x=>x.fatigue==="high" || Number(x.rpe)>=8 && (!Array.isArray(x.target)||Number(x.rpe)>x.target[1])) || logs.some(x=>x.date>=addDays(today,-2)&&x.date<=today&&Number.isFinite(x.rpe)&&Array.isArray(x.target)&&x.rpe>x.target[1]&&x.rpe>=7);
  if(high) flags.push("Usaha/kelelahan tinggi dalam 48 jam terakhir");
  const date=wellness?.date;
  const fresh=!!date&&date>=addDays(today,-1)&&date<=today;
  const sleep=fresh?finite(wellness.sleepSeconds):null;
  const hrv=fresh?finite(wellness.hrv):null;
  const baseline=fresh?finite(wellness.hrvBaseline):null;
  const resting=fresh?finite(wellness.rhr):null;
  const rhrBase=fresh?finite(wellness.rhrBaseline):null;
  if(sleep!==null&&sleep>=0&&sleep<21600) flags.push("Tidur kurang dari 6 jam");
  if(hrv!==null&&baseline!==null&&baseline>0&&hrv<baseline*.8) flags.push("HRV di bawah baseline pribadi");
  if(resting!==null&&rhrBase!==null&&resting>=rhrBase+5) flags.push("HR istirahat di atas baseline pribadi");
  if(high||flags.length>=2) return {status:"low",flags,action:"reduce"};
  if(flags.length) return {status:"caution",flags,action:"hold"};
  const quality=logs.filter(x=>x.date>=addDays(today,-7)&&x.date<=today&&Number.isFinite(x.rpe)&&Array.isArray(x.target)&&x.target.length===2&&x.target.every(Number.isFinite));
  const easier=quality.length>=3&&quality.every(x=>x.rpe<x.target[0])&&fresh&&sleep!==null&&sleep>=25200&&hrv!==null&&baseline!==null&&baseline>0&&hrv>=baseline*.9&&resting!==null&&rhrBase!==null&&resting<rhrBase+5;
  return {status:easier?"good":fresh?"stable":"unknown",flags:[easier?"Tiga atau lebih sesi terasa lebih ringan, dengan recovery stabil":fresh?"Tidak ada sinyal penurunan yang tersedia":"Data recovery belum cukup; jangan menaikkan beban"],action:easier?"progress":"hold"};
}
export function makeDraft({today,sessions,feedback=[],wellness=null,logs=[],revision=0}) {
  const last=addDays(today,6), r=readiness({today,feedback,wellness,logs});
  let reduced=false, progressed=false;
  const items=sessions.filter(s=>s.date>=today&&s.date<=last&&!s.completed).sort((a,b)=>a.date.localeCompare(b.date)).map(s=>{
    const item={...s,originalMinutes:s.min,originalType:s.type,change:null};
    if(r.action==="rest") return {...item,min:0,type:"rest",title:"Istirahat",race:false,change:"Tahan sesi sampai check-in dan evaluasi ulang kondisi",summary:null,steps:[]};
    if(r.action==="reduce" && !s.race && ["run","bike","swim"].includes(s.sport) && s.date<=addDays(today,1) && s.min>=15) {
      reduced=true; return {...item,min:Math.min(40,Math.max(10,Math.floor(s.min*.6/5)*5)),type:"recovery",title:"Recovery "+s.sport,change:"Kurangi beban setelah feedback/recovery",summary:null,steps:[],xrpe:[2,3]};
    }
    if(r.action==="progress"&&!progressed&&!s.race&&["run","bike"].includes(s.sport)&&s.type==="easy"&&s.ph!=="taper"&&s.min>=25) {
      progressed=true; const extra=Math.min(5,Math.floor(s.min*.05)); if(extra>0)return {...item,min:s.min+extra,change:"Usulan progresi volume kecil; persetujuan diperlukan",summary:null,steps:[]};
    }
    return item;
  });
  return {version:revision+1,createdAt:new Date().toISOString(),start:today,end:last,readiness:r,items,approved:false};
}
// Strict workout compiler: explicitly supported sessions only; no guessing a complex prescription.
export function workoutSteps(s) {
  const out=[]; const push=(name,duration,intensity,target="open",zone=0,unit="time")=>{if(!Number.isFinite(duration)||duration<=0)throw Error("Durasi step tidak valid");out.push({name,duration,intensity,target,zone,unit});};
  const endurance=["run","bike","swim"].includes(s.sport);
  if(!endurance||s.race||s.type==="rest"||!Number.isFinite(s.min)||s.min<=0)throw Error("Sesi tidak didukung");
  const notes=String(s.summary?.tgt||"").slice(0,160);
  const isBike=s.sport==="bike", isSwim=s.sport==="swim";
  if(s.type==="recovery"){push("Recovery / RPE 2-3",s.min*60,"active");return out;}
  if(!isSwim && ["easy","long"].includes(s.type)) {
    if(/lari-jalan|pace race/i.test(s.summary?.main||""))throw Error("Sesi khusus perlu review manual");
    const total=s.min*60, warm=Math.min(300,Math.floor(total/4)), cool=warm;
    push("Warm up",warm,"warmup");push("Easy / RPE 3-4",total-warm-cool,"active");push("Cool down",cool,"cooldown");return out;
  }
  const main=String(s.summary?.main||""), match=main.match(/^(\d+)\s*[×x]\s*(\d+(?:[.,]\d+)?)\s*(mnt|dtk|m\b)/i), single=main.match(/^(\d+)\s*mnt nonstop/i);
  if(!["tempo","threshold","vo2","interval","racepace","opener","easy"].includes(s.type)||(!match&&!single))throw Error("Struktur sesi belum bisa diekspor tanpa menebak");
  const n=match?Number(match[1]):1, val=match?Number(match[2].replace(",",".")):Number(single[1]), unit=match?.[3]==="m"?"distance":"time";
  const duration=unit==="distance"?val:val*(match?.[3]==="dtk"?1:60);
  if(n<1||n>40||duration<=0||isSwim&&unit!=="distance")throw Error("Struktur interval tidak didukung");
  const restMatch=String(s.summary?.rest||"").match(/(\d+)\s*(mnt|dtk)/i);
  const recovery=restMatch?Number(restMatch[1])*(restMatch[2]==="mnt"?60:1):0;
  if(n>1&&!recovery)throw Error("Durasi recovery tidak jelas");
  // Warm-up/cool-down are a preview prescription; show exact exported steps before approval.
  if(isSwim) {push("Warm up",200,"warmup","open",0,"distance");}
  else push("Warm up",isBike?600:900,"warmup");
  for(let i=0;i<n;i++){push("Rep "+(i+1),duration,"active","open",0,unit);if(i<n-1)push("Recovery",recovery,"rest");}
  if(isSwim)push("Cool down",100,"cooldown","open",0,"distance");else push("Cool down",420,"cooldown");
  // For now, targets are text notes and RPE: no fabricated device HR/power zones.
  if(notes)out.filter(x=>x.intensity==="active").forEach(x=>x.notes=notes);
  return out;
}
export function exportPreview(draft,options={}){
  return draft.items.map(s=>{try{return {session:s,steps:applyTargets(workoutSteps(s),s,options),supported:true};}catch(e){return {session:s,supported:false,reason:e.message};}});
}
export function assertApproved(draft,today){
  if(!draft?.approved||draft.start!==today||!Array.isArray(draft.items)||!draft.items.length)throw Error("Setujui ulang rencana 7 hari yang aktif");
  return draft;
}

// Use actual device zones only if the athlete explicitly selects that target mode.
export function applyTargets(steps,session,{targets="open"}={}){
  const hard=["tempo","threshold","vo2","interval","racepace","opener"].includes(session.type);
  const zones={tempo:3,threshold:4,vo2:5,interval:5,racepace:0,opener:0,easy:2,long:2,recovery:1};
  return steps.map(s=>{
    const next={...s};
    if(targets==="open"||session.sport==="swim"||hard&&targets==="hr")return next;
    if(targets==="hr"&&session.sport==="run"||targets==="power"&&session.sport==="bike"){
      const z=s.intensity==="active"?zones[session.type]:s.intensity==="rest"?1:1;
      if(z)Object.assign(next,{target:targets,zone:z});
    }return next;
  });
}
export function reduceFromFeedback(draft,{sessionId,action,today}){
  if(!draft||draft.start!==today)throw Error("Buat draft terbaru dahulu");
  if(draft.readiness?.status==="stop"&&action!=="rest")throw Error("Sesi berat maupun recovery ditahan sampai evaluasi ulang");
  if(!["recovery","rest"].includes(action))throw Error("AI hanya dapat mengusulkan penurunan beban");
  const current=draft.items.find(x=>x.id===sessionId);
  if(!current||current.date<today||current.race||current.type==="rest")throw Error("Sesi tidak dapat diubah");
  const items=draft.items.map(x=>x.id!==sessionId?x:action==="rest"?{...x,min:0,type:"rest",title:"Istirahat",change:"Usulan coach: istirahat",summary:null,steps:[]}:{...x,min:Math.min(40,Math.floor(x.min*.6)),type:"recovery",title:"Recovery "+x.sport,summary:null,steps:[],xrpe:[2,3],change:"Usulan coach: penurunan beban"});
  if(action==="recovery"&&(!["run","bike","swim"].includes(current.sport)||current.min<10))throw Error("Pilih istirahat untuk sesi ini");
  return {...draft,items,version:draft.version+1,createdAt:new Date().toISOString(),approved:false};
}
export function activityStats(rows,today){
  const recent=rows.filter(a=>a.date>=addDays(today,-6)&&a.date<=today);
  return {sessions:recent.length,minutes:recent.reduce((n,a)=>n+(Number.isFinite(a.minutes)?a.minutes:0),0),distanceKm:recent.reduce((n,a)=>n+(Number.isFinite(a.distanceM)?a.distanceM:0),0)/1000};
}

// Never infer completion or RPE from an activity unless the athlete confirms the match.
export function matchCandidates(sessions,activities,matches={}){
 const used=new Set(Object.values(matches).map(x=>x.activityId));
 const pool=sessions.filter(s=>!s.completed&&s.type!=="rest"&&!s.race&&!matches[s.id]);
 return pool.flatMap(s=>{
   const a=activities.filter(a=>!used.has(a.id)&&a.date===s.date&&a.sport===s.sport&&Number.isFinite(a.minutes)&&a.minutes>0);
   if(a.length!==1||pool.filter(x=>x.date===s.date&&x.sport===s.sport).length!==1)return [];
   return [{session:s,activity:a[0],durationRatio:s.min>0?a[0].minutes/s.min:null}];
 }).sort((a,b)=>b.session.date.localeCompare(a.session.date));
}
export function trainingLoad(logs,today){
 const recent=logs.filter(x=>x.date>=addDays(today,-6)&&x.date<=today&&Number.isFinite(x.rpe)&&x.rpe>=1&&x.rpe<=10&&Number.isFinite(x.minutes)&&x.minutes>0);
 return {sessionRpeLoad:recent.reduce((n,x)=>n+x.rpe*x.minutes,0),sessions:recent.length};
}
