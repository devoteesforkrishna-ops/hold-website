import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import { activeAnswers,answerError,maxPhotoBytes,submissionSchema,type Question,type Department } from '../_shared/model.ts'

const baseMaxBytes=192*1024
const maxBytes=baseMaxBytes+Math.ceil(maxPhotoBytes/3)*4
const env=(name:string)=>Deno.env.get(name)??''
const messages:Record<string,string>={
 closed:'Registration is currently closed.',
 changed:'The application questions or privacy notice changed. Reload the form and review the latest version.',
 duplicate:'An application already exists for this email. Contact HOLD Foundation if you need to update it.',
}
async function readBody(request:Request){
 const reader=request.body?.getReader()
 if(!reader)throw new Error('Empty request')
 const decoder=new TextDecoder('utf-8',{fatal:true})
 let bytes=0,body=''
 while(true){
  const {done,value}=await reader.read()
  if(done)return {payload:JSON.parse(body+decoder.decode()) as unknown,bytes}
  bytes+=value.byteLength
  if(bytes>maxBytes){void reader.cancel().catch(()=>{});throw new RangeError('Payload too large')}
  body+=decoder.decode(value,{stream:true})
 }
}
async function bucket(ip:string,secret:string){
 const encoder=new TextEncoder()
 const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign'])
 return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode(ip))),n=>n.toString(16).padStart(2,'0')).join('')
}
Deno.serve(async request=>{
 const allowed=env('APP_ORIGIN'),origin=request.headers.get('origin')
 const headers={'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':allowed,'Access-Control-Allow-Headers':'content-type, apikey, authorization, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS',Vary:'Origin'}
 const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers})
 if(!allowed || origin!==allowed)return reply(403,{message:'This origin is not allowed.'})
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers})
 if(request.method!=='POST')return reply(405,{message:'Use POST.'})
 if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))return reply(415,{message:'Send JSON.'})
 if(Number(request.headers.get('content-length'))>maxBytes)return reply(413,{message:'The application is too large.'})
 try{
  const secret=env('TURNSTILE_SECRET_KEY'),hostname=env('TURNSTILE_HOSTNAME'),rateSecret=env('RATE_LIMIT_SECRET')
  if(!secret||!hostname||rateSecret.length<32)return reply(503,{message:'Registration is temporarily unavailable.'})
  const client=createClient(env('SUPABASE_URL'),env('SUPABASE_SERVICE_ROLE_KEY'),{auth:{persistSession:false}})
  // Use the gateway-provided Cloudflare client address. Unknown clients share a bucket.
  const ip=request.headers.get('cf-connecting-ip')??'unknown'
  const {data:limit,error:limitError}=await client.rpc('submission_rate',{bucket_key:await bucket(ip,rateSecret)})
  if(limitError)throw limitError
  if(!limit)return reply(429,{message:'Too many attempts. Please try again in 15 minutes.'})
  let body:Awaited<ReturnType<typeof readBody>>
  try{body=await readBody(request)}catch(error){return reply(error instanceof RangeError?413:400,{message:'The application is too large or malformed.'})}
  const parsed=submissionSchema.safeParse(body.payload)
  if(!parsed.success)return reply(422,{message:'Check the application fields and try again.'})
  const {application,request_id,token}=parsed.data
  if(application.photo){
   try{
    const jpeg=atob(application.photo)
    if(jpeg.length<10||jpeg.length>maxPhotoBytes||!jpeg.endsWith('\xff\xd9'))throw new Error()
   }catch{return reply(422,{message:'Choose a valid photo or remove it and try again.'})}
  }else if(body.bytes>baseMaxBytes){
   return reply(413,{message:'The application is too large.'})
  }
  const response=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body:new URLSearchParams({secret,response:token}),signal:AbortSignal.timeout(5000)})
  if(!response.ok)throw new Error('Verification service unavailable')
  const verification=await response.json()
  const localTest = secret==='1x0000000000000000000000000000000AA' && hostname==='localhost' && new URL(allowed).hostname==='localhost' && verification.hostname==='example.com' && token==='XXXX.DUMMY.TOKEN.XXXX'
  if(!verification.success||(!localTest&&(verification.hostname!==hostname||verification.action!=='volunteer_apply')))return reply(422,{message:'Verification expired or failed. Please try again.'})
  const {data:catalog,error:catalogError}=await client.rpc('public_catalog')
  if(catalogError)throw catalogError
  if(!catalog.settings?.privacy_approved||!catalog.settings?.contact_email)return reply(503,{message:messages.closed})
  const selected=application.selection.departments
  if(selected.some(id=>!catalog.departments.some((d:Department)=>d.id===id)))return reply(409,{message:messages.changed})
  const questions=(catalog.questions as Question[]).filter(q=>selected.includes(q.department_id))
  const answers=activeAnswers(application.answers,questions,selected)
  if(questions.some(q=>answerError(q,answers[q.id])))return reply(422,{message:'Review the answers for your selected departments and try again.'})
  const {data,error}=await client.rpc('create_registration',{a:{...application,answers},request_key:request_id})
  if(error)throw error
  if(data.code)return reply(data.code==='closed'?503:409,{message:messages[data.code]??'Please try again.'})
  if(typeof data.reference!=='string')throw new Error('Missing reference')
  return reply(200,{reference:data.reference})
 }catch{return reply(503,{message:'We could not confirm your application. Please try again.'})}
})
