import {routeMcp} from "./coach-mcp.mjs";
// Stateless personal-use relay. All credentials belong to the requesting user.
// Never log request bodies, keys, provider responses or personal fitness data.
const ORIGIN="https://ur-chillguy.github.io";
const GARMIN="https://personal.connectapi.garmin.com";
const TOKEN=GARMIN+"/personalapitoken-service/personal-api/personal-api-key/token";
const MAX=48000;
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store, private","access-control-allow-origin":ORIGIN,"access-control-allow-methods":"GET, POST, OPTIONS","access-control-allow-headers":"content-type, x-user-key","vary":"Origin","x-content-type-options":"nosniff","referrer-policy":"no-referrer"}});
class Failure extends Error { constructor(message,status=400){super(message);this.status=status} }
const validDate=d=>typeof d==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&!isNaN(Date.parse(d+"T00:00:00Z"))&&new Date(d+"T00:00:00Z").toISOString().slice(0,10)===d;
const day=(d,n)=>new Date(Date.parse(d+"T00:00:00Z")+n*864e5).toISOString().slice(0,10);
const num=(v)=>v!==null&&v!==""&&typeof v!=="boolean"&&Number.isFinite(Number(v))?Number(v):null;
// Garmin's reference authenticator returns a plain-text JWT, not JSON.
// Don't follow redirects or expose exception bodies (they may contain credentials).
function networkReason(e){
  const m=String(e?.message||"").toLowerCase(),n=String(e?.name||"");
  if(n==="AbortError"||n==="TimeoutError"||/timeout|timed out|aborted/.test(m))return "timeout";
  if(/dns|resolve|enotfound/.test(m))return "dns";
  if(/tls|ssl|certificate/.test(m))return "tls";
  if(/header/.test(m))return "header";
  if(/connect|socket|network|fetch failed/.test(m))return "network";
  return "fetch";
}
async function upstream(url,init={},label="Garmin",asText=false){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),30000);
  try{
    let r;
    try{r=await fetch(url,{...init,redirect:"manual",signal:controller.signal,cache:"no-store"});}
    catch(e){throw new Failure(label+" tidak dapat dihubungi ["+networkReason(e)+"]",502)}
    if(r.status>=300&&r.status<400)throw new Failure(label+" redirect HTTP "+r.status+" — dihentikan untuk keamanan",502);
    if(!r.ok)throw new Failure(label+" HTTP "+r.status+(r.status===401||r.status===403?" — periksa key, izin dan masa berlaku":r.status===429?" — limit API tercapai":""),r.status===429?429:r.status===401||r.status===403?401:502);
    try{return asText?await r.text():await r.json()}catch{throw new Failure(label+" mengembalikan format yang tidak dikenali",502)}
  }finally{clearTimeout(timer)}
}
async function token(key){
  const raw=await upstream(TOKEN,{method:"POST",headers:{Authorization:"ApiKey "+key,Accept:"*/*"}},"Garmin token",true);
  let t=raw.trim();
  if(t.startsWith("{")||t.startsWith('"')){try{const x=JSON.parse(t);t=typeof x==="string"?x:x?.access_token||x?.accessToken||x?.token||""}catch{t=""}}
  if(typeof t!=="string"||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(t))throw new Failure("Garmin token: respons bukan JWT yang valid",502);
  return t;
}
const garminGet=(t,path)=>upstream(GARMIN+path,{headers:{Authorization:"Bearer "+t,Accept:"*/*"}},"Garmin");
function activityRows(x){
  const rows=Array.isArray(x)?x:x?.activities??x?.activityList??x?.items;
  if(!Array.isArray(rows))throw new Failure("Format daftar aktivitas Garmin belum dikenali",502);
  return rows.filter(a=>a?.activityId!=null).map(a=>{
    const s=a.summaryDTO||a;
    return {activityId:String(a.activityId),activityType:{typeKey:String(a.activityType?.typeKey||a.activityTypeDTO?.typeKey||a.activityType||"").slice(0,40)},activityName:String(a.activityName||"").slice(0,100),startTimeLocal:String(a.startTimeLocal||s.startTimeLocal||"").slice(0,30),duration:num(s.duration),distance:num(s.distance),averageHR:num(s.averageHR??s.averageHr),avgPower:num(s.avgPower??s.averagePower)};
  });
}
function wellnessOf(date,hrv,sleep,summary){
  const h=hrv?.hrvSummary||hrv||{}, s=sleep?.dailySleepDTO||sleep||{}, u=summary?.data?.[0]||summary?.userDailySummary||summary||{};
  return {date,hrv:num(h.lastNightAvg??h.lastNightAverage),hrvBaseline:num(h.weeklyAvg),sleepSeconds:num(s.sleepTimeSeconds??s.sleepSeconds),rhr:num(u.restingHeartRate),rhrBaseline:num(u.lastSevenDaysAvgRestingHeartRate)};
}
async function garminSync(key,body){
  const date=body.date;if(!validDate(date)||Math.abs(Date.now()-Date.parse(date+"T00:00:00Z"))>3*864e5)throw new Failure("Tanggal sinkronisasi tidak valid");
  const days=Math.min(28,Math.max(1,Number.isInteger(body.days)?body.days:14)),start=day(date,1-days);
  const t=await token(key);
  const activities=[];let truncated=false;
  for(let offset=0;offset<300;offset+=100){
    const x=await garminGet(t,"/activitylist-service/activities/search/activities?start="+offset+"&limit=100&startDate="+start+"&endDate="+date);
    const rows=activityRows(x);
    activities.push(...rows.filter(a=>a.startTimeLocal.slice(0,10)>=start&&a.startTimeLocal.slice(0,10)<=date));
    if(rows.length<100)break;if(offset===200)truncated=true;
  }
  const endpoints=[["HRV","/hrv-service/hrv/"+date],["Sleep","/sleep-service/sleep/dailySleep?date="+date],["RHR","/usersummary-service/v2/dailysummaries?startDate="+date+"&endDate="+date]];
  const parts=await Promise.allSettled(endpoints.map(([,p])=>garminGet(t,p)));
  const values=parts.map(p=>p.status==="fulfilled"?p.value:null);
  const warnings=parts.flatMap((p,i)=>p.status==="rejected"?[endpoints[i][0]+": data tidak tersedia"]:[]);
  if(truncated)warnings.push("Daftar aktivitas dibatasi 300; gunakan rentang lebih pendek");
  return {activities,wellness:wellnessOf(date,...values),warnings,start,end:date};
}
export default {async fetch(req,env){
  const path=new URL(req.url).pathname,origin=req.headers.get("origin");
  const mcp=await routeMcp(req,env);if(mcp)return mcp;
  if(path==="/health"&&req.method==="GET")return json({ok:true,version:"2.2.3-garmin-fix",garmin:"personal-read",ai:"mcp",mcp:true,paidAiEnabled:false});
  if(origin!==ORIGIN)return json({error:"Origin ditolak"},403);
  if(req.method==="OPTIONS")return json(null);
  if(req.method!=="POST")return json({error:"Method tidak didukung"},405);
  if(path==="/coach")return json({error:"AI API dinonaktifkan; gunakan AI milik pengguna melalui konektor atau handoff"},410);
  if(!["/garmin/test","/garmin/sync"].includes(path))return json({error:"Not found"},404);
  try{
    if(!env.RATE)throw new Failure("Rate limit belum dikonfigurasi",503);
    const limit=await env.RATE.limit({key:req.headers.get("CF-Connecting-IP")||"unknown"});
    if(!limit.success)throw new Failure("Terlalu banyak permintaan",429);
    const key=req.headers.get("x-user-key")?.trim();
    if(!key||key.length<8||key.length>4096||/[\r\n]/.test(key))throw new Failure("Masukkan API key milik sendiri");
    if(!req.headers.get("content-type")?.includes("application/json"))throw new Failure("JSON diperlukan",415);
    if(Number(req.headers.get("content-length"))>MAX)throw new Failure("Request terlalu besar",413);
    const reader=req.body?.getReader();if(!reader)throw new Failure("Request body kosong");
    let size=0;const chunks=[];while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>MAX){await reader.cancel();throw new Failure("Request terlalu besar",413)}chunks.push(value)}
    const all=new Uint8Array(size);let i=0;for(const c of chunks){all.set(c,i);i+=c.length}
    let b;try{b=JSON.parse(new TextDecoder().decode(all));if(!b||typeof b!=="object"||Array.isArray(b))throw Error()}catch{throw new Failure("JSON tidak valid")}
    if(path==="/garmin/test"){const t=await token(key);await garminGet(t,"/activity-service/activity/activityTypes/simple");return json({ok:true})}
    if(path==="/garmin/sync")return json(await garminSync(key,b));
    return json({error:"Not found"},404);
  }catch(e){return json({error:e instanceof Failure?e.message:"Permintaan gagal; coba kembali"},e instanceof Failure?e.status:500)}
}};
