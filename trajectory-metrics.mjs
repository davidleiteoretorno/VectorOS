// ISO civil dates are advanced in UTC so DST never changes the length of a window.
export const labels = {v:'Dia produtivo',r:'Dia ruim',x:'Dia inativo'};
export const policy = Object.freeze({maxDays:3660, trendCoverage:.5, weekdayMin:4, comparisonMin:10, recoveryMin:3, pairedMin:5, exploratory:10, broad:30, coverageMin:.5, insightLimit:4, weekdayGap:.20, periodGap:.15, recoveryGap:1, reschedules:3, lowEnergyRate:.6});
export const civil = date => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
export const iso = date => date.toISOString().slice(0,10);
const utc = key => new Date(`${key}T00:00:00Z`);
export const dayOffset = (key,n) => { const d=utc(key); d.setUTCDate(d.getUTCDate()+n); return iso(d); };
export const weekday = key => utc(key).getUTCDay();
export const validDate = key => typeof key==='string' && /^\d{4}-\d\d-\d\d$/.test(key) && key>='0001-01-01' && Number.isFinite(+utc(key)) && iso(utc(key))===key;
export function daysBetween(from,to) {
  if (!validDate(from) || !validDate(to) || from>to) return [];
  const count=(utc(to)-utc(from))/86400000+1;
  return count>policy.maxDays ? [] : Array.from({length:count},(_,i)=>dayOffset(from,i));
}
export const quotient = (n,d) => d ? n/d : null;
export function median(values) {
  if (!values.length) return null;
  const s=[...values].sort((a,b)=>a-b), mid=(s.length-1)/2;
  return (s[Math.floor(mid)]+s[Math.ceil(mid)])/2;
}
export function balance(dates,records) {
  const counts={v:0,r:0,x:0};
  for (const key of dates) if (Object.hasOwn(labels,records[key])) counts[records[key]]++;
  const n=counts.v+counts.r+counts.x, coverage=quotient(n,dates.length);
  return {counts,n,eligible:dates.length,coverage,rate:quotient(counts.v,n), quality:n<policy.exploratory?'Insuficiente':n>=policy.broad&&coverage>=policy.coverageMin?'Mais abrangente':'Exploratório'};
}
export function streaks(records,today) {
  let run=0,best=0,previous='',total=0;
  for (const key of Object.keys(records).filter(k=>validDate(k)&&k<=today&&records[k]==='v').sort()) {
    run=previous && dayOffset(previous,1)===key ? run+1 : 1;
    best=Math.max(best,run); previous=key; total++;
  }
  const anchor=Object.hasOwn(labels,records[today]) ? today : dayOffset(today,-1);
  return {current:previous===anchor?run:0,best,total};
}
export function moving(dates,records,width) {
  if (![7,14,30].includes(width)) return [];
  let n=0,v=0;
  return dates.map((date,i)=>{
    const add=records[date], remove=records[dates[i-width]];
    n+=Number(Object.hasOwn(labels,add))-Number(Object.hasOwn(labels,remove));
    v+=Number(add==='v')-Number(remove==='v');
    return {date,n,value:i>=width-1&&n>=Math.ceil(width*policy.trendCoverage)?v/n:null};
  });
}
export function weekly(dates,records) {
  const group=predicate=>balance(dates.filter(k=>predicate(weekday(k))),records);
  return {days:Array.from({length:7},(_,i)=>group(d=>d===i)),work:group(d=>d>0&&d<6),rest:group(d=>d===0||d===6)};
}
export function recovery(dates,records) {
  const closed=[], interrupted=[]; let run=null;
  for (const date of dates) {
    const mark=records[date];
    if (mark==='r'||mark==='x') {
      if (!run) run={from:date,length:0,partial:date===dates[0]&&['r','x'].includes(records[dayOffset(date,-1)])};
      run.length++;
    } else if (run) {
      if (mark==='v'&&!run.partial) closed.push({...run,to:date});
      else interrupted.push({...run,to:date});
      run=null;
    }
  }
  const values=closed.map(e=>e.length);
  return {closed,interrupted,open:run,mean:quotient(values.reduce((a,b)=>a+b,0),values.length),median:median(values)};
}
export function execution(dates,facts) {
  const plans=dates.filter(date=>Object.hasOwn(facts[date]||{},'plan')).length;
  const series=dates.flatMap(date=>{
    const fact=facts[date];
    if (!fact || !Object.hasOwn(fact,'plan') || !Object.hasOwn(fact,'done')) return [];
    const finished=new Set(fact.done||[]), plan=new Set(fact.plan);
    return [{date,planned:plan.size,done:[...plan].filter(id=>finished.has(id)).length,outside:[...finished].filter(id=>!plan.has(id)).length}];
  });
  const sums=series.reduce((a,b)=>({planned:a.planned+b.planned,done:a.done+b.done,outside:a.outside+b.outside}),{planned:0,done:0,outside:0});
  return {...sums,plans,series,rate:quotient(sums.done,sums.planned)};
}
export function capacity(dates,facts) {
  const values=dates.filter(k=>Object.hasOwn(facts[k]||{},'done')).map(k=>new Set(facts[k].done).size), bins={};
  for (const value of values) bins[value]=(bins[value]||0)+1;
  const peak=Math.max(0,...Object.values(bins));
  return {n:values.length,median:median(values),bins,modes:Object.keys(bins).filter(k=>bins[k]===peak).map(Number)};
}
export const mood = (dates,records,facts) => Object.fromEntries(['alta','normal','baixa'].map(level=>[level,balance(dates.filter(k=>facts[k]?.energy===level),records)]));
export const perception = (dates,records,facts) => Object.fromEntries(Object.keys(labels).map(s=>[s,capacity(dates.filter(k=>records[k]===s),facts)]));
export const previousPeriod = dates => dates.length ? daysBetween(dayOffset(dates[0],-dates.length),dayOffset(dates[0],-1)) : [];