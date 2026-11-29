import {balance, weekly, recovery, execution, mood, previousPeriod, policy} from './trajectory-metrics.mjs';
const pct = v => `${Math.round(v*100)}%`;
const usable = s => s.n>=policy.comparisonMin && s.coverage>=policy.coverageMin;
const rule = (id,priority,title,pattern,suggestion,n) => ({id,priority,title,pattern,suggestion,n});
export function insights(dates,records,facts) {
  if (!dates.length) return [];
  const previous=previousPeriod(dates), here=balance(dates,records), past=balance(previous,records), rhythm=weekly(dates,records);
  const periods = {from:dates[0],to:dates.at(-1)};
  const comparisons = {...periods,previousFrom:previous[0],previousTo:previous.at(-1)};
  const currentRecovery=recovery(dates,records), priorRecovery=recovery(previous,records);
  const a=execution(dates,facts), b=execution(previous,facts), low=mood(dates,records,facts).baixa;
  const rescheduled=dates.filter(k=>(facts[k]?.rescheduled||[]).length);
  const count=rescheduled.reduce((n,k)=>n+facts[k].rescheduled.length,0);
  const results=[];
  const add=(value,period=periods)=>results.push({...value,...period});
  if (usable(rhythm.work)&&usable(rhythm.rest)&&rhythm.work.rate-rhythm.rest.rate>=policy.weekdayGap-1e-9)
    add(rule('weekend-gap',65,'Ritmos diferentes na semana',`${pct(rhythm.rest.rate)} no fim de semana (n=${rhythm.rest.n}) e ${pct(rhythm.work.rate)} nos dias úteis (n=${rhythm.work.n}).`,'Se o fim de semana não for reservado ao descanso, experimente definir uma única prioridade.',rhythm.work.n+rhythm.rest.n));
  if (usable(here)&&usable(past)&&Math.abs(here.rate-past.rate)>=policy.periodGap-1e-9) {
    const up=here.rate>past.rate;
    add(rule(up?'rate-rise':'rate-fall',80,up?'Mais dias produtivos entre os registrados':'Menos dias produtivos entre os registrados',`${pct(past.rate)} antes (n=${past.n}) e ${pct(here.rate)} agora (n=${here.n}).`,up?'Observe o que coincidiu com a melhora antes de aumentar a carga.':'Reavalie prioridades e períodos de descanso; a diferença não demonstra uma causa.',here.n+past.n),comparisons);
  }
  if (currentRecovery.closed.length>=policy.recoveryMin&&priorRecovery.closed.length>=policy.recoveryMin&&priorRecovery.median-currentRecovery.median>=policy.recoveryGap)
    add(rule('recovery-faster',75,'Retomadas observadas mais curtas',`Mediana de ${priorRecovery.median} para ${currentRecovery.median} dias (${priorRecovery.closed.length} e ${currentRecovery.closed.length} episódios).`,'Observe quais estratégias ou mudanças de contexto coincidiram com essas retomadas.',priorRecovery.closed.length+currentRecovery.closed.length),comparisons);
  if (a.series.length>=policy.comparisonMin&&b.series.length>=policy.comparisonMin&&a.rate!==null&&b.rate!==null&&a.planned/a.series.length>b.planned/b.series.length&&b.rate-a.rate>=policy.periodGap-1e-9)
    add(rule('plan-pressure',90,'Mais tarefas no plano, menor taxa de execução',`${b.done}/${b.planned} antes e ${a.done}/${a.planned} agora; ${b.series.length} e ${a.series.length} dias com plano.`,'Experimente reduzir o número de prioridades e observe a execução no próximo intervalo.',a.series.length+b.series.length),comparisons);
  if (low.n>=policy.pairedMin&&low.rate>=policy.lowEnergyRate)
    add(rule('low-energy-productive',50,'Houve dias produtivos mesmo com disposição baixa',`${low.counts.v} de ${low.n} dias com disposição baixa e avaliação final registrada foram produtivos.`,'Se fizer sentido, experimente começar por uma atividade pequena. A disposição não determina o resultado.',low.n));
  if (count>=policy.reschedules&&rescheduled.length>=2)
    add(rule('rescheduling-repeat',55,'Reagendamentos se repetiram',`${count} mudanças registradas em ${rescheduled.length} dias.`,'Experimente dividir uma tarefa que costuma ser reagendada em etapas menores.',rescheduled.length));
  if (here.n<policy.exploratory) add(rule('low-coverage',10,'Ainda há poucos registros para interpretar tendências',`${here.n} de ${here.eligible} dias com avaliação registrada.`,'Registre quando for útil. Dias sem registro não contam como improdutivos.',here.n));
  return results.sort((a,b)=>b.priority-a.priority).slice(0,policy.insightLimit);
}