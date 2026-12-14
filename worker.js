const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"GET, POST, OPTIONS","Access-Control-Allow-Headers":"Authorization, Content-Type, X-Device-Id","Cache-Control":"no-store"};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,"Content-Type":"application/json; charset=utf-8"}});
async function digest(value){const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));return [...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,"0")).join("");}
function randomHex(bytes=32){const data=new Uint8Array(bytes);crypto.getRandomValues(data);return [...data].map(b=>b.toString(16).padStart(2,"0")).join("");}
export default {async fetch(request,env){
if(request.method==="OPTIONS")return new Response(null,{headers:cors});
const url=new URL(request.url);
if(url.pathname==="/health"&&request.method==="GET")return json({ok:true,service:"cotg-secure-bridge",protocol:1});
if(url.pathname==="/pair"&&request.method==="POST"){
if(!env.PAIRING_CODE)return json({error:"pairing_not_configured"},503);
const body=await request.json().catch(()=>null);
if(!body||typeof body.pairing_code!=="string"||typeof body.device_name!=="string"||body.device_name.length<1||body.device_name.length>60)return json({error:"invalid_pairing_request"},400);
if(await digest(body.pairing_code)!==await digest(env.PAIRING_CODE))return json({error:"invalid_pairing_code"},401);
const claim=await env.DB.prepare("UPDATE pairing_state SET used=1 WHERE id=1 AND used=0 RETURNING id").first();
if(!claim)return json({error:"pairing_code_already_used"},409);
const deviceId="cotg_"+randomHex(8),token=randomHex(32),now=new Date().toISOString();
await env.DB.prepare("INSERT INTO devices (id,token_hash,name,active,created_at) VALUES (?,?,?,1,?)").bind(deviceId,await digest(token),body.device_name,now).run();
return json({ok:true,device_id:deviceId,device_token:token});
}
if(url.pathname!=="/poll"&&url.pathname!=="/result")return json({error:"not_found"},404);
if(request.method!=="POST")return json({error:"method_not_allowed"},405);
const deviceId=request.headers.get("X-Device-Id")||"",bearer=request.headers.get("Authorization")||"";
if(!/^[a-zA-Z0-9_-]{1,64}$/.test(deviceId)||!bearer.startsWith("Bearer ")||bearer.length<40)return json({error:"unauthorized"},401);
const tokenHash=await digest(bearer.slice(7));
const device=await env.DB.prepare("SELECT id FROM devices WHERE id=? AND token_hash=? AND active=1").bind(deviceId,tokenHash).first();
if(!device)return json({error:"unauthorized"},401);
if(url.pathname==="/poll"){
const now=new Date().toISOString(),stale=new Date(Date.now()-90000).toISOString();
const row=await env.DB.prepare("UPDATE commands SET status='leased',claimed_at=? WHERE id=(SELECT id FROM commands WHERE device_id=? AND expires_at>? AND (status='queued' OR (status='leased' AND claimed_at<?)) ORDER BY id LIMIT 1) AND (status='queued' OR (status='leased' AND claimed_at<?)) RETURNING id,kind,payload_json,expires_at").bind(now,deviceId,now,stale,stale).first();
await env.DB.prepare("UPDATE devices SET last_seen=? WHERE id=?").bind(now,deviceId).run();
if(!row)return json({command:null});
let payload;try{payload=JSON.parse(row.payload_json);}catch{return json({error:"invalid_command_payload"},500);}
if(!new Set(["list_dir","read_file","git_status","gradle_version","gradle_tasks"]).has(row.kind)){await env.DB.prepare("UPDATE commands SET status='failed',error_text=? WHERE id=?").bind("unsupported command kind",row.id).run();return json({error:"unsupported_command"},400);}
return json({command:{id:row.id,kind:row.kind,payload,expires_at:row.expires_at}});
}
const body=await request.json().catch(()=>null);
if(!body||!Number.isSafeInteger(body.command_id)||!["done","failed"].includes(body.status))return json({error:"invalid_result"},400);
const resultText=JSON.stringify(body.result??null),errorText=typeof body.error==="string"?body.error.slice(0,1000):null;
if(resultText.length>16000)return json({error:"result_too_large"},413);
const now=new Date().toISOString();
const update=await env.DB.prepare("UPDATE commands SET status=?,completed_at=?,result_json=?,error_text=? WHERE id=? AND device_id=? AND status='leased'").bind(body.status,now,resultText,errorText,body.command_id,deviceId).run();
if(!update.meta||update.meta.changes!==1)return json({error:"command_not_leased"},409);
await env.DB.prepare("UPDATE devices SET last_seen=? WHERE id=?").bind(now,deviceId).run();
return json({ok:true});
}};