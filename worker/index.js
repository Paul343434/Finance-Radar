const headers = {'cache-control':'no-store','x-content-type-options':'nosniff'};
const json = (data,status=200) => Response.json(data,{status,headers});
const idPattern = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const radarMint = value => typeof value==='string' && (idPattern.test(value)||/^demo-[A-Z]{2,12}$/.test(value));
const themes = ['schwarz','hell','nacht','wald','violett','eigen'];
const authenticated = request => ({
  id:request.headers.get('oai-authenticated-user-id'),
  email:request.headers.get('oai-authenticated-user-email')
});
const sameOriginJson = request => request.headers.get('origin')===new URL(request.url).origin
  && request.headers.get('content-type')?.toLowerCase().startsWith('application/json');
const isAdmin = (identity, env) => Boolean(identity.id&&identity.email&&env.RADAR_ADMIN_EMAIL
  && identity.email.trim().toLowerCase()===env.RADAR_ADMIN_EMAIL.trim().toLowerCase());
async function registrationOpen(db) {
  const setting=await db.prepare("SELECT enabled FROM app_settings WHERE setting_key = 'registration'").first();
  return setting?.enabled!==0;
}

async function admin(request, env) {
  const identity=authenticated(request);
  if(!identity.id||!identity.email)return json({error:'Bitte anmelden.'},401);
  if(!isAdmin(identity,env))return json({error:'Dieses Konto hat keinen Admin-Zugriff.'},403);
  if(!env.DB)return json({error:'Kontospeicher nicht verfügbar.'},503);
  if(request.method==='GET'){
    const [count,open]=await Promise.all([
      env.DB.prepare('SELECT COUNT(*) AS count FROM account_profiles').first(),registrationOpen(env.DB)
    ]);
    return json({profileCount:count.count,registrationOpen:open});
  }
  if(request.method!=='PUT')return json({error:'Methode nicht unterstützt.'},405);
  if(!sameOriginJson(request))return json({error:'Ungültige Anfrage.'},403);
  if(Number(request.headers.get('content-length'))>1024)return json({error:'Anfrage zu groß.'},413);
  let value;
  try { value=await request.json(); } catch { return json({error:'Ungültige Einstellung.'},400); }
  if(typeof value?.registrationOpen!=='boolean')return json({error:'Ungültige Einstellung.'},400);
  await env.DB.prepare("INSERT INTO app_settings (setting_key, enabled) VALUES ('registration', ?) ON CONFLICT(setting_key) DO UPDATE SET enabled = excluded.enabled")
    .bind(Number(value.registrationOpen)).run();
  return json({registrationOpen:value.registrationOpen});
}

function preferences(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const {name,watch,alerts,wallet,theme,accent} = value;
  if (typeof name !== 'string'||name.length>40||typeof wallet!=='string'||(wallet&&!idPattern.test(wallet))
      ||!themes.includes(theme)||typeof accent!=='string'||!/^#[0-9a-f]{6}$/i.test(accent)
      ||!Array.isArray(watch)||watch.length>300||!watch.every(radarMint)||!Array.isArray(alerts)||alerts.length>300) return null;
  if (!alerts.every(a=>a && typeof a.id==='number' && Number.isFinite(a.id) && radarMint(a.mint)
      && (a.direction==='up'||a.direction==='down') && Number.isFinite(a.target) && a.target>0 && typeof a.hit==='boolean')) return null;
  return {name:name.trim(),wallet,theme,accent,watch:[...new Set(watch)],
    alerts:alerts.map(({id,mint,direction,target,hit})=>({id,mint,direction,target,hit}))};
}

