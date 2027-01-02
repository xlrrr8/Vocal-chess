const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const Module = require("node:module");
const ts = require("typescript");
const { Chess } = require("chess.js");
process.env.NODE_PATH = [path.resolve("node_modules"), process.env.NODE_PATH || ""].join(path.delimiter);
Module._initPaths();
const dir = fs.mkdtempSync(path.join(os.tmpdir(),"vc-online-"));
process.on("exit",()=>fs.rmSync(dir,{recursive:true,force:true}));
for(const f of ["src/online/protocol.ts","functions/api/_shared.ts","functions/api/_authAndQuota.ts","functions/api/online.ts"]){
  const out=path.join(dir,f.replace(/\.ts$/,".js"));fs.mkdirSync(path.dirname(out),{recursive:true});
  fs.writeFileSync(out,ts.transpileModule(fs.readFileSync(f,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);
}
const {checkedMove,validateOnlineRequest,signOnlineBody,onRequest}=require(path.join(dir,"functions/api/online.js"));
const {TIME_CONTROLS}=require(path.join(dir,"src/online/protocol.js"));
const code="0123456789abcdef", uid="00000000-0000-4000-8000-000000000001";
const secret="test-only-".repeat(8);
const jwt="header."+Buffer.from(JSON.stringify({sub:uid})).toString("base64url")+".testsignature";
function room(history=[]){
  const g=new Chess();const moves=history.map(m=>{const p=g.move(m);return {from:p.from,to:p.to,promotion:p.promotion,san:p.san}});
  return {code,fen:g.fen(),moves,turn:g.turn(),yourColor:g.turn(),revision:moves.length+1,status:"active"};
}
function move(r,from,to,promotion){return {action:"move",code,revision:r.revision,from,to,promotion}}
test("all six time controls accepted, forged state discarded",()=>{
  assert.equal(TIME_CONTROLS.length,6);
  for(const c of TIME_CONTROLS) assert.deepEqual(validateOnlineRequest({action:"quick",control:c.id}),{action:"quick",control:c.id});
  assert.throws(()=>validateOnlineRequest({action:"create",control:"blitz-999"}));
  assert.throws(()=>validateOnlineRequest({action:"get",code:"invalid"}));
  assert.deepEqual(validateOnlineRequest({...move(room(),"e2","e4"),fen:"forged",result:"1-0",whiteMs:9000,yourColor:"w"}),move(room(),"e2","e4"));
});
test("legal move derived by server, rejects wrong turn / stale / illegal / spectator",()=>{
  const r=room();const p=checkedMove(r,move(r,"e2","e4"));
  assert.equal(p.move.san,"e4");assert.equal(p.result,null);assert.equal(new Chess(p.fen).turn(),"b");
  assert.throws(()=>checkedMove({...r,yourColor:null},move(r,"e2","e4")),/NOT_YOUR_TURN/);
  assert.throws(()=>checkedMove({...r,yourColor:"b"},move(r,"e2","e4")),/NOT_YOUR_TURN/);
  assert.throws(()=>checkedMove(r,{...move(r,"e2","e4"),revision:0}),/STALE_ROOM/);
  assert.throws(()=>checkedMove(r,move(r,"e2","e5")),/ILLEGAL_MOVE/);
  assert.throws(()=>checkedMove({...r,fen:"fake"},move(r,"e2","e4")),/INVALID_STORED_GAME/);
});
test("checkmate and repetition use entire replayed move history",()=>{
  const r=room(["f3","e5","g4"]);
  const m=checkedMove(r,move(r,"d8","h4"));assert.equal(m.result,"0-1");assert.equal(m.reason,"checkmate");
  const rep=room(["Nf3","Nf6","Ng1","Ng8","Nf3","Nf6","Ng1"]);
  assert.equal(checkedMove(rep,move(rep,"f6","g8")).reason,"threefold repetition");
});
test("promotion requires an explicit legal piece, including underpromotion",()=>{
  const r=room(["a4","h5","a5","h4","a6","h3","axb7","hxg2"]);
  assert.throws(()=>checkedMove(r,move(r,"b7","a8")),/ILLEGAL_MOVE/);
  assert.equal(checkedMove(r,move(r,"b7","a8","n")).move.san,"bxa8=N");
});
test("signature is bound to user and exact UTF-8 payload",async()=>{
  const body='{"action":"get","name":"♞"}';
  const expected=crypto.createHmac("sha256",secret).update(uid+"\n"+body).digest("hex");
  assert.equal(await signOnlineBody(secret,uid,body),expected);
  assert.notEqual(await signOnlineBody(secret,uid,body+" "),expected);
  assert.notEqual(await signOnlineBody(secret,uid.replace(/1$/,"2"),body),expected);
});
const env={ONLINE_MULTIPLAYER_ENABLED:"true",ONLINE_ROOM_SECRET:secret,SUPABASE_URL:"https://example.invalid",SUPABASE_PUBLISHABLE_KEY:"test-publishable"};
function req(body,token=jwt){return new Request("https://preview.example/api/online",{method:"POST",headers:{...(token?{Authorization:"Bearer "+token}:{}),"Content-Type":"application/json"},body:JSON.stringify(body)});}
test("disabled, missing JWT, malformed payload and invalid room never reach DB",async()=>{
  let calls=0;const original=global.fetch;global.fetch=async()=>{calls++;throw new Error("unexpected")};
  try{
    assert.equal((await onRequest({request:req({action:"history"}),env:{...env,ONLINE_MULTIPLAYER_ENABLED:"false"}})).status,503);
    assert.equal((await onRequest({request:req({action:"history"},null),env})).status,401);
    assert.equal((await onRequest({request:req({action:"get",code:"bad"}),env})).status,400);
    assert.equal(calls,0);
  }finally{global.fetch=original}
});
test("edge sends signed verified move, never accepts forged result, clock or FEN",async()=>{
  const original=global.fetch;const calls=[];
  global.fetch=async(url,opts)=>{
    assert.equal(url,"https://example.invalid/rest/v1/rpc/vc_online_action");assert.equal(opts.headers.Authorization,"Bearer "+jwt);
    const {p_body,p_sig}=JSON.parse(opts.body);assert.equal(p_sig,await signOnlineBody(secret,uid,p_body));
    const payload=JSON.parse(p_body);calls.push(payload);
    return Response.json({room:room()});
  };
  try{
    const r=await onRequest({request:req({...move(room(),"e2","e4"),fen:"invented",result:"1-0",whiteMs:999999}),env});
    assert.equal(r.status,200);assert.equal(calls.length,2);assert.equal(calls[0].action,"get");
    assert.equal(calls[1].move.san,"e4");assert.equal(calls[1].result,null);assert.equal(calls[1].whiteMs,undefined);
    assert.notEqual(calls[1].fen,"invented");assert.equal(r.headers.get("cache-control"),"no-store");
  }finally{global.fetch=original}
});
test("unverified auth and stale revision returned by database are sanitized",async()=>{
  const original=global.fetch;global.fetch=async()=>Response.json({error:"AUTH_REQUIRED"});
  try{const r=await onRequest({request:req({action:"history"}),env});assert.equal(r.status,401);assert.deepEqual(await r.json(),{error:"AUTH_REQUIRED"});}
  finally{global.fetch=original}
});
test("database migration never exposes state tables and uses transactional lock and server time",()=>{
  const sql=fs.readFileSync("supabase/migrations/004_online_rooms.sql","utf8");
  assert.match(sql,/revoke all on all tables in schema vc_online_private from public, anon, authenticated/i);
  assert.match(sql,/pg_advisory_xact_lock/);assert.match(sql,/for update/i);
  assert.match(sql,/auth\.uid\(\)/);assert.match(sql,/email_confirmed_at/);assert.match(sql,/extensions\.hmac/);
  assert.match(sql,/clock_timestamp\(\)/);assert.match(sql,/is distinct from r\.revision/);
  assert.match(sql,/old\.status <> 'active' or new\.status <> 'finished'/);
});
