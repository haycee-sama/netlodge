/**
 * Restricted Root Governance API and route-access regression tests.
 * The fixture root role is assigned by the TEST service client only; it has no
 * verified MFA factor, so mutation endpoints must reject it.
 */
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
const URL=process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const SERVICE=process.env.SUPABASE_SECRET_KEY!;
if(!URL||!ANON||!SERVICE) throw new Error("TEST Supabase credentials are required");
if(!URL.includes("mmepornkpjfuvsmbzrlg") && !(URL.includes("127.0.0.1")&&process.env.NETLODGE_ALLOW_LOCAL_TEST_DB==="true")) throw new Error("Refusing to run outside TEST or explicitly opted-in disposable local DB");
const admin=createClient(URL,SERVICE,{auth:{persistSession:false}});
let passed=0,failed=0;
function check(label:string,ok:boolean,detail=""){if(ok){passed++;console.log(" PASS "+label);}else{failed++;console.error(" FAIL "+label+" "+detail);}}
async function signIn(email:string){const jar=new Map<string,string>();const client=createServerClient(URL,ANON,{cookies:{getAll:()=>Array.from(jar.entries()).map(([name,value])=>({name,value})),setAll:(items)=>items.forEach(({name,value})=>jar.set(name,value))}});const {error}=await client.auth.signInWithPassword({email,password:"Test1234!"});if(error)throw error;return Array.from(jar.entries()).map(([k,v])=>k+"="+v).join("; ");}
async function request(method:string,path:string,cookie:string|null,body?:unknown){const response=await fetch("http://localhost:3001"+path,{method,headers:{...(cookie?{cookie}:{}),...(body===undefined?{}:{"content-type":"application/json"})},body:body===undefined?undefined:JSON.stringify(body),redirect:"manual"});return {status:response.status,text:await response.text()};}
async function provision(role:string,prefix:string){const email=prefix+"_"+Date.now()+"@test.netlodge";const {data,error}=await admin.auth.admin.createUser({email,password:"Test1234!",email_confirm:true});if(error||!data.user)throw error??new Error("No test user");const {data:profile,error:pe}=await admin.from("profiles").select("id").eq("auth_user_id",data.user.id).single();if(pe||!profile)throw pe??new Error("Profile missing");await admin.from("profiles").update({account_status:"active"}).eq("id",profile.id);const {data:r,error:re}=await admin.from("roles").select("id").eq("name",role).single();if(re||!r)throw re??new Error("Role missing");const {error:ue}=await admin.from("user_roles").insert({user_id:profile.id,role_id:r.id,status:"active"});if(ue)throw ue;return {id:data.user.id,profileId:profile.id,email};}
async function main(){const created:string[]=[];try{const root=await provision("root_admin","rootgov");created.push(root.id);const superAdmin=await provision("super_admin","rootgovsuper");created.push(superAdmin.id);const rootCookie=await signIn(root.email),superCookie=await signIn(superAdmin.email);
const read=await request("GET","/api/v1/admin/root-governance",rootCookie);check("root_admin can read restricted root assignments",read.status===200,read.text.slice(0,180));check("root governance response includes only own active root holder",read.status===200&&read.text.includes(root.email));
check("super_admin cannot read root governance", (await request("GET","/api/v1/admin/root-governance",superCookie)).status===403);
check("root_admin cannot read general role catalogue",(await request("GET","/api/v1/admin/roles",rootCookie)).status===403);
check("root_admin cannot browse general user directory",(await request("GET","/api/v1/admin/users",rootCookie)).status===403);
check("root assignment without verified MFA is denied",(await request("POST","/api/v1/admin/root-governance",rootCookie,{email:superAdmin.email,reason:"TEST MFA boundary"})).status===403);
check("root revocation without verified MFA is denied",(await request("DELETE","/api/v1/admin/root-governance",rootCookie,{user_id:superAdmin.profileId,reason:"TEST MFA boundary"})).status===403);

// The authenticated RPC grants are intentionally present so the API route can
// invoke them, but a caller must not bypass requireMfa() by invoking PostgREST
// directly with an AAL1 session.
const directRootClient=createClient(URL,ANON,{auth:{persistSession:false}});
const {error:directSignInError}=await directRootClient.auth.signInWithPassword({email:root.email,password:"Test1234!"});
if(directSignInError) throw directSignInError;
const directAssign=await directRootClient.rpc("assign_role",{
  p_target_user:superAdmin.profileId,
  p_role_name:"root_admin",
  p_reason:"TEST direct RPC AAL1 boundary",
  p_user_agent:null,
  p_correlation_id:null,
});
check("direct authenticated assign_role RPC rejects AAL1 session",!!directAssign.error&&/AAL2|MFA/i.test(directAssign.error.message),directAssign.error?.message??"unexpected success");
const directRevoke=await directRootClient.rpc("revoke_role",{
  p_target_user:superAdmin.profileId,
  p_role_name:"root_admin",
  p_reason:"TEST direct RPC AAL1 boundary",
});
check("direct authenticated revoke_role RPC rejects AAL1 session",!!directRevoke.error&&/AAL2|MFA/i.test(directRevoke.error.message),directRevoke.error?.message??"unexpected success");
await directRootClient.auth.signOut();
check("root governance page is available to authenticated root_admin",(await request("GET","/admin/root-governance",rootCookie)).status===200);

}finally{for(const id of created){await admin.auth.admin.deleteUser(id).catch(()=>undefined);}}console.log(` ROOT GOVERNANCE RESULT: ${passed} passed, ${failed} failed`);return failed===0;}
main().then(ok=>process.exit(ok?0:1)).catch(error=>{console.error(error);process.exit(1);});
