import radar from './dist/server/index.js';

const missingAccess = () => new Response('Finance Radar ist privat. Melde dich über Cloudflare Access an.', {
  status:403,headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store'}
});

export default {
  async scheduled(event,env){await radar.scheduled(event,env);},
  async fetch(request,env,ctx) {
    let email;
    try { email=(await ctx.access?.getIdentity())?.email?.trim().toLowerCase(); }
    catch { return missingAccess(); }
    if(!email||email.length>254||!/^[^\s@]+@[^\s@]+$/.test(email))return missingAccess();
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(email));
    const accountId='cloudflare-'+Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
    const requestHeaders=new Headers(request.headers);
    requestHeaders.set('oai-authenticated-user-id',accountId);
    requestHeaders.set('oai-authenticated-user-email',email);
    return radar.fetch(new Request(request,{headers:requestHeaders}),env);
  }
};
