(() => {
  const source=$('sim-source'), simulationStatus=$('sim-status');
  const paperStatus=$('paper-status');
  const f2=n=>new Intl.NumberFormat('de-DE',{maximumFractionDigits:2}).format(n);
  const quote=n=>new Intl.NumberFormat('de-DE',{maximumFractionDigits:8}).format(n);
  const pairOk=pair=>/^[A-Z0-9._/-]{2,24}$/.test(pair);
  const chart=$('sim-chart'), chartCaption=$('sim-chart-caption');
  let equityHistory=[];
  function drawEquity(){
    if(chart.hidden||!chart.clientWidth)return;
    const width=chart.clientWidth,height=chart.clientHeight,scale=devicePixelRatio||1;
    chart.width=width*scale;chart.height=height*scale;
    const ctx=chart.getContext('2d');
    if(!ctx)return;
    ctx.scale(scale,scale);
    const values=equityHistory.map(point=>point[1]), low=Math.min(...values), high=Math.max(...values);
    const first=values[0],last=values.at(-1), padding=12, plotHeight=height-2*padding;
    const color=last<first?'#ff8088':'#8de6b2';
    ctx.strokeStyle='#344140';
    for(let i=0;i<5;i++){
      const y=padding+i*plotHeight/4;
      ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(width,y);ctx.stroke();
    }
    ctx.beginPath();ctx.strokeStyle=color;ctx.lineWidth=2;
    values.forEach((value,i)=>{
      const x=padding+i*(width-2*padding)/(values.length-1);
      const y=high===low?height/2:padding+(high-value)*plotHeight/(high-low);
      if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
    });
    ctx.stroke();
  }
  new ResizeObserver(drawEquity).observe(chart);
  $('sim-setup-link').onclick=event=>{
    event.preventDefault();
    source.focus();
    $('simulation-form').scrollIntoView({block:'start'});
  };
  source.onchange=()=>{
    $('sim-file-label').hidden=source.value!=='csv';
    $('sim-pair-label').hidden=source.value!=='kraken';
    $('sim-pump-label').hidden=source.value!=='pump';
    $('sim-help').textContent=source.value==='pump'
      ? 'Stundenkurse in USD für Pump.fun- und PumpSwap-Paare. Mindestens 61 abgeschlossene Stundenkerzen.'
      : 'Kraken liefert Tageskurse. Für Aktien lade eine CSV mit den Spalten Date, Open und Close hoch.';
  };
  window.openPumpSimulation=pair=>{
    location.hash='simulation';source.value='pump';$('sim-pump').value=pair;source.onchange();
    $('sim-status').textContent='Paar übernommen. Tippe auf „Simulation starten“.';
  };
  function csvRows(text) {
    const lines=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/), separator=lines[0].includes(';')?';':',';
    const cells=line=>line.split(separator).map(s=>s.trim().replace(/^"|"$/g,''));
    const header=cells(lines.shift()).map(s=>s.toLowerCase());
    const columns=[['date','datum'],['open','eröffnung'],['close','schluss']].map(names=>header.findIndex(name=>names.includes(name)));
    if(columns.includes(-1))throw Error('CSV braucht Date, Open und Close als Spaltenüberschriften.');
    const data=new Map();
    for(const line of lines){
      const row=cells(line), date=Date.parse(row[columns[0]]);
      const price=idx=>Number(separator===';'?row[columns[idx]]?.replace(',','.'):row[columns[idx]]);
      const open=price(1),close=price(2);
      if(Number.isFinite(date)&&Number.isFinite(open)&&Number.isFinite(close)&&open>0&&close>0)data.set(date,{date,open,close});
    }
    return [...data.values()].sort((a,b)=>a.date-b.date);
  }
  async function getRows(pair) {
    const r=await fetch('https://api.kraken.com/0/public/OHLC?'+new URLSearchParams({pair,interval:1440}),{signal:AbortSignal.timeout(10000)});
    if(!r.ok)throw Error('Kraken ist gerade nicht erreichbar.');
    const data=await r.json();
    if(data.error?.length||!data.result)throw Error('Das Kraken-Paar konnte nicht geladen werden.');
    return financeKrakenRows(data.result);
  }

  async function pumpRows(input) {
    let address=input.trim();
    if(address.startsWith('https://')){
      const url=new URL(address);
      if(!['pump.fun','app.pump.fun','www.pump.fun','dexscreener.com','www.dexscreener.com'].includes(url.hostname))
        throw Error('Verwende einen Pump.fun- oder DEX-Screener-Link.');
      address=url.pathname.split('/').filter(Boolean).at(-1)??'';
    }
    if(!addr(address))throw Error('Gib eine gültige Solana-Adresse oder einen Pump.fun-Link ein.');
    const fetchJson=async url=>{
      const res=await fetch(url,{signal:AbortSignal.timeout(10000)});
      if(!res.ok)throw Error('Marktdaten sind gerade nicht erreichbar.');
      return res.json();
    };
    const api='https://api.dexscreener.com/';
    const [exact,tokens]=await Promise.allSettled([
      fetchJson(api+'latest/dex/pairs/solana/'+address),
      fetchJson(api+'tokens/v1/solana/'+address)
    ]);
    const candidates=[...(exact.value?.pairs??[]),...(Array.isArray(tokens.value)?tokens.value:[])];
    const pool=candidates.filter(p=>p.chainId==='solana'&&['pumpfun','pumpswap','pump.fun'].includes(String(p.dexId).toLowerCase())
      &&addr(p.pairAddress)&&(p.pairAddress===address||p.baseToken?.address===address))
      .sort((a,b)=>Number(b.pairAddress===address)-Number(a.pairAddress===address)||(b.liquidity?.usd??0)-(a.liquidity?.usd??0))[0];
    if(!pool)throw Error('Für diese Adresse wurde kein Pump.fun- oder PumpSwap-Paar gefunden.');
    const data=await fetchJson('https://api.geckoterminal.com/api/v2/networks/solana/pools/'+pool.pairAddress+'/ohlcv/hour?aggregate=1&limit=300&currency=usd&token=base');
    const now=Date.now();
    const rows=(data.data?.attributes?.ohlcv_list??[]).map(([time,open,,,close])=>({date:time*1000,open,close}))
      .filter(row=>Number.isFinite(row.date)&&row.date+3600000<=now&&Number.isFinite(row.open)&&row.open>0&&Number.isFinite(row.close)&&row.close>0)
      .sort((a,b)=>a.date-b.date);
    return {rows,label:String(pool.baseToken?.symbol??pool.pairAddress)+' · Stundenkerzen (USD)'};
  }
  $('simulation-form').onsubmit=async event=>{
    event.preventDefault();
    const mode=source.value, btn=$('sim-run');
    btn.disabled=true;simulationStatus.textContent='Simulation läuft …';$('sim-result').replaceChildren();
    chart.hidden=true;chartCaption.hidden=true;$('sim-chart-empty').hidden=false;
    try{
      let rows,label='';
      if(mode==='csv'){
        const file=$('sim-file').files?.[0];
        if(!file||file.size>3000000)throw Error('Wähle eine CSV-Datei bis 3 MB.');
        rows=csvRows(await file.text());
      }else if(mode==='pump'){
        ({rows,label}=await pumpRows($('sim-pump').value));
      }else{
        const pair=$('sim-pair').value.trim().toUpperCase();
        if(!pairOk(pair))throw Error('Gib ein Kraken-Kürzel wie XBTUSD oder SOLEUR ein.');
        rows=await getRows(pair);
      }
      equityHistory=[];
      const result=financeBacktest(rows,Number($('sim-budget').value),Number($('sim-fee').value),
        (date,value)=>equityHistory.push([date,value]));
      const dateLabel=date=>new Date(date).toLocaleDateString('de-DE',{timeZone:'UTC'});
      const [start,initial]=equityHistory[0], [end,final]=equityHistory.at(-1);
      chartCaption.textContent=dateLabel(start)+' bis '+dateLabel(end)+' · '+f2(initial)+' → '+f2(final)+' in Paareinheit';
      chart.setAttribute('aria-label','Simulierter Kapitalverlauf. '+chartCaption.textContent);
      $('sim-chart-empty').hidden=true;chart.hidden=false;chartCaption.hidden=false;drawEquity();
      const assessment=result.returnPct>0&&result.trend?'Im Test positiv, der letzte Trendfilter ist aktiv.':'Die Kaufregel ist derzeit nicht erfüllt oder der Rücktest war nicht positiv.';
      simulationStatus.textContent=(label?label+' · ':'')+rows.length+' Kurszeilen ausgewertet. '+assessment;
      $('sim-result').replaceChildren(...statsGrid([
        ['Simulierter Endwert',f2(result.equity)],['Strategie',f2(result.returnPct)+' %'],
        ['Kaufen und halten',f2(result.holdPct)+' %'],['Größter Rückgang',f2(result.drawdownPct)+' %'],
        ['Käufe und Verkäufe',String(result.trades)],['Letzter Kurs',quote(result.lastClose)]
      ]).children);
      simulationStatus.textContent+=' Strategie: 10-/30-Kerzen-Durchschnitt, Ausführung zum nächsten Eröffnungskurs. Vergangene Ergebnisse sind keine Prognose.';
    }catch(error){simulationStatus.textContent=error.message;}finally{btn.disabled=false;}
  };
  async function paperRequest(options){
    const r=await fetch('./api/paper-bot',options);
    const result=await r.json();
    if(!r.ok)throw Error(result.error||'Test-Bot nicht erreichbar.');
    return result;
  }
  function drawPaper(result){
    const {bot}=result;
    $('paper-summary').replaceChildren();
    $('paper-stop').hidden=!bot?.enabled;
    if(!bot){paperStatus.textContent='Es ist noch kein Test-Bot eingerichtet.';return;}
    $('paper-pair').value=bot.pair;$('paper-buy').value=bot.buy_at;$('paper-sell').value=bot.sell_at;$('paper-budget').value=bot.budget;
    paperStatus.textContent=(bot.enabled?'Aktiv':'Pausiert')+' · '+(bot.note||'Wartet auf den ersten Kursabruf.');
    $('paper-summary').replaceChildren(...statsGrid([
      ['Letzter Kurs',bot.last_price==null?'–':quote(bot.last_price)],
      ['Position',bot.entry_cost>0?'Simulierter Kauf offen':'Keine'],
      ['Abgeschlossene Tests',String(bot.cycles)],
      ['Ergebnis abgeschlossener Trades',f2(bot.realized)]
    ]).children);
  }
  async function readPaper(){
    try{drawPaper(await paperRequest({signal:AbortSignal.timeout(10000)}));}
    catch(error){paperStatus.textContent=error.message;}
  }
  async function changePaper(data){
    const btn=$('paper-start');btn.disabled=true;$('paper-stop').disabled=true;
    try{drawPaper(await paperRequest({method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(10000)}));}
    catch(error){paperStatus.textContent=error.message;}
    finally{btn.disabled=false;$('paper-stop').disabled=false;}
  }
  $('paper-form').onsubmit=event=>{
    event.preventDefault();
    changePaper({pair:$('paper-pair').value.trim().toUpperCase(),buyAt:Number($('paper-buy').value),sellAt:Number($('paper-sell').value),budget:Number($('paper-budget').value)});
  };
  $('paper-stop').onclick=()=>changePaper({pause:true});
  $('paper-refresh').onclick=readPaper;
  let readingScan=false;
  function scanMetrics(scan){
    const date=new Date(scan?.checkedAt);
    const current=scan?.available&&Date.now()-date.getTime()<=15*60000;
    $('sim-live').dataset.live=String(Boolean(current));
    $('sim-live').textContent=current?'Live-Scan aktiv':'Live-Scan nicht verfügbar';
    $('scan-pairs').textContent=current?String(scan.pairs):'–';
    $('scan-matches').textContent=current?String(scan.candidates.length):'–';
    $('scan-time').textContent=Number.isFinite(date.getTime())?date.toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'}):'–';
    $('scan-results').replaceChildren(el('p',current?'Aktuell erfüllt kein Coin alle Regeln.':'Sobald aktuelle Marktdaten vorliegen, erscheinen hier mögliche Kandidaten.','local-note'));
  }
  async function readScan(){
    if(readingScan)return;
    readingScan=true;$('scan-refresh').disabled=true;
    const status=$('scan-status'), cards=$('scan-results');
    try{
      const response=await fetch('./api/market-scan',{cache:'no-store',signal:AbortSignal.timeout(10000)});
      if(!response.ok)throw Error('Marktanalyse derzeit nicht erreichbar');
      const {scan}=await response.json();
      scanMetrics(scan);
      if(!scan){status.textContent='Der erste Server-Scan steht noch aus.';return;}
      const when=new Date(scan.checkedAt);
      if(Date.now()-when.getTime()>15*60000){status.textContent='Die letzte Analyse ist veraltet. Es werden keine Vorschläge angezeigt.';return;}
      const stamp=new Intl.DateTimeFormat('de-DE',{dateStyle:'short',timeStyle:'short'}).format(when);
      if(!scan.available){status.textContent='Scan '+stamp+' · Marktdaten konnten nicht geladen werden.';return;}
      status.textContent='Scan '+stamp+' · '+scan.profiles+' Profile, '+scan.pairs+' passende Handelspaare.'
        +(scan.missing?' Bei '+scan.missing+' Paaren fehlten ausreichend aktuelle Kursdaten.':'')
        +(!scan.candidates.length?' Kein Coin hat alle Regeln erfüllt.':' '+scan.candidates.length+' Coins erfüllen die Testregeln.');
      if(!scan.candidates.length)return;
      cards.replaceChildren(...scan.candidates.map(item=>{
        const card=el('article',undefined,'panel wide-panel');
        card.append(el('h3',item.symbol+' · '+item.name),el('p',item.dex+' · '+item.candles+' Stundenkerzen','local-note'));
        const details=statsGrid([
          ['Liquidität',amount(item.liquidity)],['Volumen · 1 Std.',amount(item.volume)],
          ['Kurs · 1 Std.',pct(item.change/100)],['Käufe / Verkäufe',item.buys+' / '+item.sells],
          ['Rücktest',pct(item.returnPct/100)],['Größter Rückgang',f2(item.drawdownPct)+' %']
        ]);
        const action=el('button','Paar simulieren','button');action.type='button';
        action.onclick=()=>{window.openPumpSimulation(item.pair);$('simulation-form').scrollIntoView({block:'start',behavior:'smooth'});};
        const actions=el('div',undefined,'account-controls');actions.append(action,link('Marktdaten ansehen','https://dexscreener.com/solana/'+item.pair));
        card.append(details,actions);return card;
      }));
    }catch{scanMetrics(null);status.textContent='Die automatische Marktanalyse ist derzeit nicht erreichbar.';}
    finally{readingScan=false;$('scan-refresh').disabled=false;}
  }
  $('scan-refresh').onclick=readScan;
  window.openFinanceSimulation=()=>{readScan();readPaper();};
  if(location.hash==='#simulation')window.openFinanceSimulation();
  setInterval(()=>{if(location.hash==='#simulation'&&!document.hidden)readScan();},30000);
  const coinFields=['theme','topic','name','symbol','purpose','image','post','link','mode'];
  const ideas={
    space:{names:[['Orbit Otter','ORBOT'],['Saturn Snacks','SATURN']],suffix:'Orbit',purpose:'Ein Weltraum-Memeprojekt, bei dem die Community Figuren und kurze Comics rund um eine fiktive Raumcrew entwirft.',art:'Quadratisches Cartoon-Motiv mit einem selbst entworfenen Astronauten-Maskottchen, Sternen und dunkelblauem Hintergrund.',prompt:'Welche Figur soll in die Raumcrew?'},
    animal:{names:[['Pixel Pinguin','PXPENG'],['Capy Clementine','CAPYC']],suffix:'Club',purpose:'Ein Tier-Memeprojekt mit selbst gezeichnetem Maskottchen und Platz für Community-Memes und Fan-Art.',art:'Quadratisches Maskottchen mit klarer Silhouette, ausdrucksstarkem Gesicht und mintfarbenem Hintergrund.',prompt:'Was soll das Maskottchen als Nächstes erleben?'},
    gaming:{names:[['Loot Lurch','LOOTL'],['Quest Kiosk','QKIOSK']],suffix:'Quest',purpose:'Eine Gaming-Memeidee rund um fiktive Quests, absurde Beute und kleine Beiträge aus der Community.',art:'Quadratisches Pixel-Art-Logo mit einem eigenen Game-Charakter, klarer Kontur und violettem Hintergrund.',prompt:'Welche absurde Nebenquest fehlt noch?'},
    community:{names:[['Meme Werkstatt','MEMWRK'],['Pixel Picknick','PXPIC']],suffix:'Crew',purpose:'Ein Community-Projekt für gemeinsame Meme-Ideen und Abstimmungen über das nächste Motiv.',art:'Quadratische Illustration mit eigenem Symbol für Zusammenarbeit, kräftiger Kontur und warmem Hintergrund.',prompt:'Welches Motiv sollen wir gemeinsam gestalten?'}
  };
  let version=0;
  const field=name=>$('coin-'+name);
  const coinStatus=$('coin-status');
  const setFields=values=>coinFields.forEach(name=>{if(typeof values[name]==='string')field(name).value=values[name];});
  function suggest() {
    const theme=field('theme').value, base=ideas[theme]??ideas.space;
    const topic=field('topic').value.trim().replace(/\s+/g,' ');
    const idx=version++%base.names.length;
    const [backupName,backupTicker]=base.names[idx];
    const slug=topic.normalize('NFKD').toUpperCase().replace(/[^A-Z0-9 ]/g,'').trim();
    const letters=slug.split(/ +/).map(word=>word[0]??'').join('');
    const name=topic?((idx===0?topic.slice(0,32)+' '+base.suffix:base.suffix+' '+topic.slice(0,32)).trim()):backupName;
    const symbol=topic&&slug?((letters.length>=3?letters:slug.replaceAll(' ','').slice(0,5))+base.suffix.slice(0,2).toUpperCase()).slice(0,10):backupTicker;
    const purpose=topic?('Die Idee: '+topic+'. '+base.purpose):base.purpose;
    const image=topic?('Motiv: '+topic+'. '+base.art):base.art;
    const post='Wir entwerfen '+name+' ($'+symbol+'). '+base.prompt+' Der Coin ist noch nicht gestartet.';
    setFields({name,symbol,purpose,image,post,mode:'normal'});
    coinStatus.textContent='Vorschläge eingesetzt. Du kannst jedes Feld anpassen.';
  }
  $('coin-suggest').onclick=suggest;
  field('theme').onchange=suggest;
  const previousProject=read('finance-radar-coin-project-v1',null);
  if(previousProject){
    setFields(previousProject);
  }else{
    suggest();
  }
  let copyText=read('finance-radar-coin-draft','');
  $('coin-draft').textContent=copyText;
  $('coin-copy').disabled=!copyText;
  $('coin-copy').onclick=async()=>{
    try {await navigator.clipboard.writeText(copyText);coinStatus.textContent='Entwurf kopiert.';}
    catch {coinStatus.textContent='Markiere den Entwurf unten und kopiere ihn manuell.';}
  };
  $('coin-form').onsubmit=event=>{
    event.preventDefault();
    const project=Object.fromEntries(coinFields.map(name=>[name,field(name).value.trim()]));
    project.symbol=project.symbol.toUpperCase();
    if(!project.name||!project.purpose||!project.image||!project.post||!/^[A-Z0-9]{2,10}$/.test(project.symbol))return;
    if(project.link&&!/^https:\/\//i.test(project.link)){
      coinStatus.textContent='Der Community-Link muss mit https:// beginnen.';return;
    }
    copyText='Projekt: '+project.name+' ($'+project.symbol+')\nBeschreibung: '+project.purpose+
      '\nBildidee: '+project.image+'\nCommunity-Link: '+(project.link||'noch ergänzen')+
      '\nStartmodus: '+(project.mode==='mayhem'?'Mayhem Mode vor dem Start bei Pump.fun prüfen.':'Standard')+
      '\n\nX-Beitrag\n'+project.post;
    $('coin-draft').textContent=copyText;
    $('coin-copy').disabled=false;
    coinStatus.textContent='Entwurf gespeichert.';
    save('finance-radar-coin-project-v1',project);
    save('finance-radar-coin-draft',copyText);
  };
})();
