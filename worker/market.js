async function scanMarket(env) {
  const checkedAt=new Date().toISOString();
  const get=async url=>{
    const r=await fetch(url,{headers:{accept:'application/json','user-agent':'FinanceRadar/1.0'},signal:AbortSignal.timeout(8500)});
    if(!r.ok)throw Error('HTTP '+r.status);
    return r.json();
  };
  const dex='https://api.dexscreener.com/';
  const numeric=value=>typeof value==='number'&&Number.isFinite(value);
  let state;
  try{
    const profiles=await get(dex+'token-profiles/latest/v1');
    if(!Array.isArray(profiles))throw Error('Unbekanntes Profilformat');
    const mints=[...new Set(profiles.filter(p=>p?.chainId==='solana'&&idPattern.test(p.tokenAddress??'')).map(p=>p.tokenAddress))].slice(0,30);
    const pairs=mints.length?await get(dex+'tokens/v1/solana/'+mints.join(',')):[];
    if(!Array.isArray(pairs))throw Error('Unbekanntes Kursformat');
    const best=new Map();
    for(const p of pairs){
      const mint=p.baseToken?.address;
      if(p.chainId!=='solana'||!mints.includes(mint)||!['pumpfun','pumpswap','pump.fun'].includes(String(p.dexId).toLowerCase())||!idPattern.test(p.pairAddress??''))continue;
      const liq=p.liquidity?.usd;
      if(numeric(liq)&&liq>(best.get(mint)?.liquidity?.usd??0))best.set(mint,p);
    }
    const screened=[...best.values()].filter(p=>{
      const change=p.priceChange?.h1, buys=p.txns?.h1?.buys, sells=p.txns?.h1?.sells, vol=p.volume?.h1;
      return numeric(change)&&numeric(buys)&&numeric(sells)&&numeric(vol)&&p.liquidity.usd>=20000
        &&vol>=5000&&buys+sells>=20&&buys>sells&&change>0&&change<=20;
    }).sort((a,b)=>b.volume.h1-a.volume.h1).slice(0,5);
    const outcomes=await Promise.all(screened.map(async p=>{
      try{
        const url='https://api.geckoterminal.com/api/v2/networks/solana/pools/'+p.pairAddress+'/ohlcv/hour?aggregate=1&limit=168&currency=usd&token=base';
        const source=await get(url), now=Date.now();
        const candles=source.data?.attributes?.ohlcv_list;
        if(!Array.isArray(candles))return {missing:true};
        const rows=candles.map(([t,open,,,close])=>({date:t*1000,open,close}))
          .filter(row=>numeric(row.date)&&row.date+3600000<=now&&numeric(row.open)&&row.open>0&&numeric(row.close)&&row.close>0)
          .sort((a,b)=>a.date-b.date);
        const latest=rows.at(-1)?.date;
        if(rows.length<61||now-latest>3*3600000)return {missing:true};
        const test=financeBacktest(rows,1000,1);
        if(!(test.trend&&test.returnPct>0&&test.trades>0))return {};
        return {candidate:{
          symbol:String(p.baseToken.symbol??'').slice(0,24),name:String(p.baseToken.name??'').slice(0,60),
          pair:p.pairAddress,dex:p.dexId,liquidity:p.liquidity.usd,volume:p.volume.h1,change:p.priceChange.h1,
          buys:p.txns.h1.buys,sells:p.txns.h1.sells,returnPct:test.returnPct,drawdownPct:test.drawdownPct,candles:rows.length
        }};
      }catch{return {missing:true};}
    }));
    state={available:true,profiles:mints.length,pairs:best.size,screened:screened.length,
      missing:outcomes.filter(item=>item.missing).length,candidates:outcomes.flatMap(item=>item.candidate?[item.candidate]:[])};
  }catch(error){
    console.warn('Automatic market scan:',error);
    state={available:false,candidates:[]};
  }
  await env.DB.prepare('INSERT INTO market_scan (id, checked_at, payload) VALUES (1,?,?) ON CONFLICT(id) DO UPDATE SET checked_at=excluded.checked_at,payload=excluded.payload WHERE market_scan.checked_at < excluded.checked_at')
    .bind(checkedAt,JSON.stringify(state)).run();
}

async function marketScan(request,env){
  if(request.method!=='GET')return json({error:'Methode nicht unterstützt.'},405);
  if(!env.DB)return json({error:'Marktanalyse derzeit nicht verfügbar.'},503);
  const row=await env.DB.prepare('SELECT checked_at, payload FROM market_scan WHERE id=1').first();
  return json({scan:row?{...JSON.parse(row.payload),checkedAt:row.checked_at}:null});
}
