import { useId, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, Check, CheckCircle2, ChevronDown, CircleHelp, Flag, MapPin, RotateCcw, SlidersHorizontal, Wallet, Waypoints } from 'lucide-react'
import { project, type Projection } from '../domain/finance'
import { balance } from '../domain/ledger'
import { systemClock, yesterday } from '../domain/dates'
import { createId } from '../domain/id'
import { defaultScenarios, type PageProps, type Plan } from '../domain/types'
import { desiredFen, expenseCategories, housingOptions, lifestyleOptions, loadDraft, percentInput, planInputs, validateLife, type Draft } from './planDraft'
import './plan.css'

const stages = ['想要的生活', '当前情况', '查看方案']
const cities = ['北京', '上海', '广州', '深圳', '杭州', '成都', '南京', '武汉', '苏州', '重庆', '西安', '长沙']
const money = (amount: number) => amount.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
const capital = (amount: number | null) => amount === null ? '积累期已耗尽' : amount >= 10000 ? money(amount / 10000) + ' 万元' : money(amount) + ' 元'
const ageLabel = (months: number) => Math.floor(months / 12) + ' 岁' + (months % 12 ? ' ' + (months % 12) + ' 个月' : '')
const message = (error: unknown) => error instanceof Error ? error.message : '请检查输入后再试。'
type Change = <K extends keyof Draft>(key: K, value: Draft[K]) => void

interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> {
  label: string
  value: string
  change: (value: string) => void
  unit?: string
  hint?: string
}
function Field({ label, value, change, unit, hint, type = 'text', ...attrs }: FieldProps) {
  const id = useId()
  return <div className="pf-field">
    <label htmlFor={id}>{label}</label>
    <div className="pf-input">
      <input id={id} value={value} type={type} onChange={event => change(event.target.value)} aria-describedby={hint ? id + '-hint' : undefined} {...attrs} />
      {unit && <span aria-hidden="true">{unit}</span>}
    </div>
    {hint && <small id={id + '-hint'}>{hint}</small>}
  </div>
}