async function adminAccounts(request, env, url) {
  const identity=authenticated(request);
  if(!identity.id||!identity.email)return json({error:'Bitte anmelden.'},401);
  if(!isAdmin(identity,env))return json({error:'Dieses Konto hat keinen Admin-Zugriff.'},403);
  if(request.method!=='GET')return json({error:'Methode nicht unterstützt.'},405);
  if(!env.DB)return json({error:'Kontospeicher nicht verfügbar.'},503);
  const page=Number(url.searchParams.get('page')??0);
  if(!Number.isSafeInteger(page)||page<0||page>100000)return json({error:'Ungültige Seite.'},400);
  const limit=50;
  const [accounts,total]=await Promise.all([
    env.DB.prepare("SELECT s.email, s.first_seen, s.last_seen, json_extract(p.preferences, '$.name') AS name FROM account_signins s LEFT JOIN account_profiles p ON p.user_id = s.user_id ORDER BY s.last_seen DESC, s.user_id LIMIT ? OFFSET ?")
      .bind(limit,page*limit).all(),
    env.DB.prepare('SELECT COUNT(*) AS count FROM account_signins').first()
  ]);
  return json({accounts:accounts.results,total:total.count,page,limit});
}

async function account(request, env) {
  const identity=authenticated(request);
  const {id:user,email}=identity;
  if (!user || !email) return json({signedIn:false}, request.method==='GET'?200:401);
  if (!env.DB) return json({error:'Kontospeicher nicht verfügbar.'},503);
  if (request.method==='GET') {
    const row=await env.DB.prepare('SELECT revision, preferences FROM account_profiles WHERE user_id = ?').bind(user).first();
    const now=new Date();
    const cutoff=new Date(now.getTime()-5*60*1000).toISOString();
    await env.DB.prepare('INSERT INTO account_signins (user_id,email,first_seen,last_seen) VALUES (?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET email=excluded.email,last_seen=excluded.last_seen WHERE account_signins.last_seen <= ? OR account_signins.email <> excluded.email')
      .bind(user,email,now.toISOString(),now.toISOString(),cutoff).run();
    return json({signedIn:true,email,revision:row?.revision??0,profile:row?JSON.parse(row.preferences):null,
      admin:isAdmin(identity,env),canRegister:!!row||isAdmin(identity,env)||await registrationOpen(env.DB)});
  }
  if (request.method!=='PUT') return json({error:'Methode nicht unterstützt.'},405);
  if(!sameOriginJson(request))return json({error:'Ungültige Anfrage.'},403);
  const reader=request.body?.getReader();
  if(!reader)return json({error:'Profildaten fehlen.'},400);
  const chunks=[];
  let length=0;
  for(;;){
    const {value,done}=await reader.read();
    if(done)break;
    length+=value.byteLength;
    if(length>100000){await reader.cancel();return json({error:'Profil zu groß.'},413);}
    chunks.push(value);
  }
  const bytes=new Uint8Array(length);
  let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  let body;
  try {body=JSON.parse(new TextDecoder().decode(bytes));}catch{return json({error:'Ungültige Profildaten.'},400);}
  const profile=preferences(body?.profile), rev=body?.revision;
  if(!profile||!Number.isSafeInteger(rev)||rev<0)return json({error:'Ungültige Profildaten.'},400);
  const data=JSON.stringify(profile), now=new Date().toISOString();
  const result=rev===0
    ? await env.DB.prepare("INSERT INTO account_profiles (user_id, revision, preferences, updated_at) SELECT ?,1,?,? WHERE ? = 1 OR COALESCE((SELECT enabled FROM app_settings WHERE setting_key = 'registration'),1) = 1 ON CONFLICT(user_id) DO NOTHING").bind(user,data,now,Number(isAdmin(identity,env))).run()
    : await env.DB.prepare('UPDATE account_profiles SET revision = revision + 1, preferences = ?, updated_at = ? WHERE user_id = ? AND revision = ?').bind(data,now,user,rev).run();
  if(result.meta.changes!==1){
    if(rev===0&&!isAdmin(identity,env)&&!await registrationOpen(env.DB))return json({error:'Neue Konten sind vorübergehend pausiert.'},403);
    return json({error:'Das Profil wurde auf einem anderen Gerät geändert.'},409);
  }
  return json({revision:rev+1});
}

