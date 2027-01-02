import { test, expect } from "@playwright/test";
import { Chess } from "chess.js";
import type { Room } from "../src/online/protocol";

// Frontend-only contract test using a shared mocked API. Actual transaction/clock/Elo
// validation belongs to supabase/tests/v5_online_smoke.sql + two real verified accounts.
test("guest sees online entry and must sign in", async ({page}) => {
  await page.goto("/#/");
  await page.getByRole("link",{name:"Online Play",exact:true}).first().click();
  await expect(page.getByRole("heading",{name:"Play online",exact:true})).toBeVisible();
  await expect(page.getByRole("link",{name:"Sign in or create account"})).toBeVisible();
});
test("two browsers join one room, move, reload, resign (mock API)",async({browser,baseURL})=>{
  const code="0123456789abcdef", game=new Chess();
  const state:Room={code,control:"blitz-5",kind:"private",status:"waiting",whiteName:"Alice",blackName:null,yourColor:"w",fen:game.fen(),moves:[],turn:"w",revision:0,whiteMs:300000,blackMs:300000,result:null,reason:null,drawOffer:null,rematchOffer:null,rematchCode:null};
  const a=await browser.newContext({baseURL}), b=await browser.newContext({baseURL,viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  try {
    for(const [ctx,name,side] of [[a,"Alice","w"],[b,"Bob","b"]] as const){
      await ctx.addInitScript(({name})=>localStorage.setItem("vocal-chess.v3.session",JSON.stringify({mode:"supabase",accessToken:"mock-"+name,expiresAt:Date.now()+3600000,user:{id:name,email:name+"@test.invalid",displayName:name,role:"user",provider:"supabase",emailVerified:true,createdAt:new Date().toISOString()}})),{name});
      await ctx.route("**/api/online",async route=>{
        const p=route.request().postDataJSON();
        if(p.action==="history") return route.fulfill({json:{rooms:[],rating:1200}});
        if(p.action==="join"){state.status="active";state.blackName="Bob";state.revision++;}
        if(p.action==="move"&&state.turn===side){const m=game.move({from:p.from,to:p.to,promotion:p.promotion});state.moves.push({from:m.from,to:m.to,san:m.san});state.fen=game.fen();state.turn=game.turn();state.revision++;}
        if(p.action==="resign"){state.status="finished";state.result=side==="w"?"0-1":"1-0";state.reason="resignation";state.revision++;}
        return route.fulfill({json:{room:{...state,yourColor:side==="b"&&!state.blackName?null:side}}});
      });
    }
    const pa=await a.newPage(), pb=await b.newPage();
    await pa.goto("/#/online");
    await expect(pa.getByRole("button",{name:"Find opponent"})).toBeEnabled();
    await pa.getByRole("button",{name:"Create private room"}).click();
    await expect(pa.getByRole("status").filter({hasText:/^Waiting for opponent$/})).toBeVisible();
    await pb.goto("/#/online/"+code);
    await pb.getByRole("button",{name:"Join as Black"}).click();
    await expect(pa.getByRole("status").filter({hasText:/^Your turn$/})).toBeVisible({timeout:12000});
    await pa.getByRole("button",{name:/^e 2, White pawn/}).click();
    await pa.getByRole("button",{name:/^e 4, empty/}).click();
    await expect(pb.getByRole("status").filter({hasText:/^Your turn$/})).toBeVisible({timeout:12000});
    await pb.reload();
    await expect(pb.getByRole("button",{name:/^e 4, White pawn/})).toBeVisible();
    pb.on("dialog",dialog=>dialog.accept());
    await pb.getByRole("button",{name:"Resign",exact:true}).click();
    await expect(pa.getByRole("status").filter({hasText:/^1-0 · resignation$/})).toBeVisible({timeout:12000});
  }finally{await a.close();await b.close();}
});
