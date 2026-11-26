import { useId, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { ArrowRight, ArrowUpRight, CalendarDays, ChartNoAxesCombined, Compass, Flag, Layers3, Milestone, Plus, Route, ShieldCheck, Target, Wallet } from 'lucide-react'
import { bufferMonths, drawdownPath, project, rebasePlan } from '../domain/finance'
import type { Projection } from '../domain/finance'
import { balance, monthSummary } from '../domain/ledger'
import type { AppState, PageProps, Plan, Scenario } from '../domain/types'
import './dashboard.css'

const decimal = (n: number, digits = 2) => new Intl.NumberFormat('zh-CN', {
  maximumFractionDigits: digits,
  notation: Math.abs(n) >= 1e15 ? 'scientific' : 'standard',
}).format(n)
const cash = (yuan: number) => '¥' + decimal(yuan)
const compactCash = (yuan: number) => Math.abs(yuan) >= 10000 ? decimal(yuan / 10000) + ' 万元' : decimal(yuan) + ' 元'
const rate = (fraction: number) => decimal(fraction * 100, 3) + '%'
const age = (months: number) => Math.floor(months / 12) + ' 岁' + (months % 12 ? ' ' + months % 12 + ' 个月' : '')
function readableDate(day: string) {
  const [y, m, d] = day.split('-')
  return y + '年' + Number(m) + '月' + Number(d) + '日'
}

interface ScenarioResult {
  scenario: Scenario
  result?: Projection
  error?: string
}
function analysis(state: AppState, today: string) {
  const assets = balance(state, today)
  const results: ScenarioResult[] = []
  let plan: Plan | null = null
  let issue = ''
  if (state.currentPlan) {
    try {
      plan = rebasePlan(state.currentPlan, today.slice(0, 7))
      const assetsFen = assets.estimatedFinancialAssetsFen
      if (assetsFen === null) throw new Error('请先确认金融资产和可动用现金。')
      for (const scenario of plan.nominalReturnScenarios) {
        try {
          results.push({ scenario, result: project(plan, assetsFen, scenario.id) })
        } catch (e) {
          results.push({ scenario, error: e instanceof Error ? e.message : '请检查方案参数。' })
        }
      }
    } catch (e) {
      issue = e instanceof Error ? e.message : '请检查方案参数。'
    }
  }
  const selected = results.find(row => row.scenario.id === plan?.selectedScenarioId)
  return { assets, plan, selected, results, issue: issue || selected?.error }
}
function ageResult(plan: Plan, result?: Projection) {
  if (plan.hasUnmodeledDebt) return '需补充负债模型'
  if (!result) return '待调整参数'
  if (result.earliestMonth === null) return '搜索范围内未实现'
  return age(result.currentAgeMonths + result.earliestMonth)
}

function Metric({icon, color, label, value, unit, detail, compact}: {icon: ReactNode; color: string; label: string; value: string; unit?: string; detail: string; compact?: boolean}) {
  return <article className={'dq-metric dq-' + color}>
    <div className="dq-metric-title"><span className="dq-icon">{icon}</span><h2>{label}</h2></div>
    <div className={'dq-metric-value' + (compact ? ' dq-words' : '')}><strong>{value}</strong>{unit && <span>{unit}</span>}</div>
    <p>{detail}</p>
  </article>
}

const graphWidth = 1000
const graphHeight = 200
function graphLine(values: (number | null)[], maximum: number): string {
  let path = ''
  let move = true
  values.forEach((v,i) => {
    if (v === null) { move = true; return }
    const x = graphWidth * i / (values.length - 1)
    const y = graphHeight * (1 - v / maximum)
    path += (move ? 'M' : 'L') + x.toFixed(2) + ',' + y.toFixed(2)
    move = false
  })
  return path
}
function niceMaximum(values: (number|null)[]) {
  const value = values.reduce<number>((m, n) => n !== null && n > m ? n : m, 0)
  if (!value) return 10000
  const magnitude = 10 ** Math.floor(Math.log10(value))
  const rounded = Math.ceil(value / magnitude * 2) / 2 * magnitude
  return Number.isFinite(rounded) && rounded > 0 ? rounded : value
}
function Legend({draw = false}: {draw?: boolean}) {
  return <div className="dq-legend" aria-label="图例">
    <span><i />工作积累</span><span><i className="dq-required-key" />所需资本</span>{draw && <span><i className="dq-draw-key" />停工支用</span>}
  </div>
}
function EmptyChart({issue, go}: {issue?: string; go: () => void}) {
  return <div className="dq-empty-plot">
    <div className="dq-empty-grid" aria-hidden="true" />
    <div className="dq-chart-invitation">
      <span className="dq-chart-icon"><ChartNoAxesCombined size={23} strokeWidth={1.6}/></span>
      <strong>{issue ? '请检查当前方案' : '资产路径尚未生成'}</strong>
      <p>{issue || '确认生活预算与资产后，即可查看预测曲线。'}</p>
      {issue && <button className="dq-link" onClick={go}>前往调整 <ArrowRight size={14}/></button>}
    </div>
  </div>
}

function InteractiveChart({plan, result}: {plan: Plan; result: Projection}) {
  const [draw, setDraw] = useState(false)
  const [chosenStop, setChosenStop] = useState<number | null>(null)
  const [hover, setHover] = useState<number | null>(null)
  const labelId = useId()
  const stop = Math.min(result.H - 1, chosenStop ?? result.n)
  const retirement = useMemo(() => {
    if (!draw) return {path: null, error: ''}
    try {
      return {path: drawdownPath(plan, result, stop), error: ''}
    } catch (error) {
      return {path: null, error: error instanceof Error ? error.message : '请调整停止工作月份。'}
    }
  }, [draw, plan, result, stop])
  const drawPath = retirement.path
  const work = useMemo(() => draw ? result.work.map((v, i) => i <= stop ? v : null) : result.work, [draw, result, stop])
  const maximum = niceMaximum([...work, ...result.required, ...(drawPath?.balances || [])])
  const axisDivisor = maximum >= 10000 ? 10000 : 1
  const selectedRate = plan.nominalReturnScenarios.find(s => s.id === plan.selectedScenarioId)?.nominalAnnual ?? 0
  const focusMonth = hover == null ? null : Math.min(result.H, hover)
  const at = focusMonth ?? result.n
  const focusBalance = drawPath && at > stop ? drawPath.balances[at] : work[at]
  const focusLabel = drawPath && at > stop ? '停工支用' : '工作积累'
  const targetPosition = 100 * result.n / result.H
  const ticks = Array.from(new Set(Array.from({length: 5}, (_, i) => Math.round(result.H * i / 4))))
  const targetYearAssets = result.targetAssets == null ? '目标前预计资金耗尽' : '目标时预计资产 ' + compactCash(result.targetAssets)
  return <>
    <div className="dq-chart-controls"><Legend draw={draw}/><div role="group" aria-label="资产路径视图" className="dq-segment">
      <button aria-pressed={!draw} onClick={() => {setDraw(false); setHover(null)}}>积累</button>
      <button aria-pressed={draw} onClick={() => {setDraw(true); setHover(null)}}>支用</button>
    </div></div>
    {draw && <label className="dq-stop">停止工作年龄 <b>{age(result.currentAgeMonths + stop)}</b>
      <input type="range" min="0" max={result.H-1} step="1" aria-label="停止工作月份" value={stop} onChange={e => setChosenStop(Number(e.target.value))}/></label>}
    {retirement.error && <p className="dq-notice" role="status">{retirement.error}</p>}
    <div className="dq-plot-unit">今日购买力 · {axisDivisor === 1 ? '元' : '万元'}</div>
    <div className="dq-plot-shell">
      <div className="dq-values" aria-hidden="true">{[1,.75,.5,.25,0].map(f => <span key={f} style={{top:(1-f)*100+'%'}}>{decimal(maximum*f/axisDivisor, maximum < 1 ? 4 : 2)}</span>)}</div>
      <div className="dq-plot" role="slider" tabIndex={0} aria-label="逐月查看资产路径" aria-describedby={labelId} aria-valuemin={0} aria-valuemax={result.H} aria-valuenow={at} aria-valuetext={age(result.currentAgeMonths + at) + '，' + focusLabel + (focusBalance === null ? '已耗尽' : compactCash(focusBalance)) + '，所需资本' + compactCash(result.required[at])}
        onPointerMove={e => {const rect = e.currentTarget.getBoundingClientRect(); setHover(Math.round(Math.max(0, Math.min(1,(e.clientX-rect.left)/rect.width))*result.H))}}
        onPointerLeave={() => setHover(null)} onFocus={() => setHover(result.n)} onBlur={() => setHover(null)}
        onKeyDown={e => {
          const next = e.key === 'ArrowLeft' ? at - 1 : e.key === 'ArrowRight' ? at + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? result.H : null
          if (next !== null) {e.preventDefault(); setHover(Math.max(0,Math.min(result.H,next)))}
        }}>
        {[0,25,50,75,100].map(t => <i className="dq-gridline" key={t} style={{top:t+'%'}}/>)}
        <svg viewBox={'0 0 '+graphWidth+' '+graphHeight} preserveAspectRatio="none" aria-hidden="true">
          <path d={graphLine(result.required, maximum)} className="dq-required-line"/>
          <path d={graphLine(work, maximum)} className="dq-work-line"/>
          {drawPath && <path d={graphLine(drawPath.balances, maximum)} className="dq-draw-line"/>}
        </svg>
        <div className="dq-target-marker" style={{left:targetPosition+'%'}}><span style={{transform: targetPosition > 80 ? 'translateX(-100%)' : targetPosition < 20 ? 'none' : 'translateX(-50%)'}}>目标 {plan.targetAge} 岁</span></div>
        {focusMonth !== null && <div className="dq-crosshair" style={{left:100*at/result.H+'%'}}/>}
      </div>
    </div>
    <div className="dq-ticks" aria-hidden="true">{ticks.map((t,i) => <span key={t} style={{left:100*t/result.H+'%',transform:i === 0 ? 'none' : i === ticks.length-1 ? 'translateX(-100%)' : 'translateX(-50%)'}}>{Math.floor((result.currentAgeMonths+t)/12)} 岁</span>)}</div>
    {focusMonth !== null && <div className="dq-readout">{age(result.currentAgeMonths + at)} · {focusLabel} {focusBalance === null ? '预计耗尽' : compactCash(focusBalance)} · 所需资本 {compactCash(result.required[at])}</div>}
    <p className="dq-graph-summary">{retirement.error ? '所选停止月份超出支用计算范围。' : draw ? ('从 ' + age(result.currentAgeMonths + stop) + ' 停工，' + (result.work[stop] === null ? '此前资金预计已耗尽。' : drawPath?.depletionMonth != null ? '预计在 ' + age(result.currentAgeMonths + drawPath.depletionMonth) + ' 资金耗尽。' : '支用路径覆盖至 ' + plan.horizonAge + ' 岁。')) : (targetYearAssets + '，所需资本 ' + compactCash(result.targetCapital) + '。')}</p>
    <p className="dq-graph-note" id={labelId}>名义年收益 {rate(selectedRate)}，年通胀 {rate(plan.inflationAnnual)}，覆盖至 {plan.horizonAge} 岁。方向键可逐月查看。</p>
  </>
}

function MonthlyActions({state,today,result,hasDebt,navigate}: Pick<PageProps,'state'|'today'|'navigate'> & {result?: Projection; hasDebt:boolean}) {
  const month = monthSummary(state,today)
  const hasMonthRecord = state.transactions.some(t=> t.occurredOn.startsWith(today.slice(0,7)) && t.occurredOn <= today && t.status === 'settled')
  const showCash = (v:number) => hasMonthRecord || month.completedDays ? cash(v/100) : '—'
  let budget = '等待方案'
  if (hasDebt) budget = '需补充负债模型'
  else if (result) {
    if (result.budgetStatus === 'valid' && result.expenseCap !== null) budget = cash(result.expenseCap)
    if (result.budgetStatus === 'infeasible') budget = '零支出仍有缺口'
    if (result.budgetStatus === 'depleted') budget = '前期资金不足'
    if (result.budgetStatus === 'immediate') budget = '目标即本月'
  }
  return <section className="dq-card dq-actions">
    <div className="dq-section-title"><h2>本月行动</h2><span className="dq-month">{Number(today.slice(5,7))} 月</span></div>
    <div className="dq-budget"><span>月消费上限 <small>今日购买力</small></span><strong>{budget}</strong></div>
    {result?.budgetStatus === 'valid' && result.nextNominalSaving !== null && !hasDebt && <p className="dq-next-saving">首个预测月应结余 {cash(result.nextNominalSaving)}{result.usesPrincipal ? '，该预算将动用现有本金。' : '。'}</p>}
    <dl className="dq-ledger-list">
      <div><dt>已记支出</dt><dd>{showCash(month.expenseFen)}</dd></div>
      <div><dt>日常结余</dt><dd>{showCash(month.ordinarySurplusFen)}</dd></div>
      <div><dt>闲置回款</dt><dd>{showCash(month.resaleReceiptsFen)}</dd></div>
      <div className="dq-total"><dt>资金净增加</dt><dd>{showCash(month.netCashAdditionFen)}</dd></div>
    </dl>
    <div className="dq-completion"><span>已完成记录</span><b>{month.completedDays} / {month.elapsedDays} 天</b></div>
    <div className="dq-progress"><i style={{width:month.elapsedDays ? 100*month.completedDays/month.elapsedDays+'%' : '0%'}}/></div>
    <button className="dq-action-link" onClick={() => navigate('records')}>记录与复盘 <ArrowRight size={15}/></button>
  </section>
}

function ScenarioComparison({plan,results,navigate}: {plan:Plan;results:ScenarioResult[];navigate:PageProps['navigate']}) {
  return <section className="dq-card dq-scenarios">
    <div className="dq-section-title"><div><h2>收益情景对照</h2><p>税费后组合名义年收益，资金按今日购买力展示。</p></div><button className="dq-link" onClick={() => navigate('plan')}>调整方案 <ArrowUpRight size={15}/></button></div>
    <div className="dq-scenario-grid">{results.map(({scenario,result,error}) => <div key={scenario.id} className={'dq-scenario'+(scenario.id===plan.selectedScenarioId?' dq-selected':'')}>
      <div className="dq-rate">{rate(scenario.nominalAnnual)}{scenario.id === plan.selectedScenarioId && <small>主情景</small>}</div>
      {error ? <p>{error}</p> : result && <>
        <dl><div><dt>预计实现年龄</dt><dd>{ageResult(plan,result)}</dd></div><div><dt>目标时预计资产</dt><dd>{result.targetAssets !== null ? compactCash(result.targetAssets) : '此前资金耗尽'}</dd></div><div><dt>目标所需资本</dt><dd>{compactCash(result.targetCapital)}</dd></div></dl>
        {result.earliestMonth === null && !plan.hasUnmodeledDebt && <p>搜索上限 {result.searchLimitAge} 岁</p>}
      </>}
    </div>)}</div>
    <p className="dq-graph-note">固定收益情景用于比较规划结果。通胀假设 {rate(plan.inflationAnnual)}，规划至 {plan.horizonAge} 岁。</p>
  </section>
}

export default function DashboardPage({state,today,navigate,demo,toggleDemo}: PageProps & {demo:boolean;toggleDemo:()=>void}) {
  const { assets, plan, selected, results, issue } = useMemo(() => analysis(state,today),[state,today])
  const result = selected?.result
  const snapshot = assets.snapshot
  const buffer = plan && snapshot ? bufferMonths(snapshot.liquidCashFen,plan.currentMonthlyExpenseFen,plan.recurringNonWorkMonthlyIncomeFen) : undefined
  const bufferValue = buffer === undefined ? '—' : buffer === null ? '非工资收入已覆盖' : decimal(buffer,1)
  const gap = result?.gap
  const gapValue = gap == null ? result?.depletionMonth != null ? '目标前耗尽' : '—' : decimal(gap >= 10000 ? gap/10000 : gap)
  const earliest = plan && result ? ageResult(plan,result) : '—'
  const achievedAge = result?.earliestMonth != null && !plan?.hasUnmodeledDebt ? result.currentAgeMonths+result.earliestMonth : null
  const firstPlan = !state.currentPlan
  return <div className="diqi-dashboard">
    <header className="dq-page-title"><h1>我的底气</h1><time dateTime={today}><CalendarDays size={15}/>{readableDate(today)}</time></header>
    <section className="dq-hero" aria-label="工作选择权目标">
      <div className="dq-landscape" aria-hidden="true"/>
      <div className="dq-hero-content">
        <div className="dq-hero-kicker"><Flag size={14}/> 工作选择权目标</div>
        <h2>{firstPlan ? '让工作成为选择' : <>在 <em>{state.currentPlan!.targetAge}</em> 岁拥有工作选择权</>}</h2>
        <p>{firstPlan ? '从想过的生活出发，算出你需要的底气。' : plan ? (plan.city + ' · ' + plan.lifestyleLabel + '生活 · 期望月预算 ' + cash(plan.desiredMonthlyExpenseFen/100)) : state.currentPlan?.city}</p>
        <div className="dq-hero-buttons"><button className="dq-hero-primary" onClick={() => navigate('plan')}>{firstPlan ? '建立我的方案' : '查看我的方案'} <ArrowRight size={16}/></button>
          {firstPlan && !demo ? <button className="dq-hero-secondary" onClick={toggleDemo}><Layers3 size={15}/> 查看虚构示例</button> : <button className="dq-hero-secondary" onClick={() => navigate('records')}><Plus size={15}/> 记录收支</button>}</div>
      </div>
    </section>
    {issue && <p className="dq-notice" role="status">{issue} <button className="dq-link" onClick={() => navigate('plan')}>调整方案 <ArrowRight size={14}/></button></p>}
    {plan?.hasUnmodeledDebt && <p className="dq-notice">需补充负债模型。当前数值仅反映金融资产与已填收支，贷款仍待纳入测算。</p>}
    <div className="dq-metrics">
      <Metric icon={<ShieldCheck/>} color="sage" label="当前停薪缓冲" value={bufferValue} unit={buffer !== null ? '个月' : ''} compact={buffer === null} detail={snapshot && plan ? ('现金确认于 '+snapshot.asOfDate+' · 不计通胀和收益') : '按可动用现金与当前生活预算测算'}/>
      <Metric icon={<Target/>} color="amber" label="目标资金缺口" value={gapValue} unit={gap==null ? (result ? '' : '万元') : gap >= 10000 ? '万元' : '元'} compact={gap==null && !!result} detail={result ? '主情景 · 按今日购买力计算' : '目标所需资本与预计资产的差额'}/>
      <Metric icon={<Milestone/>} color="blue" label="预计实现年龄" value={achievedAge === null ? earliest : String(Math.floor(achievedAge/12))} unit={achievedAge === null ? earliest === '—' ? '岁' : '' : '岁'+(achievedAge%12 ? ' '+ achievedAge%12+' 个月' : '')} compact={achievedAge===null && earliest !== '—'} detail={result?.earliestMonth===null && !plan?.hasUnmodeledDebt ? '当前假设下，搜索上限 '+result.searchLimitAge+' 岁' : '按主情景找到的最早实现时间'}/>
    </div>
    <div className="dq-main-grid">
      <section className="dq-card dq-chart">
        <div className="dq-section-title"><div><h2>资产路径</h2><p>查看金融资产与工作选择权所需资本的变化。</p></div><span className="dq-heading-icon"><Route size={19}/></span></div>
        {result && plan ? <InteractiveChart key={plan.id+plan.baseYearMonth+plan.targetAge} plan={plan} result={result}/> : <><Legend/><EmptyChart issue={issue} go={() => navigate('plan')}/></>}
      </section>
      <MonthlyActions state={state} today={today} result={result} hasDebt={!!plan?.hasUnmodeledDebt} navigate={navigate}/>
    </div>
    {plan && results.length>0 && <ScenarioComparison plan={plan} results={results} navigate={navigate}/>}
    <section className="dq-card dq-balances"><div className="dq-section-title"><div><h2>资产余额</h2><p>{snapshot ? '最近确认日终余额 · '+snapshot.asOfDate : '确认第一份日终余额后，即可跟踪资产变化。'}</p></div><Wallet size={20}/></div>
      <div className="dq-balance-grid"><div><span>已确认金融资产</span><strong>{snapshot ? cash(snapshot.financialAssetsFen/100) : '—'}</strong></div>
        <div><span>按之后已记收支估算的金融资产</span><strong>{assets.estimatedFinancialAssetsFen!==null ? cash(assets.estimatedFinancialAssetsFen/100) : '—'}</strong></div></div>
      <p className="dq-graph-note"><Compass size={14}/> 估算基于确认日之后的已结算流水，尚未计入未更新的投资价格和漏记项目。</p>
    </section>
  </div>
}
