/** Cloudflare Pages Function. Configure GAS_WEB_APP_URL as server-side binding.
 * Same-origin proxy avoids Apps Script redirect/CORS uncertainty. Never logs tokens.
 */
export async function onRequest(context) {
  const {request,env}=context;
  const headers={'Content-Type':'application/json; charset=UTF-8','Cache-Control':'no-store, private','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
  const reply=(error,message,status=400)=>new Response(JSON.stringify({ok:false,error,message}),{status,headers});
  if(!['GET','POST'].includes(request.method))return reply('METHOD','Method not allowed.',405);
  const target=env.GAS_WEB_APP_URL;
  if(typeof target!=='string'||!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(target))return reply('CONFIG','API proxy is not configured.',503);
  const url=new URL(target);const opts={method:request.method,redirect:'follow',headers:{Accept:'application/json'}};
  if(request.method==='GET'){
    const d=new URL(request.url).searchParams.get('d');
    if(!d||!/^[A-Za-z0-9_-]{1,24}\.[a-f0-9]{64}$/.test(d))return reply('INVALID_DEVICE','Use your assigned private device link.');
    url.searchParams.set('d',d);
  }else{
    const raw=await request.text();if(raw.length>16000)return reply('INVALID_PAYLOAD','Request too large.',413);
    let body;try{body=JSON.parse(raw)}catch{return reply('INVALID_PAYLOAD','Expected JSON.')}
    if(!body||!['register_device','ack_receipt','subscribe_push','unsubscribe_push','request_views','admin_receipts','start_operator_session','operator_dashboard'].includes(body.event))return reply('INVALID_EVENT','Unsupported public event.');
    if(body.event==='register_device'){
      if(typeof body.user_name!=='string'||body.user_name.trim().length<1||body.user_name.length>80||typeof body.browser_key!=='string'||!/^[a-f0-9]{64}$/.test(body.browser_key))return reply('INVALID_REGISTRATION','Enter a valid name.');
      // No other fields are forwarded for public enrollment.
      body={event:'register_device',user_name:body.user_name,browser_key:body.browser_key};
    }else if(typeof body.device_id!=='string'||!/^[A-Za-z0-9_-]{1,24}\.[a-f0-9]{64}$/.test(body.device_id))return reply('INVALID_DEVICE','Invalid device.');
    opts.headers['Content-Type']='text/plain;charset=UTF-8';opts.body=JSON.stringify(body);
  }
  try{
    const res=await fetch(url,opts);const raw=await res.text();
    if(!res.ok)return reply('UPSTREAM','Apps Script could not be reached.',502);
    let parsed;try{parsed=JSON.parse(raw);}catch{return reply('UPSTREAM','Apps Script returned HTML or an invalid response. Check anonymous deployment.',502);}
    return new Response(JSON.stringify(parsed),{status:200,headers});
  }catch{return reply('UPSTREAM','Apps Script connection failed.',502)}
}