let stockCache;
let stockRequest;
async function stockDirectory() {
  if (stockCache && Date.now()<stockCache.expires) return stockCache.rows;
  if (stockRequest) return stockRequest;
  stockRequest=(async()=>{
    const sources=['nasdaqlisted','otherlisted'];
    const lists=await Promise.all(sources.map(async file=>{
      const r=await fetch('https://www.nasdaqtrader.com/dynamic/SymDir/'+file+'.txt',{signal:AbortSignal.timeout(8000)});
      if(!r.ok)throw Error('Börsenverzeichnis nicht verfügbar');
      return (await r.text()).trim().split(/\r?\n/).slice(1,-1).flatMap(line=>{
        const [symbol,name,venue,testOrCqs,etfOrStatus,,nasdaqEtfOrTest,nasdaqSymbol]=line.split('|');
        const first=file==='nasdaqlisted';
        const market=first?'NASDAQ':({A:'AMEX',N:'NYSE',P:'AMEX',Z:'CBOE',V:'IEX'}[venue]??'');
        const rawCode=first?symbol:(nasdaqSymbol||testOrCqs||symbol);
        const ticker=rawCode?.replaceAll('.','-');
        if(!market||!name||!ticker||!/^[A-Z0-9-]{1,14}$/.test(ticker)||(first?testOrCqs==='Y':nasdaqEtfOrTest==='Y'))return [];
        return [{ticker,symbol:market+':'+ticker,name,market,etf:first?nasdaqEtfOrTest==='Y':etfOrStatus==='Y'}];
      });
    }));
    stockCache={rows:lists.flat(),expires:Date.now()+3600000};
    return stockCache.rows;
  })();
  try{return await stockRequest;}finally{stockRequest=undefined;}
}
async function stocks(url) {
  const q=(url.searchParams.get('q')??'').trim().toUpperCase().slice(0,60);
  if(!q||q.length<2)return json({rows:[]});
  const found=(await stockDirectory()).filter(r=>r.ticker.includes(q)||r.name.toUpperCase().includes(q))
    .sort((a,b)=>Number(b.ticker===q)-Number(a.ticker===q)||Number(b.ticker.startsWith(q))-Number(a.ticker.startsWith(q))||a.ticker.localeCompare(b.ticker));
  return json({rows:found.slice(0,50),total:found.length});
}

const types={'index.html':'text/html; charset=utf-8','manifest.webmanifest':'application/manifest+json','service-worker.js':'text/javascript; charset=utf-8','markets.js':'text/javascript; charset=utf-8','account.js':'text/javascript; charset=utf-8','icon-192.png':'image/png','icon-512.png':'image/png'};
types['simulation-core.js']=types['simulation.js']='text/javascript; charset=utf-8';
export default {
  async scheduled(_event,env){
    const results=await Promise.allSettled([runPaperBots(env),scanMarket(env)]);
    for(const result of results)if(result.status==='rejected')console.error(result.reason?.message??'Zeitplanfehler');
  },
  async fetch(request,env) {
    const url=new URL(request.url);
    try {
      if(url.pathname==='/api/account')return await account(request,env);
      if(url.pathname==='/api/admin')return await admin(request,env);
      if(url.pathname==='/api/admin/accounts')return await adminAccounts(request,env,url);
      if(url.pathname==='/api/paper-bot')return await paperBot(request,env);
      if(url.pathname==='/api/market-scan')return await marketScan(request,env);
      if(url.pathname==='/api/stocks'&&request.method==='GET')return await stocks(url);
      const name=url.pathname==='/'?'index.html':url.pathname.slice(1);
      if(!Object.hasOwn(types,name)||!['GET','HEAD'].includes(request.method))return new Response('Nicht gefunden',{status:404,headers});
      const content=name.endsWith('.png')?Uint8Array.from(atob(assets[name]),c=>c.charCodeAt(0)):assets[name];
      return new Response(request.method==='HEAD'?null:content,{headers:{...headers,'content-type':types[name]}});
    }catch(error){console.error(error.message);return json({error:'Dienst vorübergehend nicht verfügbar.'},503);}
  }
};
