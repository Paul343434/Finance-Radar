const paperFeePct=0.25;
const paperFee=paperFeePct/100;

async function paperBot(request,env){
  const identity=authenticated(request);
  if(!identity.id||!identity.email)return json({error:'Bitte anmelden.'},401);
  if(!env.DB)return json({error:'Test-Bot nicht verfügbar.'},503);
  const get=()=>env.DB.prepare('SELECT pair, enabled, buy_at, sell_at, budget, last_price, entry_cost, realized, cycles, note, checked_at FROM paper_bots WHERE user_id = ?')
    .bind(identity.id).first();
  if(request.method==='GET')return json({bot:await get()});
  if(request.method!=='PUT')return json({error:'Methode nicht unterstützt.'},405);
  if(!sameOriginJson(request))return json({error:'Ungültige Anfrage.'},403);
  if(Number(request.headers.get('content-length'))>2048)return json({error:'Anfrage zu groß.'},413);
  let config;
  try{config=await request.json();}catch{return json({error:'Ungültige Anfrage.'},400);}
  if(config?.pause===true){
    await env.DB.prepare('UPDATE paper_bots SET enabled=0, revision=revision+1 WHERE user_id=?').bind(identity.id).run();
    return json({bot:await get()});
  }
  const {pair,buyAt,sellAt,budget}=config??{};
  if(typeof pair!=='string'||/[^A-Z0-9._/-]/.test(pair)||pair.length<2||pair.length>24||![buyAt,sellAt,budget].every(Number.isFinite)
    ||buyAt<1e-8||sellAt<=buyAt||sellAt>1e12||budget<10||budget>1000000)
    return json({error:'Gib ein Kraken-Paar, einen höheren Verkaufskurs und einen Einsatz von 10 bis 1.000.000 ein.'},400);
  try {await krakenPaper('Ticker',{pair});}
  catch {return json({error:'Dieses Kraken-Paar konnte nicht geprüft werden.'},422);}
  const result=await env.DB.prepare("INSERT INTO paper_bots(user_id,pair,buy_at,sell_at,budget) VALUES (?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET pair=excluded.pair,buy_at=excluded.buy_at,sell_at=excluded.sell_at,budget=excluded.budget,enabled=1,revision=paper_bots.revision+1,checked_at=NULL,note='' WHERE paper_bots.pair=excluded.pair OR paper_bots.units=0")
    .bind(identity.id,pair,buyAt,sellAt,budget).run();
  if(!result.meta.changes)return json({error:'Das Paar kann erst geändert werden, wenn der simulierte Kauf geschlossen ist.'},409);
  return json({bot:await get()});
}

async function krakenPaper(endpoint,query){
  const res=await fetch('https://api.kraken.com/0/public/'+endpoint+'?'+new URLSearchParams(query),{signal:AbortSignal.timeout(8000)});
  if(!res.ok)throw Error('Kraken derzeit nicht erreichbar');
  const data=await res.json();
  if(data.error?.length||!Object.keys(data.result??{}).length)throw Error('Kraken-Daten nicht verfügbar');
  return data.result;
}

async function runPaperBots(env){
  if(!env.DB)return;
  const now=new Date(), cutoff=new Date(now.getTime()-4*60*1000).toISOString();
  const {results}=await env.DB.prepare('SELECT * FROM paper_bots WHERE enabled=1 AND (checked_at IS NULL OR checked_at<=?) ORDER BY checked_at, user_id LIMIT 10').bind(cutoff).all();
  const quotes=new Map(), history=new Map();
  const shared=(map,key,load)=>{
    if(!map.has(key))map.set(key,load());
    return map.get(key);
  };
  await Promise.all(results.map(async bot=>{
    let {units,entry_cost,realized,cycles,last_price}=bot;
    let note='Kurs geprüft. Schwelle noch nicht erreicht.';
    try {
      const ticker=await shared(quotes,bot.pair,()=>krakenPaper('Ticker',{pair:bot.pair}));
      const price=Number(Object.values(ticker)[0]?.c?.[0]);
      if(!Number.isFinite(price)||price<=0)throw Error('Kein gültiger Kurs');
      last_price=price;
      if(units>0&&price>=bot.sell_at){
        realized+=units*price*(1-paperFee)-entry_cost;units=0;entry_cost=0;cycles++;
        note='Verkauf zum beobachteten Kurs simuliert.';
      }else if(units===0&&price<=bot.buy_at){
        const candles=await shared(history,bot.pair,()=>krakenPaper('OHLC',{pair:bot.pair,interval:1440}));
        const simulation=financeBacktest(financeKrakenRows(candles),bot.budget,paperFeePct);
        if(simulation.trend&&simulation.returnPct>0){
          units=bot.budget/(price*(1+paperFee));entry_cost=bot.budget;
          note='Kauf simuliert. Rücktest '+simulation.returnPct.toFixed(2)+' % und Trendfilter aktiv.';
        }else note='Kein Kauf simuliert. Rücktest oder Trendfilter hat die Regel nicht erfüllt.';
      }
    }catch{note='Kurs oder Rücktest derzeit nicht verfügbar. Kein Trade simuliert.';}
    await env.DB.prepare('UPDATE paper_bots SET units=?, entry_cost=?, realized=?, cycles=?, last_price=?, note=?, checked_at=?, revision=revision+1 WHERE user_id=? AND revision=? AND enabled=1')
      .bind(units,entry_cost,realized,cycles,last_price,note,now.toISOString(),bot.user_id,bot.revision).run();
  }));
}
