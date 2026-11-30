(() => {
  const kraken = 'https://api.kraken.com/0/public/';
  const intervals = [[1,'1 Min.'],[15,'15 Min.'],[60,'1 Std.'],[240,'4 Std.'],[1440,'1 Tag']];
  let directoryPromise, stockSymbol, chartPair, chartInterval = 60, chartRequest = 0, stockRequest = 0, directoryRequest = 0;
  let points = [], cursor = -1;
  const canvas = $('exchange-chart');
  const chartReadout = $('exchange-chart-readout');
  const formatPrice = n => new Intl.NumberFormat('de-DE',{maximumFractionDigits:n<.01?10:n<1?6:2}).format(n);
  const readableTime = t => new Intl.DateTimeFormat('de-DE',{dateStyle:'short',timeStyle:'short'}).format(t*1000);
  async function getJson(url) {
    const r=await fetch(url,{signal:AbortSignal.timeout(12000)});
    if(!r.ok)throw Error('HTTP '+r.status);
    return r.json();
  }
  async function getKraken(endpoint,query) {
    const r=await getJson(kraken+endpoint+(query?'?'+new URLSearchParams(query):''));
    if(r.error?.length||!r.result)throw Error('Kraken-Daten nicht verfügbar');
    return r.result;
  }
  function getDirectory() {
    directoryPromise??=getKraken('AssetPairs').then(result=>Object.entries(result)
      .filter(([,p])=>typeof p.wsname==='string'&&p.status==='online')
      .map(([id,p])=>({id,label:p.wsname.replace(/^XBT\//,'BTC/'),alt:p.altname}))
      .sort((a,b)=>a.label.localeCompare(b.label))).catch(error=>{directoryPromise=undefined;throw error;});
    return directoryPromise;
  }
  $('exchange-search-form').onsubmit=async event=>{
    event.preventDefault();
    const run=++directoryRequest, q=$('exchange-search').value.trim().toUpperCase();
    const status=$('exchange-directory-status');
    $('exchange-directory').hidden=false;
    $('exchange-directory-rows').replaceChildren();
    status.textContent='Kraken-Handelspaare werden geladen …';
    try {
      const directory=await getDirectory();
      if(run!==directoryRequest)return;
      const matches=directory.filter(p=>p.label.includes(q)||String(p.alt??'').includes(q));
      status.textContent=matches.length
        ? matches.length+' Treffer von '+directory.length+' Handelspaaren'+(matches.length>60?' · erste 60 angezeigt. Suche weiter eingrenzen.':'')
        : 'Keine passenden Handelspaare gefunden.';
      $('exchange-directory-rows').replaceChildren(...matches.slice(0,60).map(p=>{
        const row=el('tr'), cell=el('td'), button=el('button','Chart öffnen','button');
        button.type='button';button.onclick=()=>openExchange(p.id,p.label);
        cell.append(button);row.append(el('td',p.label),cell);return row;
      }));
    }catch{if(run===directoryRequest)status.textContent='Das Kraken-Verzeichnis ist gerade nicht erreichbar.';}
  };
  function renderChart() {
    const width=canvas.clientWidth,height=canvas.clientHeight,scale=devicePixelRatio||1;
    if(!width||!height)return;
    canvas.width=width*scale;canvas.height=height*scale;
    const ctx=canvas.getContext('2d');ctx.scale(scale,scale);
    if(!points.length)return;
    const style=getComputedStyle(document.documentElement);
    const inset=width<450?62:86,left=10,right=width-inset,top=16,bottom=height-27;
    const high=Math.max(...points.map(p=>p.h)),low=Math.min(...points.map(p=>p.l));
    const span=high-low||Math.max(high*.01,1e-10);
    const y=n=>bottom-(n-low)/span*(bottom-top), step=(right-left)/points.length;
    ctx.font='12px system-ui';ctx.lineWidth=1;
    for(let i=0;i<5;i++){
      const value=low+span*i/4, yy=y(value);
      ctx.strokeStyle=style.getPropertyValue('--line');ctx.fillStyle=style.getPropertyValue('--muted');
      ctx.beginPath();ctx.moveTo(left,yy);ctx.lineTo(right,yy);ctx.stroke();ctx.fillText(formatPrice(value),right+5,yy+4,inset-7);
    }
    points.forEach((p,i)=>{
      const x=left+(i+.5)*step, color=style.getPropertyValue(p.c>=p.o?'--gain':'--loss').trim();
      ctx.strokeStyle=color;ctx.fillStyle=color;
      ctx.beginPath();ctx.moveTo(x,y(p.h));ctx.lineTo(x,y(p.l));ctx.stroke();
      const w=Math.max(1,step*.65);
      ctx.fillRect(x-w/2,Math.min(y(p.o),y(p.c)),w,Math.max(1,Math.abs(y(p.o)-y(p.c))));
    });
    if(cursor>=0&&cursor<points.length){
      const x=left+(cursor+.5)*step;
      ctx.strokeStyle=style.getPropertyValue('--text');ctx.setLineDash([4,4]);
      ctx.beginPath();ctx.moveTo(x,top);ctx.lineTo(x,bottom);ctx.stroke();ctx.setLineDash([]);
    }
    ctx.fillStyle=style.getPropertyValue('--muted');ctx.fillText(readableTime(points[0].t),left,height-5);
    const last=readableTime(points.at(-1).t);
    ctx.fillText(last,Math.max(left,right-ctx.measureText(last).width),height-5);
  }
  function chartCursor(index) {
    if(!points.length)return;
    cursor=Math.min(points.length-1,Math.max(0,index));
    const p=points[cursor];
    chartReadout.textContent=readableTime(p.t)+' · Eröffnung '+formatPrice(p.o)+' · Hoch '+formatPrice(p.h)+' · Tief '+formatPrice(p.l)+' · Schluss '+formatPrice(p.c);
    renderChart();
  }
  async function loadCandles() {
    const run=++chartRequest;
    points=[];cursor=-1;renderChart();chartReadout.textContent='Kurskerzen werden geladen …';
    try {
      const result=await getKraken('OHLC',{pair:chartPair.id,interval:chartInterval});
      if(run!==chartRequest)return;
      const rows=Object.entries(result).find(([key,value])=>key!=='last'&&Array.isArray(value))?.[1]??[];
      points=rows.slice(-75).map(row=>{
        const [t,o,h,l,c]=row.map(Number);return {t,o,h,l,c};
      }).filter(p=>Object.values(p).every(Number.isFinite));
      if(!points.length){chartReadout.textContent='Für diesen Zeitraum sind keine Kurskerzen verfügbar.';return;}
      chartCursor(points.length-1);
    }catch{if(run===chartRequest)chartReadout.textContent='Der Kraken-Chart ist gerade nicht erreichbar.';}
  }
  function showIntervals(){
    $('exchange-intervals').replaceChildren(...intervals.map(([minutes,label])=>{
      const button=el('button',label,'button');button.type='button';button.setAttribute('aria-pressed',String(chartInterval===minutes));
      button.onclick=()=>{chartInterval=minutes;showIntervals();loadCandles();};return button;
    }));
  }
  function openExchange(id,label) {
    chartPair={id,label};$('exchange-chart-panel').hidden=false;$('exchange-chart-title').textContent=label;
    showIntervals();loadCandles();$('exchange-chart-panel').scrollIntoView({block:'start',behavior:'smooth'});
  }
  window.showRadarExchangeChart=openExchange;
  window.initRadarMarkets=()=>{if(chartPair)renderChart();};
  canvas.addEventListener('pointermove',event=>{
    if(event.pointerType!=='touch')pointer(event);
  });
  canvas.addEventListener('click',pointer);
  function pointer(event){
    const rect=canvas.getBoundingClientRect(),width=rect.width, chartWidth=width-(width<450?62:86)-10;
    if(chartWidth>0)chartCursor(Math.floor((event.clientX-rect.left-10)/chartWidth*points.length));
  }
  canvas.addEventListener('keydown',event=>{
    if(!['ArrowLeft','ArrowRight'].includes(event.key))return;
    event.preventDefault();chartCursor(cursor+(event.key==='ArrowLeft'?-1:1));
  });
  window.addEventListener('resize',renderChart);
  window.addEventListener('radar-theme',renderChart);

  function mountStock(symbol) {
    stockSymbol=symbol;
    const chart=$('stock-chart'), container=el('div',undefined,'tradingview-widget-container');
    chart.replaceChildren(container);
    container.style.height='100%';
    const widget=el('div',undefined,'tradingview-widget-container__widget');widget.style.height='100%';
    const script=el('script');
    script.src='https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';
    script.async=true;
    script.textContent=JSON.stringify({symbol,theme:document.documentElement.dataset.theme==='hell'?'light':'dark',
      autosize:true,allow_symbol_change:true,interval:'D',timezone:'Etc/UTC',locale:'de_DE',style:'1',
      hide_side_toolbar:false,hide_top_toolbar:false,hide_volume:false,withdateranges:true});
    script.onerror=()=>{widget.replaceChildren(el('p','Der eingebettete Chart ist gerade nicht erreichbar. Nutze den TradingView-Link unter dem Chart.','notice'));};
    container.append(widget,script);
    $('stock-outside').href='https://www.tradingview.com/chart/?symbol='+encodeURIComponent(symbol);
    $('stock-symbol').value=symbol;
  }
  function chooseStock(symbol) {
    mountStock(symbol);
    $('stock-chart').scrollIntoView({block:'start',behavior:'smooth'});
  }
  window.openRadarStock=()=>{if(!stockSymbol)mountStock('NASDAQ:AAPL');};
  if(location.hash==='#aktien')window.openRadarStock();
  $('stock-symbol-form').onsubmit=event=>{
    event.preventDefault();
    const symbol=$('stock-symbol').value.trim().toUpperCase();
    if(!/^[A-Z0-9_]{2,15}:[A-Z0-9_.!/-]{1,24}$/.test(symbol)){
      $('stock-status').textContent='Gib Börse und Symbol im Format XETR:SAP ein.';return;
    }
    chooseStock(symbol);
  };
  $('stock-search-form').onsubmit=async event=>{
    event.preventDefault();
    const query=$('stock-search').value.trim(), run=++stockRequest;
    const status=$('stock-status');
    const direct=query.toUpperCase();
    if(/^[A-Z0-9_]{2,15}:[A-Z0-9_.!/-]{1,24}$/.test(direct)){
      $('stock-results').hidden=true;status.textContent='Chart für '+direct+' geöffnet.';chooseStock(direct);return;
    }
    if(query.length<2){status.textContent='Gib mindestens zwei Zeichen ein.';return;}
    status.textContent='US-Symbolverzeichnis wird durchsucht …';$('stock-results').hidden=true;
    try{
      const data=await getJson('./api/stocks?'+new URLSearchParams({q:query}));
      if(run!==stockRequest)return;
      if(!data.rows.length){status.textContent='Keine Treffer. Für internationale Symbole verwende die Suche im Chart.';return;}
      $('stock-rows').replaceChildren(...data.rows.map(item=>{
        const row=el('tr'), cell=el('td'), button=el('button',item.ticker,'market-link');
        button.type='button';button.onclick=()=>chooseStock(item.symbol);
        cell.append(button);row.append(cell,el('td',item.name+(item.etf?' · ETF':'')),el('td',item.market));return row;
      }));
      $('stock-results').hidden=false;
      status.textContent=data.total+' Treffer'+(data.total>data.rows.length?' · erste '+data.rows.length+' angezeigt.':'');
    }catch{if(run===stockRequest)status.textContent='Das US-Symbolverzeichnis ist gerade nicht erreichbar. Die Symbolsuche im Chart bleibt verfügbar.';}
  };

  window.openRadarPairChart=t=>{
    if(!addr(t.pair))return;
    const dialog=$('pair-chart-dialog'), frame=el('iframe');
    const url='https://dexscreener.com/solana/'+t.pair;
    $('pair-chart-title').textContent=t.symbol+' · Verlauf';
    $('pair-chart-outside').href=url;
    frame.title=t.symbol+' Chart auf DEX Screener';frame.src=url+'?embed=1&theme=dark&trades=0&info=0';
    frame.referrerPolicy='no-referrer';
    $('pair-chart').replaceChildren(frame);
    if(!dialog.open)dialog.showModal();
  };
  $('pair-chart-dialog').addEventListener('close',()=>$('pair-chart').replaceChildren());
})();
