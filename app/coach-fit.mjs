// Garmin FIT workout (profile message IDs 0, 26, 27), ZIP store method.
const bytes=s=>Uint8Array.from([...String(s)].map(c=>c.charCodeAt(0)&127));
const le=(v,n)=>Array.from({length:n},(_,i)=>(v>>> (i*8))&255);
const ascii=(s,n)=>{const a=bytes(String(s).normalize("NFKD").replace(/[^\x20-\x7e]/g," ").slice(0,n-1));return [...a,...Array(n-a.length).fill(0)]};
export function fitCRC(a){let c=0;for(const b of a){c^=b;for(let i=0;i<8;i++)c=(c&1)?(c>>>1)^0xa001:c>>>1;}return c}
export function crc32(a){let c=0xffffffff;for(const b of a){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}return(c^0xffffffff)>>>0}
const enumType=0, u16=0x84,u32=0x86,u32z=0x8c,str=7;
const def=(local,global,fields)=>[0x40|local,0,0,...le(global,2),fields.length,...fields.flat()];
const hash=s=>crc32(bytes(s))||1;
export function encodeWorkout(session,steps,{revision=0,createdAt=Date.now(),poolLength=null}={}){
  const sport={run:1,bike:2,swim:5}[session.sport];
  if(!sport||!steps.length||steps.length>100)throw Error("Workout tidak didukung");
  if(sport===5&&(![25,50,22.86].includes(poolLength)||steps.some(s=>s.intensity!=="rest"&&s.unit!=="distance"||s.unit==="distance"&&Math.abs(s.duration/poolLength-Math.round(s.duration/poolLength))>.001)))throw Error("Renang kolam: pilih panjang kolam 25/50 m dan step berbasis jarak yang sesuai");
  const label=(session.date.slice(5)+" "+(session.title||session.type||session.sport)).slice(0,31);
  const serial=hash([session.date,session.id,revision,createdAt].join("|"));
  const time=Math.max(0,Math.floor(createdAt/1000)-631065600);
  const data=[];
  data.push(...def(0,0,[[0,1,enumType],[1,2,u16],[2,2,u16],[3,4,u32z],[4,4,u32]]),0,5,...le(255,2),0,0,...le(serial,4),...le(time,4));
  const workoutFields=[[4,1,enumType],[6,2,u16],[8,32,str]];
  if(sport===5)workoutFields.push([11,1,enumType],[14,2,u16],[15,1,enumType]);
  data.push(...def(1,26,workoutFields),1,sport,...le(steps.length,2),...ascii(label,32));
  if(sport===5)data.push(17,...le(Math.round(poolLength*100),2),poolLength===22.86?1:0);
  data.push(...def(2,27,[[254,2,u16],[0,32,str],[1,1,enumType],[2,4,u32],[3,1,enumType],[4,4,u32],[5,4,u32],[6,4,u32],[7,1,enumType],[8,128,str]]));
  const intensities={active:0,rest:1,warmup:2,cooldown:3};
  steps.forEach((s,i)=>{
    if(!["time","distance"].includes(s.unit)||!(s.intensity in intensities)||!Number.isFinite(s.duration)||s.duration<=0)throw Error("Step tidak valid");
    const raw=Math.round(s.duration*(s.unit==="distance"?100:1000));
    if(raw>=0xffffffff)throw Error("Step terlalu panjang");
    let target=2,tv=0,low=0xffffffff,high=0xffffffff;
    if(s.target==="hr"&&Number.isInteger(s.zone)&&s.zone>=1&&s.zone<=5){target=1;tv=s.zone}
    if(s.target==="power"&&Number.isInteger(s.zone)&&s.zone>=1&&s.zone<=7){target=4;tv=s.zone}
    if(s.range&&["speed","power","hr"].includes(s.target)){
      const [a,b]=s.range;if(!Number.isFinite(a)||!Number.isFinite(b)||a<=0||b<a)throw Error("Target tidak valid");
      target={speed:0,hr:1,power:4}[s.target];tv=0;
      const convert=x=>Math.round(s.target==="speed"?x*1000:x+(s.target==="hr"?100:1000));low=convert(a);high=convert(b);
    }
    data.push(2,...le(i,2),...ascii(s.name,32),s.unit==="distance"?1:0,...le(raw,4),target,...le(tv,4),...le(low,4),...le(high,4),intensities[s.intensity],...ascii(s.notes||"",128));
  });
  const head=[14,0x10,...le(2184,2),...le(data.length,4),46,70,73,84];head.push(...le(fitCRC(head),2));
  const file=Uint8Array.from([...head,...data]);return Uint8Array.from([...file,...le(fitCRC(file),2)]);
}
export function zipFiles(entries){
  const local=[],central=[];let offset=0,centralSize=0;
  for(const e of entries){
    const name=bytes(e.name),d=e.data,crc=crc32(d),size=d.length;
    const l=Uint8Array.from([80,75,3,4,20,0,0,0,0,0,0,0,33,0,...le(crc,4),...le(size,4),...le(size,4),...le(name.length,2),0,0,...name]);
    const c=Uint8Array.from([80,75,1,2,20,0,20,0,0,0,0,0,0,0,33,0,...le(crc,4),...le(size,4),...le(size,4),...le(name.length,2),...le(0,2),...le(0,2),...le(0,2),...le(0,2),...le(0,4),...le(offset,4),...name]);
    local.push(l,d);central.push(c);offset+=l.length+d.length;centralSize+=c.length;
  }
  const end=Uint8Array.from([80,75,5,6,0,0,0,0,...le(entries.length,2),...le(entries.length,2),...le(centralSize,4),...le(offset,4),0,0]);
  const out=new Uint8Array(offset+centralSize+end.length);let pos=0;for(const a of [...local,...central,end]){out.set(a,pos);pos+=a.length}return out;
}
export function buildWorkoutZip(draft,preview,{poolLength=null}={}){
  if(!draft?.approved||!preview.length)throw Error("Setujui rencana terlebih dahulu");
  const entries=[],report=[];const createdAt=Date.parse(draft.createdAt);
  for(const [i,p] of preview.entries()){
    const s=p.session;const title=String(s.title||s.type||s.sport).replace(/[^a-zA-Z0-9_-]/g,"-").slice(0,24);
    const name=s.date+"-"+String(i+1).padStart(2,"0")+"-"+title+".fit";
    try{if(!p.supported)throw Error(p.reason||"Tidak didukung");const data=encodeWorkout(s,p.steps,{revision:draft.version,createdAt:Number.isFinite(createdAt)?createdAt:Date.now(),poolLength});entries.push({name:"workouts/"+name,data});report.push({date:s.date,title:s.title,file:name,steps:p.steps});}
    catch(e){report.push({date:s.date,title:s.title,skipped:e.message});}
  }
  if(!entries.length)throw Error("Tidak ada sesi FIT yang didukung dalam draft ini");
  const manifest={start:draft.start,end:draft.end,version:draft.version,warning:"FIT manual: tanggal pada nama file, bukan kalender Garmin. Periksa langkah dan target pada device. Sesi skipped tidak disalin.",workouts:report};
  entries.push({name:"README.txt",data:bytes("ur.coachguy - manual Garmin workout transfer\r\nExtract workouts/*.fit and copy only those FIT files to GARMIN/NewFiles on a compatible device. Safely eject. Review every workout on the device. Calendar scheduling is NOT guaranteed. See manifest.json for skipped sessions and targets.\r\n")},{name:"manifest.json",data:bytes(JSON.stringify(manifest,null,2).replace(/[^\x20-\x7e\r\n]/g," "))});
  return {data:zipFiles(entries),manifest,count:entries.length-2};
}
