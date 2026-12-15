// No paid AI or provider credentials. Only explicit, expiring snapshots.
const HOST="https://ur-coachguy-api.westerndotvoice.workers.dev", WEB="https://ur-chillguy.github.io", SCOPE="coach", TTL=86400;
const now=()=>Math.floor(Date.now()/1000), random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,"0")).join("");
const digest=async(s)=>new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)));
const hash=async(s)=>Array.from(await digest(s),x=>x.toString(16).padStart(2,"0")).join("");
const challenge=async(s)=>btoa(String.fromCharCode(...await digest(s))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const key=s=>typeof s==="string"&&/^[a-f0-9]{64}$/.test(s), bearer=r=>r.headers.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1];
const headers={"cache-control":"no-store, private","access-control-allow-origin":WEB,"access-control-allow-methods":"GET,POST,OPTIONS","access-control-allow-headers":"content-type,authorization,mcp-protocol-version,accept","vary":"Origin","x-content-type-options":"nosniff","referrer-policy":"no-referrer"};
const json=(v,s=200,h={})=>new Response(JSON.stringify(v),{status:s,headers:{...headers,"content-type":"application/json; charset=utf-8",...h}});
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status})};
const q=(db,s,...a)=>db.prepare(s).bind(...a);
const str=(x,max=120)=>typeof x==="string"?x.slice(0,max):"";
const date=x=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(x);
const num=(x,max)=>typeof x==="number"&&Number.isFinite(x)&&x>=0&&x<=max?x:null;
const choice=(x,values)=>values.includes(x)?x:null;
const escape=x=>String(x).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function read(req,form=false){
 if(Number(req.headers.get("content-length"))>28000)fail("Request too large",413);
 const reader=req.body?.getReader();if(!reader)fail("Missing body");
 const parts=[];let size=0;while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>28000){await reader.cancel();fail("Request too large",413)}parts.push(value)}
 const bytes=new Uint8Array(size);let i=0;for(const a of parts){bytes.set(a,i);i+=a.length}
 const raw=new TextDecoder().decode(bytes);
 try{const b=form?Object.fromEntries(new URLSearchParams(raw)):JSON.parse(raw);if(!b||typeof b!=="object"||Array.isArray(b))throw Error();return b}catch{fail("Invalid body")}
}
function sanitize(x){
 if(!x||!Number.isInteger(x.version)||x.version<1||!date(x.start)||!date(x.end)||!Array.isArray(x.sessions)||x.sessions.length>40)fail("Invalid snapshot");
 const sessions=x.sessions.map(s=>({id:str(s.id,100),date:date(s.date)?s.date:null,sport:choice(s.sport,["run","bike","swim","strength","mobility","rest"])||"other",type:str(s.type,32),minutes:num(s.minutes,1200),race:s.race===true,title:str(s.title,90)}));
 if(sessions.some(s=>!s.id||!s.date||s.date<x.start||s.date>x.end||s.minutes===null)||new Set(sessions.map(s=>s.id)).size!==sessions.length)fail("Invalid session");
 return {version:x.version,start:x.start,end:x.end,sessions,readiness:{status:choice(x.readiness?.status,["good","stable","unknown","caution","low","stop"])||"unknown",flags:Array.isArray(x.readiness?.flags)?x.readiness.flags.slice(0,6).map(f=>str(f,160)):[]},feedback:Array.isArray(x.feedback)?x.feedback.slice(-7).filter(f=>date(f.date)).map(f=>({date:f.date,rpe:num(f.rpe,10),fatigue:choice(f.fatigue,["normal","high"]),pain:f.pain===true})):[]};
}
function demo(){const t=new Date().toISOString().slice(0,10);return {demo:true,version:1,start:t,end:new Date(Date.now()+6*864e5).toISOString().slice(0,10),readiness:{status:"low",flags:["Fictional example: athlete reported high fatigue"]},sessions:[{id:"demo-run",date:t,sport:"run",type:"interval",minutes:45,race:false,title:"Demo interval"}],feedback:[{date:t,rpe:9,fatigue:"high",pain:false}]}}
const tools=[
 {name:"get_training_plan",description:"Read the athlete's explicitly shared training snapshot. Demo data is fictional.",inputSchema:{type:"object",properties:{},additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false}},
 {name:"get_readiness",description:"Read shared recovery status and manual feedback. Not a diagnosis.",inputSchema:{type:"object",properties:{},additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false}},
 {name:"propose_adjustment",description:"Queue one conservative reduction for athlete review. Does not modify training. No load increase, no race edits.",inputSchema:{type:"object",properties:{sessionId:{type:"string"},version:{type:"integer"},action:{type:"string",enum:["rest","recovery"]},reason:{type:"string",maxLength:300}},required:["sessionId","version","action","reason"],additionalProperties:false},annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false}}
];
const rpc=(id,result)=>json({jsonrpc:"2.0",id,result}), err=(id,code,message)=>json({jsonrpc:"2.0",id:id??null,error:{code,message}});
const content=v=>({content:[{type:"text",text:JSON.stringify(v)}]});
function validateProposal(snap,a){
 const s=snap.sessions.find(s=>s.id===a.sessionId);
 return !!s&&!s.race&&s.type!=="rest"&&s.date>=new Date().toISOString().slice(0,10)&&a.version===snap.version&&["rest","recovery"].includes(a.action)&&!(a.action==="recovery"&&(!["run","bike","swim"].includes(s.sport)||s.minutes<10||snap.readiness.status==="stop"))&&typeof a.reason==="string"&&a.reason.length<=300;
}
async function mcp(req,env,row,isDemo){
 if(req.method!=="POST")return json({error:"Method not allowed"},405,{allow:"POST"});
 const b=await read(req),id=b.id,p=b.params||{},list=(isDemo?tools.slice(0,2):tools).map(t=>({...t,securitySchemes:isDemo?[{type:"noauth"}]:[{type:"oauth2",scopes:[SCOPE]}]}));
 if(b.jsonrpc!=="2.0"||typeof b.method!=="string")return err(id,-32600,"Invalid Request");
 if(b.method==="initialize")return rpc(id,{protocolVersion:["2025-11-25","2025-06-18","2025-03-26"].includes(p.protocolVersion)?p.protocolVersion:"2025-11-25",capabilities:{tools:{}},serverInfo:{name:"ur.coachguy",version:"2.2-beta"}});
 if(b.method.startsWith("notifications/"))return new Response(null,{status:202,headers});
 if(b.method==="ping")return rpc(id,{});
 if(b.method==="tools/list")return rpc(id,{tools:list});
 if(b.method==="resources/list")return rpc(id,{resources:[]});
 if(b.method==="prompts/list")return rpc(id,{prompts:[]});
 if(b.method!=="tools/call")return err(id,-32601,"Method not found");
 const snap=isDemo?demo():JSON.parse(row.payload),a=p.arguments||{};
 if(p.name==="get_training_plan")return rpc(id,content(snap));
 if(p.name==="get_readiness")return rpc(id,content({version:snap.version,readiness:snap.readiness,feedback:snap.feedback,demo:isDemo}));
 if(p.name!=="propose_adjustment"||isDemo)return err(id,-32602,"Tool unavailable");
 if(!validateProposal(snap,a))return rpc(id,{...content({error:"Invalid or stale proposal; only a reduction is permitted."}),isError:true});
 const proposal={sessionId:a.sessionId,version:a.version,action:a.action,reason:str(a.reason,300),createdAt:new Date().toISOString()};
 const r=await q(env.DB,"UPDATE snapshots SET proposal=? WHERE owner=? AND payload=? AND expires>?",JSON.stringify(proposal),row.owner,row.payload,now()).run();
 return rpc(id,content({queued:r.meta.changes===1,applied:false,message:"Review the proposal in ur.coachguy."}));
}
const validRedirect=s=>{try{const u=new URL(s);return u.protocol==="https:"&&!u.username&&!u.password&&!u.hash&&!u.port&&["chatgpt.com","chat.openai.com","platform.openai.com","claude.ai","www.claude.ai"].includes(u.hostname)&&((["chatgpt.com","chat.openai.com"].includes(u.hostname)&&(/^(?:\/connector\/oauth\/[A-Za-z0-9_-]+|\/connector_platform_oauth_redirect)$/.test(u.pathname)))||(["claude.ai","www.claude.ai"].includes(u.hostname)&&u.pathname==="/api/mcp/auth_callback"))&&s.length<=500}catch{return false}};
const authMeta=()=>({issuer:HOST,authorization_endpoint:HOST+"/authorize",token_endpoint:HOST+"/token",registration_endpoint:HOST+"/register",response_types_supported:["code"],grant_types_supported:["authorization_code"],token_endpoint_auth_methods_supported:["none"],code_challenge_methods_supported:["S256"],scopes_supported:[SCOPE]});
const resourceMeta=()=>({resource:HOST+"/mcp",authorization_servers:[HOST],scopes_supported:[SCOPE],bearer_methods_supported:["header"]});
const deny=()=>json({error:"Authorization required"},401,{"www-authenticate":'Bearer resource_metadata="'+HOST+'/.well-known/oauth-protected-resource/mcp", scope="coach"'});
async function ownerRow(db,k){if(!key(k))return null;return q(db,"SELECT owner,payload,expires,proposal FROM snapshots WHERE owner=? AND expires>?",await hash(k),now()).first()}
async function tokenRow(db,k){if(!key(k))return null;return q(db,"SELECT s.owner,s.payload,s.expires,s.proposal FROM tokens t JOIN snapshots s ON t.owner=s.owner WHERE t.hash=? AND t.expires>? AND s.expires>?",await hash(k),now(),now()).first()}
async function clean(db){for(const t of ["snapshots","tokens","auth_codes","clients"])await q(db,"DELETE FROM "+t+" WHERE rowid IN (SELECT rowid FROM "+t+" WHERE expires<=? LIMIT 20)",now()).run()}
async function verifyAuth(env,p){
 if(p.response_type!=="code"||p.code_challenge_method!=="S256"||!/^[A-Za-z0-9_-]{43}$/.test(p.code_challenge||"")||!p.state||p.state.length>1024||p.resource!==HOST+"/mcp"||p.scope&&p.scope!==SCOPE||!key(p.client_id)||!validRedirect(p.redirect_uri))fail("Invalid authorization request");
 const row=await q(env.DB,"SELECT redirects FROM clients WHERE id=? AND expires>?",p.client_id,now()).first();
 if(!row||!JSON.parse(row.redirects).includes(p.redirect_uri))fail("Unregistered redirect");return p;
}
function consentPage(p){
 const fields=["response_type","client_id","redirect_uri","code_challenge","code_challenge_method","state","resource","scope"].map(k=>'<input type="hidden" name="'+k+'" value="'+escape(p[k]||"")+'">').join("");
 return new Response('<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connect ur.coachguy</title><style>body{background:#e7eaec;color:#2b3036;font:16px system-ui;padding:24px}main{max-width:480px;margin:30px auto;background:#fff;border-radius:16px;padding:24px}input[type=password]{width:100%;box-sizing:border-box;padding:12px;margin:12px 0}button{background:#ffc81e;padding:12px;border:0;border-radius:8px;font-weight:bold}</style><main><h1>Connect ur.coachguy</h1><p>Client: '+escape(new URL(p.redirect_uri).hostname)+'</p><p>AI membaca snapshot pilihanmu, dan hanya dapat mengusulkan pengurangan latihan. Akses berakhir maksimal 24 jam.</p><p>Gunakan owner pairing key dari dashboard, bukan Garmin key atau password AI.</p><form method="post" action="/authorize">'+fields+'<label>Owner pairing key<input name="owner_key" type="password" autocomplete="off" minlength="64" maxlength="64" required></label><label><input type="checkbox" name="consent" value="yes" required> Saya mengizinkan akses ini.</label><p><button>Connect</button></p></form></main></html>',{headers:{...headers,"content-type":"text/html; charset=utf-8","content-security-policy":"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"}});
}
export async function routeMcp(req,env){
 const u=new URL(req.url),p=u.pathname,origin=req.headers.get("origin");
 const routes=["/mcp","/mcp-demo","/pair/publish","/pair/status","/pair/revoke","/register","/authorize","/token","/.well-known/oauth-authorization-server","/.well-known/oauth-protected-resource","/.well-known/oauth-protected-resource/mcp"];
 if(!routes.includes(p))return null;
 try{
 if(p.startsWith("/.well-known/")&&req.method==="GET")return json(p.includes("authorization-server")?authMeta():resourceMeta());
 if(origin&&![WEB,HOST,"https://chatgpt.com","https://claude.ai"].includes(origin))return json({error:"Origin denied"},403);
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(!env.DB||!env.RATE)fail("Service unavailable",503);
 const rate=await env.RATE.limit({key:req.headers.get("CF-Connecting-IP")||"unknown"});if(!rate.success)fail("Rate limit",429);
 if(p==="/mcp-demo")return await mcp(req,env,null,true);
 if(p==="/mcp"){const row=await tokenRow(env.DB,bearer(req));if(!row)return deny();return await mcp(req,env,row,false)}
 if(p.startsWith("/pair/")){
  if(origin!==WEB||req.method!=="POST")fail("Origin or method denied",403);
  const k=bearer(req);if(!key(k))fail("Invalid owner key",401);const owner=await hash(k);
  if(p==="/pair/publish"){
   const b=await read(req);if(b.consent!==true)fail("Consent required");
   const snap=sanitize(b.snapshot),expires=now()+TTL,readKey=random();
   await clean(env.DB);
   await env.DB.batch([q(env.DB,"INSERT INTO snapshots(owner,payload,expires,proposal) VALUES(?,?,?,NULL) ON CONFLICT(owner) DO UPDATE SET payload=excluded.payload,expires=excluded.expires,proposal=NULL",owner,JSON.stringify(snap),expires),q(env.DB,"DELETE FROM tokens WHERE owner=? AND client='manual'",owner),q(env.DB,"INSERT INTO tokens(hash,owner,client,expires) VALUES(?,?,?,?)",await hash(readKey),owner,"manual",expires)]);
   return json({ok:true,expires,readKey});
  }
  if(p==="/pair/status"){const row=await ownerRow(env.DB,k);if(!row)return json({error:"Snapshot not found or expired"},404);return json({expires:row.expires,snapshot:JSON.parse(row.payload),proposal:row.proposal?JSON.parse(row.proposal):null});}
  await env.DB.batch([q(env.DB,"DELETE FROM snapshots WHERE owner=?",owner),q(env.DB,"DELETE FROM tokens WHERE owner=?",owner),q(env.DB,"DELETE FROM auth_codes WHERE owner=?",owner)]);return json({ok:true});
 }
 if(p==="/register"&&req.method==="POST"){
  const b=await read(req);if(!Array.isArray(b.redirect_uris)||!b.redirect_uris.length||b.redirect_uris.length>5||!b.redirect_uris.every(validRedirect)||b.token_endpoint_auth_method&&b.token_endpoint_auth_method!=="none")fail("Unsupported client registration");
  const id=random();await clean(env.DB);await q(env.DB,"INSERT INTO clients(id,redirects,expires) VALUES(?,?,?)",id,JSON.stringify(b.redirect_uris),now()+180*TTL).run();
  return json({client_id:id,client_id_issued_at:now(),redirect_uris:b.redirect_uris,token_endpoint_auth_method:"none",grant_types:["authorization_code"],response_types:["code"],scope:SCOPE},201);
 }
 if(p==="/authorize"&&req.method==="GET")return consentPage(await verifyAuth(env,Object.fromEntries(u.searchParams)));
 if(p==="/authorize"&&req.method==="POST"){
  if(origin!==HOST)fail("Origin denied",403);const b=await verifyAuth(env,await read(req,true));if(b.consent!=="yes")fail("Consent required");
  const row=await ownerRow(env.DB,b.owner_key);if(!row)fail("Pairing key invalid or expired",401);
  const code=random();await q(env.DB,"INSERT INTO auth_codes(hash,owner,client,redirect,challenge,expires) VALUES(?,?,?,?,?,?)",await hash(code),row.owner,b.client_id,b.redirect_uri,b.code_challenge,now()+120).run();
  const url=new URL(b.redirect_uri);url.searchParams.set("code",code);url.searchParams.set("state",b.state);return new Response(null,{status:303,headers:{...headers,location:url.href}});
 }
 if(p==="/token"&&req.method==="POST"){
  const b=await read(req,true);
  if(b.grant_type!=="authorization_code"||!key(b.code)||!key(b.client_id)||!validRedirect(b.redirect_uri)||!/^[A-Za-z0-9._~-]{43,128}$/.test(b.code_verifier||"")||b.resource!==HOST+"/mcp")return json({error:"invalid_grant"},400);
  const h=await hash(b.code),row=await q(env.DB,"SELECT a.owner,a.challenge,s.expires FROM auth_codes a JOIN snapshots s ON a.owner=s.owner WHERE a.hash=? AND a.client=? AND a.redirect=? AND a.expires>? AND s.expires>?",h,b.client_id,b.redirect_uri,now(),now()).first();
  if(!row||row.challenge!==await challenge(b.code_verifier))return json({error:"invalid_grant"},400);
  const consumed=await q(env.DB,"DELETE FROM auth_codes WHERE hash=?",h).run();if(consumed.meta.changes!==1)return json({error:"invalid_grant"},400);
  const token=random(),expires=Math.min(row.expires,now()+TTL);await q(env.DB,"INSERT INTO tokens(hash,owner,client,expires) VALUES(?,?,?,?)",await hash(token),row.owner,b.client_id,expires).run();
  return json({access_token:token,token_type:"Bearer",expires_in:expires-now(),scope:SCOPE});
 }
 return json({error:"Not found"},404);
 }catch(e){return json({error:e.status?e.message:"Request failed"},e.status||500)}
}