function Section({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return <section className="pf-section panel">
    <h2><span className="pf-section-icon">{icon}</span>{title}</h2>
    {children}
  </section>
}

function Assumptions({ draft, change }: { draft: Draft; change: Change }) {
  function reset() {
    change('horizon', '90')
    change('inflation', '2')
    const defaults = defaultScenarios()
    change('rates', defaults.map(s => ({ id: s.id, value: percentInput(s.nominalAnnual) })))
    change('selected', defaults[0].id)
  }
  return <details className="pf-assumptions panel">
    <summary><SlidersHorizontal size={17} /><strong>计算假设</strong><span>{draft.inflation || '—'}% 通胀 · 规划至 {draft.horizon || '—'} 岁</span><ChevronDown size={16} /></summary>
    <div className="pf-assumptions-body">
      <div className="pf-grid">
        <Field label="规划结束年龄" type="number" min="1" max="120" unit="岁" value={draft.horizon} change={v => change('horizon', v)} />
        <Field label="年通胀" type="number" step="any" unit="%" value={draft.inflation} change={v => change('inflation', v)} />
      </div>
      <div className="pf-rates">{draft.rates.map((s, i) => <Field key={s.id} label={`情景 ${i + 1} 名义年收益`} type="number" step="any" unit="%" value={s.value} change={v => change('rates', draft.rates.map(entry => entry.id === s.id ? { ...entry, value: v } : entry))} />)}</div>
      <p>按月演算，工作收入名义金额固定。支出和持续非工资收入的购买力保持不变。税费后组合收益适用于全部金融资产，含现金。</p>
      <p>目标资本覆盖至所选规划年龄，期末剩余目标为 0 元。固定收益情景仅供比较，实际回报会波动。</p>
      <button type="button" className="pf-quiet" onClick={reset}><RotateCcw size={14} />恢复默认假设</button>
    </div>
  </details>
}

function BudgetInputs({ draft, change }: { draft: Draft; change: Change }) {
  let total: number | null
  try { total = desiredFen(draft) / 100 } catch { total = null }
  return <div className="pf-budget">
    <div className="pf-budget-head"><strong>预算口径</strong>
      <div className="pf-switch" aria-label="预算口径">
        <button type="button" onClick={() => change('budgetMode', 'total')} aria-pressed={draft.budgetMode === 'total'}>填写总额</button>
        <button type="button" onClick={() => change('budgetMode', 'details')} aria-pressed={draft.budgetMode === 'details'}>按明细合计</button>
      </div>
    </div>
    {draft.budgetMode === 'total'
      ? <Field label="期望月生活预算" value={draft.desired} change={v => change('desired', v)} inputMode="decimal" unit="元 / 月" placeholder="填写每月总额" />
      : <><div className="pf-grid pf-detail-grid">{expenseCategories.map((name, i) => <Field key={name} label={name} value={draft.details[i]} unit="元 / 月" inputMode="decimal" placeholder="0" change={v => change('details', draft.details.map((old, j) => i === j ? v : old))} />)}</div>
        <div className="pf-total">期望月生活预算<strong>{total === null ? '待完善' : money(total) + ' 元 / 月'}</strong></div></>}
    <small>按今天的购买力填写。旅行等年度开销可除以 12，折算为月预算。</small>
  </div>
}

function LifeFields({ draft, change, today, reconfirm }: { draft: Draft; change: Change; today: string; reconfirm: boolean }) {
  const housingId = useId()
  const cityId = useId()
  const lifestyleId = useId()
  return <>
    <Section icon={<Flag size={19} />} title="生活目标">
      <div className="pf-grid">
        <Field label="出生年月" type="month" min="1800-01" max={today.slice(0, 7)} value={draft.birth} change={v => change('birth', v)} />
        <Field label="目标年龄" type="number" min="0" max="119" value={draft.age} change={v => change('age', v)} unit="岁" />
        <Field label="期望城市" list={cityId} maxLength={100} value={draft.city} change={v => change('city', v)} placeholder="选择或输入城市" />
        <datalist id={cityId}>{cities.map(city => <option key={city} value={city} />)}</datalist>
        <div className="pf-field"><label htmlFor={housingId}>住房情况</label><div className="pf-select"><select id={housingId} value={draft.housing} onChange={e => change('housing', e.target.value as Draft['housing'])}>
          <option value="">选择住房情况</option>{Object.entries(housingOptions).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select><ChevronDown size={15} /></div></div>
      </div>
      <fieldset className="pf-lifestyle"><legend>生活品质</legend><div>{lifestyleOptions.map(label => <label key={label}><input type="radio" name={lifestyleId} value={label} checked={draft.lifestyle === label} onChange={() => change('lifestyle', label)} /><span>{label}{draft.lifestyle === label && <Check size={15} />}</span></label>)}</div></fieldset>
      <small>城市和生活品质用于描述目标。请按自己的住房和消费情况确认预算。</small>
    </Section>
    <Section icon={<Wallet size={19} />} title="期望生活预算">
      {reconfirm && <p className="pf-notice"><CircleHelp size={16} />生活目标已调整，请核对下方预算，再确认继续。</p>}
      <BudgetInputs draft={draft} change={change} />
    </Section>
    <Assumptions draft={draft} change={change} />
  </>
}

function SituationFields({ draft, change, today, state, navigate }: Pick<PageProps, 'state' | 'today' | 'navigate'> & { draft: Draft; change: Change }) {
  const snapshot = balance(state, today).snapshot
  return <>
    <Section icon={<Wallet size={19} />} title="已确认资产">
      {snapshot ? <><div className="pf-confirmed">
        <div><small>金融资产</small><strong>{money(snapshot.financialAssetsFen / 100)} 元</strong></div>
        <div><small>其中可随时动用的现金</small><strong>{money(snapshot.liquidCashFen / 100)} 元</strong></div>
      </div><p className="pf-footnote">{snapshot.asOfDate} 日终已确认。<button className="pf-quiet" type="button" onClick={() => navigate('records')}>前往记录与复盘更新余额 <ArrowRight size={13} /></button></p></> : <>
        <Field label="资产确认日期" type="date" max={yesterday(today)} value={draft.asOf} change={v => change('asOf', v)} hint="截至该日期结束时的余额，应包含当天的全部收支。" />
        <div className="pf-grid">
          <Field label="金融资产" value={draft.assets} change={v => change('assets', v)} placeholder="现金及投资资产总额" inputMode="decimal" unit="元" />
          <Field label="可随时动用的现金" value={draft.cash} change={v => change('cash', v)} placeholder="金融资产中的现金" inputMode="decimal" unit="元" />
        </div><small>金融资产包括现金。自住房、未归属股权和待售物品不计入。</small>
      </>}
    </Section>
    <Section icon={<Waypoints size={19} />} title="当前收入与支出">
      <div className="pf-grid">
        <Field label="税后年工作收入" value={draft.income} change={v => change('income', v)} inputMode="decimal" unit="元 / 年" placeholder="含税后年终奖" />
        <Field label="当前月生活支出" value={draft.expense} change={v => change('expense', v)} inputMode="decimal" unit="元 / 月" placeholder="每月实际生活开销" />
      </div>
      <small>年工作收入除以 12 用于规划，工资与奖金仍按实际到账日记账。</small>
      <Field label="持续非工资月收入" value={draft.nonWork} change={v => change('nonWork', v)} inputMode="decimal" unit="元 / 月" hint="选填。仅含已存在且预计持续的税后收入，其名义金额随通胀变化。已计入组合回报的利息、分红，以及未来养老金、闲置出售请勿填入。" />
      <label className="pf-check"><input type="checkbox" checked={draft.debt} onChange={e => change('debt', e.target.checked)} /><span>我有尚未建模的贷款负债</span></label>
      {draft.debt && <small>你可以继续记账。长期达标判断需要补充负债模型。</small>}
    </Section>
  </>
}

function PreviewAside({ draft }: { draft: Draft }) {
  let amount: string
  try { const fen = desiredFen(draft); amount = fen > 0 ? money(fen / 100) + ' 元 / 月' : '待填写' } catch { amount = '待填写' }
  return <aside className="pf-aside panel">
    <span className="pf-aside-icon"><MapPin size={22} /></span><h2>我的目标</h2>
    <div className="pf-target-age">{draft.age || '—'} <small>岁</small></div>
    <p>希望拥有工作选择权</p>
    <dl><div><dt>期望城市</dt><dd>{draft.city || '待填写'}</dd></div>
      <div><dt>生活品质</dt><dd>{draft.lifestyle || '待选择'}</dd></div>
      <div><dt>期望预算</dt><dd>{amount}</dd></div>
      <div><dt>规划覆盖至</dt><dd>{draft.horizon || '—'} 岁</dd></div></dl>
  </aside>
}

function BudgetResult({ result }: { result: Projection }) {
  if (result.budgetStatus === 'immediate') return <p className="pf-result-note">目标就是本月。{result.targetMet ? '当前资产已覆盖所需资本。' : '当前资产尚有缺口，可调整目标年龄或预算。'}</p>
  if (result.budgetStatus === 'infeasible') return <p className="pf-result-note pf-warning">按此目标，即使当前生活支出降至 0 仍有缺口。{result.additionalMonthlyIncome !== null && result.additionalMonthlyIncome > 0 && `保持当前支出时，每月需增加约 ${money(result.additionalMonthlyIncome)} 元固定税后工作收入。`}</p>
  if (result.budgetStatus === 'depleted') return <p className="pf-result-note pf-warning">前期资金不足。预计在积累过程中耗尽，暂无法给出可执行的消费上限。</p>
  return <div className="pf-result-note">
    <div className="pf-budget-results">
      <div><span>月消费上限 · 今天购买力</span><strong>{money(result.expenseCap!)} 元</strong></div>
      <div><span>第一个预测月应结余 · 名义金额</span><strong>{money(result.nextNominalSaving!)} 元</strong></div>
    </div>
    <small>{result.usesPrincipal ? '这一消费上限会动用部分已有本金。' : '本月可参照消费上限安排支出。'}后续月份的名义结余会随通胀变化。</small>
  </div>
}

interface Comparison { id: string; rate: number; result: Projection }
function Results({ plan, comparisons, change }: { plan: Plan; comparisons: Comparison[]; change: Change }) {
  const main = comparisons.find(row => row.id === plan.selectedScenarioId)!
  const result = main.result
  return <>
    <Section icon={<Flag size={19} />} title="目标资金测算">
      <p className="pf-context">{plan.targetAge} 岁获得工作选择权，覆盖至 {plan.horizonAge} 岁 · 按 {plan.baseYearMonth} 购买力</p>
      <div className="pf-figures">
        <div><span>目标所需资本</span><strong>{capital(result.targetCapital)}</strong></div>
        <div><span>目标时预计资产</span><strong>{capital(result.targetAssets)}</strong></div>
        <div className={result.gap !== null && result.gap > 0 ? 'pf-gap' : ''}><span>目标资金缺口</span><strong>{capital(result.gap)}</strong></div>
      </div>
      {result.depletionMonth !== null && result.depletionMonth <= result.n &&
        <p className="pf-result-note pf-warning">按当前收入与支出，预计在 {ageLabel(result.currentAgeMonths + result.depletionMonth)} 资金耗尽。工作期资产路径在该月终止，目标月的资产和缺口无法继续估算。</p>}
      {result.drawdownDepletionMonth !== null && result.targetAssets !== null &&
        <p className="pf-result-note pf-warning">若在 {plan.targetAge} 岁停止工作，并维持期望预算，预计在 {ageLabel(result.currentAgeMonths + result.drawdownDepletionMonth)} 资金耗尽。</p>}
      {plan.hasUnmodeledDebt ? <p className="pf-result-note pf-warning">需补充负债模型。以上金额仅反映已建模的资产、收入与支出。</p> : <BudgetResult result={result} />}
    </Section>
    <Section icon={<Waypoints size={19} />} title="三种收益情景">
      <p className="pf-context">选择一项作为当前方案。三种情景的年通胀均为 {percentInput(plan.inflationAnnual)}%，规划至 {plan.horizonAge} 岁。</p>
      <div className="pf-comparison">{comparisons.map(({ id, rate, result: r }) => {
        const active = id === plan.selectedScenarioId
        const earliest = plan.hasUnmodeledDebt ? '需补充负债模型' : r.earliestMonth === null ? (r.currentAgeMonths > r.searchLimitAge * 12 ? '本月及目标月均未实现' : `搜索至 ${r.searchLimitAge} 岁未实现`) : ageLabel(r.currentAgeMonths + r.earliestMonth)
        return <button type="button" key={id} aria-pressed={active} aria-label={`${percentInput(rate)}% 情景`} className={active ? 'is-selected' : ''} onClick={() => change('selected', id)}>
          <span className="pf-scenario-top">名义年收益{active && <CheckCircle2 size={15} />}</span>
          <strong className="pf-rate">{percentInput(rate)}<small>%</small></strong>
          <span className="pf-scenario-detail">目标资金缺口<b>{capital(r.gap)}</b></span>
          <span className="pf-scenario-detail">预计实现年龄<b>{earliest}</b></span>
        </button>
      })}</div>
    </Section>
  </>
}

export default function PlanPage({ state, today, update, navigate }: PageProps) {
  const [loaded] = useState(() => loadDraft(state, today))
  const [draft, setDraft] = useState(loaded.draft)
  const [step, setStep] = useState(state.currentPlan && !loaded.warning ? 2 : 0)
  const [error, setError] = useState(loaded.warning)
  const [reconfirm, setReconfirm] = useState(false)
  const pageTitle = useRef<HTMLHeadingElement>(null)
  const [ids] = useState(() => ({ plan: createId(), snapshot: createId() }))
  const title = ['描述你的生活目标', '填写当前财务情况', '比较并保存方案'][step]

  const change: Change = (key, value) => {
    setDraft(previous => ({ ...previous, [key]: value }))
    if ((key === 'city' || key === 'lifestyle') && (draft.desired || draft.details.some(Boolean))) setReconfirm(true)
    setError('')
  }
  function go(next: number) {
    setStep(next)
    setError('')
    requestAnimationFrame(() => { pageTitle.current?.focus({ preventScroll: true }); pageTitle.current?.scrollIntoView({ block: 'start' }) })
  }
  function advance() {
    try {
      validateLife(draft, today)
      if (step === 0) { setReconfirm(false); go(1); return }
      const { plan, assetsFen } = planInputs(state, draft, today, ids, today)
      plan.nominalReturnScenarios.forEach(s => project(plan, assetsFen, s.id))
      go(2)
    } catch (err) { setError(message(err)) }
  }
  function restore() {
    const restored = loadDraft(state, today)
    setDraft(restored.draft)
    setReconfirm(false)
    go(restored.warning ? 0 : 2)
    setError(restored.warning)
  }
  function save(resetBaseline = false) {
    if (resetBaseline && !window.confirm('重设基准会替换原方案的比较起点。将使用本次参数和当前估算资产，历史流水与已确认余额会保留。确认重设？')) return
    try {
      const timestamp = systemClock.now().toISOString()
      const ok = update(current => {
        const { plan, snapshots, assetsFen } = planInputs(current, draft, today, ids, timestamp)
        plan.nominalReturnScenarios.forEach(s => project(plan, assetsFen, s.id))
        const baselinePlan = !current.baselinePlan || resetBaseline
          ? { plan: structuredClone(plan), openingAssetsFen: assetsFen, asOfDate: today }
          : current.baselinePlan
        return { ...current, profile: { birthYearMonth: plan.birthYearMonth }, snapshots, currentPlan: plan, baselinePlan }
      })
      if (ok) { setReconfirm(false); setError(''); navigate('dashboard') }
    } catch (err) { setError(message(err)) }
  }
  let preview: { plan: Plan; comparisons: Comparison[] } | null = null
  let previewError = ''
  if (step === 2) {
    try {
      const { plan, assetsFen } = planInputs(state, draft, today, ids, today)
      preview = { plan, comparisons: plan.nominalReturnScenarios.map(s => ({ id: s.id, rate: s.nominalAnnual, result: project(plan, assetsFen, s.id) })) }
    } catch (err) { previewError = message(err) }
  }
  const reviewDesired = (() => { if (draft.budgetMode === 'total') return draft.desired
    try { return String(desiredFen(draft) / 100) } catch { return '' } })()

  return <div className="plan-page">
    <header className="pf-heading"><div><h1 tabIndex={-1} ref={pageTitle}>目标与方案</h1><p>从想要的生活出发，算清获得工作选择权需要的资金。</p></div>
      {state.currentPlan && <button type="button" className="btn secondary pf-restore" onClick={restore}><RotateCcw size={15} />恢复已保存方案</button>}</header>
    <ol className="pf-steps" aria-label="方案填写进度">
      {stages.map((name, i) => <li key={name} className={i === step ? 'is-current' : i < step ? 'is-done' : ''} aria-current={i === step ? 'step' : undefined}>
        <button disabled={i >= step} onClick={() => go(i)}><span>{i < step ? <Check size={14} /> : i + 1}</span><b>{name}</b></button>
      </li>)}
    </ol>
    <div className="pf-layout">
      <form className="pf-main" noValidate onSubmit={e => { e.preventDefault(); if (step < 2) advance(); else save() }} aria-label={title}>
        {step === 0 && <LifeFields draft={draft} change={change} today={today} reconfirm={reconfirm} />}
        {step === 1 && <SituationFields draft={draft} change={change} today={today} state={state} navigate={navigate} />}
        {step === 2 && <>
          {preview && <Results plan={preview.plan} comparisons={preview.comparisons} change={change} />}
          {previewError && <p className="pf-error" role="alert">{previewError}</p>}
          <Section icon={<SlidersHorizontal size={19} />} title="调整方案参数">
            <div className="pf-grid">
              <Field label="目标年龄" type="number" min="0" max="119" unit="岁" value={draft.age} change={v => change('age', v)} />
              <Field label="期望月生活预算" unit="元 / 月" inputMode="decimal" value={reviewDesired} change={v => { change('desired', v); change('budgetMode', 'total') }} />
              <Field label="当前月生活支出" unit="元 / 月" inputMode="decimal" value={draft.expense} change={v => change('expense', v)} />
              <Field label="税后年工作收入" unit="元 / 年" inputMode="decimal" value={draft.income} change={v => change('income', v)} />
            </div>
            {draft.budgetMode === 'details' && <small>当前取六类明细合计。在这里直接修改期望预算将切换为总额口径。</small>}
          </Section>
          <Assumptions draft={draft} change={change} />
        </>}
        {error && <p role="alert" className="pf-error">{error}</p>}
        <div className="pf-actions">
          {step > 0 && <button className="btn secondary" type="button" onClick={() => go(step - 1)}><ArrowLeft size={16} />上一步</button>}
          <button type="submit" className="btn primary" disabled={step === 2 && !preview}>{step === 0 ? '确认预算并继续' : step === 1 ? '生成方案' : '保存为当前方案'}<ArrowRight size={16} /></button>
        </div>
        {step === 2 && (state.baselinePlan ? <div className="pf-baseline"><span>当前比较基准建立于 {state.baselinePlan.asOfDate}。保存参数后仍可与原路径复盘。</span>
          <button type="button" className="pf-quiet" disabled={!preview} onClick={() => save(true)}>保存并重设基准</button></div> : <small className="pf-baseline">首次保存会以本次参数和期初金融资产建立月度复盘基准。</small>)}
      </form>
      <PreviewAside draft={draft} />
    </div>
  </div>
}
