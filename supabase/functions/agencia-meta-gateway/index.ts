import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import postgres from "npm:postgres@3.4.4";
const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 1, idle_timeout: 5, max_lifetime: 60, connect_timeout: 10 });
const ACCOUNT="425016453817246", UNIT="indaiatuba", GRAPH="https://graph.facebook.com/v25.0";
const reply=(status:number,data:unknown)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async(req)=>{
 if(req.method!=="POST")return reply(405,{error:"method_not_allowed"});
 const auth=req.headers.get("Authorization")||"";
 if(!/^Bearer [^\s]+$/.test(auth))return reply(401,{error:"unauthenticated"});
 try{
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!key)return reply(503,{error:"configuration"});
 const sb=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:user,error:ue}=await sb.auth.getUser(auth.slice(7));
 if(ue||!user.user)return reply(401,{error:"unauthenticated"});
 // Versão 2 (Fase 2): quem autoriza são as contas compartilhadas (contas.pessoas/acessos):
 // admin de Indaiatuba ou gestão da rede, com a senha própria já criada.
 const [ok]=await sql`select 1 from contas.pessoas pe join contas.acessos a on a.user_id=pe.user_id
   where pe.user_id=${user.user.id} and pe.ativo and not pe.trocar_senha and a.ativo and a.sistema='agencia'
   and ((a.papel='admin' and a.unidade=${UNIT}) or a.papel='rede') limit 1`;
 if(!ok)return reply(403,{error:"forbidden"});
 const {data:c,error:ce}=await sb.from("clinicas").select("locationID,ad_account_ids").eq("shcema",UNIT).single();
 if(ce||!c?.ad_account_ids?.includes(ACCOUNT))return reply(403,{error:"account_not_authorized"});
 const {data:token,error:te}=await sb.schema("dash").rpc("get_meta_token",{p_location:c.locationID});
 if(te||typeof token!=="string"||!token)return reply(503,{error:"credential_unavailable"});
 async function graph(path:string,fields:string){const u=new URL(GRAPH+"/"+path);u.searchParams.set("fields",fields);const r=await fetch(u,{headers:{Authorization:"Bearer "+token},signal:AbortSignal.timeout(10000)});const j=await r.json();if(!r.ok||j.error)throw Error("meta_read_failed");return j;}
 const a=await graph("act_"+ACCOUNT,"id,name,account_status,currency");
 if(a.id!=="act_"+ACCOUNT)return reply(502,{error:"account_mismatch"});
 const permissions=await Promise.allSettled([graph("me/permissions","permission,status")]);
 const p0=permissions[0];
 return reply(200,{unit:UNIT,account:{id:a.id,name:a.name,account_status:a.account_status,currency:a.currency},permissions:p0.status==="fulfilled"?(p0.value.data||[]).filter((x:any)=>x.status==="granted").map((x:any)=>x.permission):null,readOnly:true,publishingEnabled:false});
 }catch{return reply(502,{error:"gateway_read_failed"});}
});