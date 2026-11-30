function financeBacktest(rows, budget, feePct, onEquity) {
  if(rows.length<61)throw Error('Mindestens 61 vollständige Kurszeilen nötig.');
  if(!Number.isFinite(budget)||budget<10||budget>1000000||!Number.isFinite(feePct)||feePct<0||feePct>5)throw Error('Startkapital oder Kosten sind ungültig.');
  const fee=feePct/100;
  const mean=(index,size)=>rows.slice(index-size+1,index+1).reduce((sum,item)=>sum+item.close,0)/size;
  const enter=index=>mean(index,10)>mean(index,30);
  let cash=budget, units=0, peak=budget, drawdown=0, trades=0;
  onEquity?.(rows[30].date,budget);
  for(let i=30;i<rows.length;i++){
    const wantsPosition=enter(i-1), bar=rows[i];
    if(wantsPosition&&units===0){units=cash/(bar.open*(1+fee));cash=0;trades++;}
    else if(!wantsPosition&&units>0){cash=units*bar.open*(1-fee);units=0;trades++;}
    const equity=cash+units*bar.close*(1-fee);
    onEquity?.(bar.date,equity);
    peak=Math.max(peak,equity);drawdown=Math.max(drawdown,1-equity/peak);
  }
  const last=rows.at(-1), equity=cash+units*last.close*(1-fee);
  const held=budget/(rows[30].open*(1+fee))*last.close*(1-fee);
  return {equity, returnPct:(equity/budget-1)*100, holdPct:(held/budget-1)*100, drawdownPct:drawdown*100,
    trades, trend:enter(rows.length-1), lastClose:last.close};
}

function financeKrakenRows(result) {
  const rows=Object.entries(result).find(([key,value])=>key!=='last'&&Array.isArray(value))?.[1]??[];
  return rows.slice(0,-1).map(row=>({date:Number(row[0])*1000,open:Number(row[1]),close:Number(row[4])}))
    .filter(row=>Number.isFinite(row.date)&&Number.isFinite(row.open)&&Number.isFinite(row.close)&&row.open>0&&row.close>0);
}
