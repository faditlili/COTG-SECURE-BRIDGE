const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"GET, POST, OPTIONS","Access-Control-Allow-Headers":"Authorization, Content-Type, X-Device-Id","Cache-Control":"no-store"};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,"Content-Type":"application/json; charset=utf-8"}});
async function digest(value){const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));return [...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,"0")).join("");}
function randomHex(bytes=32){const data=new Uint8Array(bytes);crypto.getRandomValues(data);return [...data].map(b=>b.toString(16).padStart(2,"0")).join("");}
function safeRelativePath(value){if(typeof value!=="string"||value.length<1||value.length>512||value.startsWith("/")||value.includes("\\\\")||value.includes("\\0"))return false;const parts=value.split("/");return parts.every(p=>p&&p!=="."&&p!==".."&&!p.startsWith(".")&&!/^(build|secrets?)$/i.test(p));}
const allowedDeviceCommands=new Set(["list_dir","read_file"]);
const mcpTools=[
{name:"bridge_list_devices",description:"List active paired CodeOnTheGo devices (metadata only).",inputSchema:{type:"object",properties:{},additionalProperties:false}},
{name:"bridge_queue_list_dir",description:"Queue a read-only directory listing on the paired device. Returns command_id; poll bridge_get_command_result.",inputSchema:{type:"object",properties:{path:{type:"string",description:"Relative path under selected project root."}},required:["path"],additionalProperties:false}},
{name:"bridge_queue_read_file",description:"Queue a bounded UTF-8 read under the selected project root. Hidden and internal paths are blocked.",inputSchema:{type:"object",properties:{path:{type:"string"},max_bytes:{type:"integer",minimum:1,maximum:65536,default:16384}},required:["path"],additionalProperties:false}},
{name:"bridge_get_command_result",description:"Get status/result for a queued bridge command.",inputSchema:{type:"object",properties:{command_id:{type:"integer",minimum:1}},required:["command_id"],additionalProperties:false}}
];
function mcpResult(id,result){return json({jsonrpc:"2.0",id,result});}
function mcpError(id,code,message){return json({jsonrpc:"2.0",id,error:{code,message}});}
async function handleMcp(request,env){
if(request.method!=="POST")return json({error:"method_not_allowed"},405);
if(!env.MCP_ACCESS_TOKEN)return json({error:"mcp_not_configured"},503);
if((request.headers.get("Authorization")||"")!=="Bearer "+env.MCP_ACCESS_TOKEN)return json({error:"unauthorized"},401);
const body=await request.json().catch(()=>null);
if(!body||body.jsonrpc!=="2.0"||typeof body.method!=="string")return mcpError(body?.id??null,-32600,"Invalid Request");
const id=body.id??null;
if(body.method==="initialize")return mcpResult(id,{protocolVersion:"2025-03-26",capabilities:{tools:{}},serverInfo:{name:"cotg-secure-bridge",version:"1.0.0"}});
if(body.method==="notifications/initialized")return new Response(null,{status:202,headers:cors});
if(body.method==="ping")return mcpResult(id,{});
if(body.method==="tools/list")return mcpResult(id,{tools:mcpTools});
if(body.method!=="tools/call")return mcpError(id,-32601,"Method not found");
const name=body.params?.name,args=body.params?.arguments||{};
if(!mcpTools.some(t=>t.name===name))return mcpError(id,-32602,"Unknown tool");
try{
if(name==="bridge_list_devices"){
const rows=await env.DB.prepare("SELECT id,name,created_at,last_seen FROM devices WHERE active=1 ORDER BY last_seen DESC LIMIT 20").all();
return mcpResult(id,{content:[{type:"text",text:JSON.stringify(rows.results||[])}]});
}
if(name==="bridge_queue_list_dir"||name==="bridge_queue_read_file"){
const path=args.path;
if(typeof path!=="string"||path.length>512||path.startsWith("/")||path.includes("\\\\")||path.split("/").some(p=>p===".."||p.startsWith("."))||(name==="bridge_queue_read_file"&&path.length===0))return mcpError(id,-32602,"Unsafe relative path");
const device=await env.DB.prepare("SELECT id FROM devices WHERE active=1 ORDER BY last_seen DESC LIMIT 1").first();
if(!device)return mcpError(id,-32001,"No paired active device");
const kind=name==="bridge_queue_list_dir"?"list_dir":"read_file";
const payload=kind==="list_dir"?{path}:{path,max_bytes:Math.min(65536,Math.max(1,Number.isInteger(args.max_bytes)?args.max_bytes:16384))};
const now=new Date(),expires=new Date(now.getTime()+5*60*1000).toISOString();
const inserted=await env.DB.prepare("INSERT INTO commands (device_id,kind,payload_json,status,created_at,expires_at) VALUES (?,?,?,'queued',?,?) RETURNING id").bind(device.id,kind,JSON.stringify(payload),now.toISOString(),expires).first();
return mcpResult(id,{content:[{type:"text",text:JSON.stringify({command_id:inserted.id,status:"queued",expires_at:expires})}]});
}
if(name==="bridge_get_command_result"){
if(!Number.isSafeInteger(args.command_id)||args.command_id<1)return mcpError(id,-32602,"Invalid command_id");
const row=await env.DB.prepare("SELECT id,status,result_json,error_text,created_at,completed_at FROM commands WHERE id=?").bind(args.command_id).first();
if(!row)return mcpError(id,-32004,"Command not found");
return mcpResult(id,{content:[{type:"text",text:JSON.stringify({id:row.id,status:row.status,result:row.result_json?JSON.parse(row.result_json):null,error:row.error_text,created_at:row.created_at,completed_at:row.completed_at})}]});
}
}catch(_){return mcpError(id,-32603,"Bridge internal error");}
return mcpError(id,-32602,"Invalid tool arguments");
}
export default {async fetch(request,env){
if(request.method==="OPTIONS")return new Response(null,{headers:cors});
const url=new URL(request.url);
if(url.pathname==="/health"&&request.method==="GET")return json({ok:true,service:"cotg-secure-bridge",protocol:1,mcp:!!env.MCP_ACCESS_TOKEN});
if(url.pathname==="/mcp")return handleMcp(request,env);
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
if(!allowedDeviceCommands.has(row.kind)){await env.DB.prepare("UPDATE commands SET status='failed',error_text=? WHERE id=?").bind("unsupported command kind",row.id).run();return json({error:"unsupported_command"},400);}
if(typeof payload.path!=="string"||payload.path.length>512||payload.path.startsWith("/")||payload.path.split("/").some(p=>p===".."||p.startsWith(".")))return json({error:"unsafe_path"},400);
if(row.kind==="read_file"&&(!Number.isInteger(payload.max_bytes)||payload.max_bytes<1||payload.max_bytes>65536))return json({error:"invalid_read_limit"},400);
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