import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { ArrowDownLeft, ArrowLeftRight, ArrowRight, ArrowUpRight, Banknote, BookOpen, CalendarDays, Check, CircleDollarSign, ClipboardCheck, Landmark, NotebookPen, Package, Pencil, Plus, Receipt, Trash2, Wallet, X } from 'lucide-react'
import type { AppState, AssetSnapshot, Kind, PageProps, Status, Transaction } from '../domain/types'
import { isDate, isMonth, shiftDate, systemClock, yesterday } from '../domain/dates'
import { balance, isRealized, monthSummary, reconcile, removeTransaction, saleDifference } from '../domain/ledger'
import { baselineNominalAssets } from '../domain/finance'
import { createId } from '../domain/id'
import './records.css'

const kindName: Record<Kind, string> = { income: '收入', expense: '支出', resale: '闲置出售', transfer: '内部转账' }
const kindIcon = { income: ArrowDownLeft, expense: ArrowUpRight, resale: Package, transfer: ArrowLeftRight }
const categories: Record<Kind, string[]> = {
  income: ['工资', '奖金', '持续副业', '其他收入'],
  expense: ['餐饮', '住房', '交通', '健康', '兴趣旅行', '出售费用', '其他支出'],
  resale: ['闲置出售'], transfer: ['账户互转', '平台提现'],
}
const formatter = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const yuan = (fen: number) => '¥' + formatter.format(fen / 100)
const signed = (fen: number) => (fen > 0 ? '+' : fen < 0 ? '−' : '') + yuan(Math.abs(fen))
const statusName = (status: Status, kind: Kind) => {
  if (status === 'cancelled') return '已取消'
  if (kind === 'expense') return status === 'settled' ? '已支付' : '待支付'
  return status === 'settled' ? '已到账' : '待到账'
}
const moneyInput = (fen?: number | null) => fen == null ? '' : String(fen / 100)
function readFen(raw: string, zero = false) {
  if (!/^\d+(?:\.\d{1,2})?$/.test(raw.trim())) throw new Error('请输入有效的人民币金额，最多保留两位小数。')
  const [integer, fractional = ''] = raw.trim().split('.')
  const value = Number(integer + fractional.padEnd(2, '0'))
  if (!Number.isSafeInteger(value) || value < (zero ? 0 : 1)) throw new Error(zero ? '金额应为可记录的非负数。' : '流水金额必须大于 0。')
  return value
}

function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const el = dialog.current
    el?.showModal()
    return () => el?.close()
  }, [])
  return <dialog ref={dialog} aria-labelledby={titleId} className="rec-dialog" onCancel={close}
    onClick={e => { if (e.target === e.currentTarget) close() }}>
    <div className="rec-dialog-inner">
      <div className="rec-dialog-head"><h2 id={titleId}>{title}</h2><button type="button" className="rec-icon" aria-label="关闭" onClick={close}><X size={20}/></button></div>
      {children}
    </div>
  </dialog>
}

type TransactionEditor = { type: 'entry'; row?: Transaction; related?: Transaction }
type SnapshotEditor = { type: 'snapshot'; row?: AssetSnapshot }
type Editor = TransactionEditor | SnapshotEditor | { type: 'delete'; row: Transaction }
type EditorProps = Pick<PageProps, 'state' | 'today' | 'update'> & { close: () => void; saved: (day: string) => void }

function EntryForm({ state, today, update, editor, close, saved }: EditorProps & { editor: TransactionEditor }) {
  const { row, related } = editor
  const [kind, setKind] = useState<Kind>(row?.kind ?? 'expense')
  const [category, setCategory] = useState(row?.category ?? (related ? '出售费用' : categories.expense[0]))
  const [date, setDate] = useState(row?.occurredOn ?? today)
  const [amount, setAmount] = useState(moneyInput(row?.amountFen))
  const [status, setStatus] = useState<Status>(row?.status ?? 'settled')
  const [note, setNote] = useState(row?.note ?? '')
  const [itemName, setItemName] = useState(row?.itemName ?? '')
  const [platform, setPlatform] = useState(row?.platform ?? '闲鱼')
  const [cost, setCost] = useState(moneyInput(row?.originalCostFen))
  const [error, setError] = useState('')
  const linked = related ?? state.transactions.find(t => t.id === row?.relatedResaleId)
  const hasLinkedExpenses = row?.kind === 'resale' && state.transactions.some(t => t.relatedResaleId === row.id)
  function submit(event: FormEvent) {
    event.preventDefault()
    try {
      if (!isDate(date)) throw new Error('请选择有效的流水日期。')
      if (kind === 'resale' && !itemName.trim()) throw new Error('请填写出售物品名称。')
      const now = systemClock.now().toISOString()
      const entry: Transaction = {
        id: row?.id ?? createId(), kind, occurredOn: date, category,
        amountFen: readFen(amount), status, note: note.trim(), createdAt: row?.createdAt ?? now, updatedAt: now,
        ...(kind === 'resale' ? { platform, itemName: itemName.trim(), originalCostFen: cost.trim() ? readFen(cost, true) : null } : {}),
        ...(linked ? { relatedResaleId: linked.id } : {}),
      }
      const ok = update(s => ({ ...s, transactions: row ? s.transactions.map(t => t.id === row.id ? entry : t) : [...s.transactions, entry] }))
      if (ok) saved(date)
      else setError('记录未能保存，请检查数据和浏览器存储后重试。')
    } catch (err) { setError(err instanceof Error ? err.message : '无法保存这条记录。') }
  }
  return <Modal title={row ? '编辑记录' : linked ? '登记相关费用' : '记一笔'} close={close}>
    <form onSubmit={submit}>
      {linked && <p className="rec-callout">关联出售 · {linked.itemName}。费用按实际支付日计入支出。</p>}
      <div className="rec-form-grid">
        <label className="field">类型<select aria-label="类型" value={kind} disabled={!!linked || hasLinkedExpenses} onChange={e => { const k = e.target.value as Kind; setKind(k); setCategory(categories[k][0]) }}>
          {(Object.keys(kindName) as Kind[]).map(k => <option value={k} key={k}>{kindName[k]}</option>)}
        </select></label>
        <label className="field">日期<input type="date" required min="1800-01-01" max="2199-12-31" value={date} onChange={e => setDate(e.target.value)}/></label>
        {kind === 'resale' && <>
          <label className="field">物品名称<input maxLength={120} required value={itemName} onChange={e => setItemName(e.target.value)} placeholder="例如，闲置相机"/></label>
          <label className="field">出售平台<select aria-label="出售平台" value={platform} onChange={e => setPlatform(e.target.value)}>{Array.from(new Set([platform, '闲鱼', '藏宝阁', '其他'])).map(p => <option key={p}>{p}</option>)}</select></label>
        </>}
        <label className="field">{kind === 'resale' ? '净到账金额（元）' : '金额（元）'}<input type="text" inputMode="decimal" value={amount} required onChange={e => setAmount(e.target.value)} placeholder="0.00"/></label>
        <label className="field">状态<select aria-label="状态" value={status} onChange={e => setStatus(e.target.value as Status)}>
          {(['settled', 'pending', 'cancelled'] as Status[]).map(s => <option key={s} value={s}>{statusName(s, kind)}</option>)}
        </select></label>
        {kind === 'resale'
          ? <label className="field rec-span">原购入成本（元，选填）<input inputMode="decimal" value={cost} onChange={e => setCost(e.target.value)} placeholder="未知时留空，成本为零可填 0"/></label>
          : <label className="field rec-span">类别<select aria-label="类别" value={category} disabled={!!linked} onChange={e => setCategory(e.target.value)}>
            {Array.from(new Set([...categories[kind], category])).map(c => <option key={c}>{c}</option>)}
          </select></label>}
        <label className="field rec-span">备注（选填）<textarea rows={2} maxLength={500} value={note} onChange={e => setNote(e.target.value)}/></label>
      </div>
      {kind === 'transfer' && <p className="rec-help">自己的账户之间划转，包含平台提现，计入净流水的金额为 0。</p>}
      {kind === 'resale' && <p className="rec-help">填写平台扣费后的可支配净款。另付邮费可在保存后登记相关费用。</p>}
      {hasLinkedExpenses && <p className="rec-help">这笔出售已关联费用。如需更换类型，可先删除出售，再重新记账。</p>}
      {(date > today || status === 'pending') && <p className="rec-help">该记录保留在待办中，到达流水日期且状态已结算后计入汇总。</p>}
      {error && <p role="alert" className="rec-error">{error}</p>}
      <div className="rec-dialog-foot"><button className="btn secondary" type="button" onClick={close}>取消</button><button className="btn primary" type="submit">保存记录</button></div>
    </form>
  </Modal>
}

function SnapshotForm({ state, today, update, editor, close, saved }: EditorProps & { editor: SnapshotEditor }) {
  const row = editor.row
  const [date, setDate] = useState(row?.asOfDate ?? yesterday(today))
  const [assets, setAssets] = useState(moneyInput(row?.financialAssetsFen))
  const [cash, setCash] = useState(moneyInput(row?.liquidCashFen))
  const [note, setNote] = useState(row?.note ?? '')
  const [error, setError] = useState('')
  function submit(event: FormEvent) {
    event.preventDefault()
    try {
      if (!isDate(date) || date >= today) throw new Error('请选择昨日或更早的日终日期。')
      if (state.snapshots.some(s => s.asOfDate === date && s.id !== row?.id)) throw new Error('这一天已有快照，请从资产复盘中编辑对应快照。')
      const a = readFen(assets, true), c = readFen(cash, true)
      if (c > a) throw new Error('现金已包含在金融资产中，不能高于金融资产。')
      const now = systemClock.now().toISOString()
      const snapshot: AssetSnapshot = {
        id: row?.id ?? createId(), asOfDate: date, financialAssetsFen: a, liquidCashFen: c,
        note: note.trim(), createdAt: row?.createdAt ?? now, updatedAt: now,
      }
      const ok = update(s => ({ ...s, snapshots: row ? s.snapshots.map(t => t.id === row.id ? snapshot : t) : [...s.snapshots, snapshot] }))
      if (ok) saved(date)
      else setError('快照未能保存，请检查余额与浏览器存储后重试。')
    } catch (err) { setError(err instanceof Error ? err.message : '无法保存资产快照。') }
  }
  return <Modal title={row ? '编辑资产快照' : '确认资产'} close={close}>
    <p className="rec-help rec-intro">填写当日结束时的余额，其中已包含当天全部收支。</p>
    <form onSubmit={submit}><div className="rec-form-grid">
      <label className="field rec-span">快照日期<input required type="date" min="1800-01-01" max={yesterday(today)} value={date} onChange={e => setDate(e.target.value)}/></label>
      <label className="field">金融资产（元）<input required inputMode="decimal" value={assets} onChange={e => setAssets(e.target.value)} placeholder="0.00"/></label>
      <label className="field">其中可动用现金（元）<input required inputMode="decimal" value={cash} onChange={e => setCash(e.target.value)} placeholder="0.00"/></label>
      <label className="field rec-span">备注（选填）<textarea rows={2} maxLength={500} value={note} onChange={e => setNote(e.target.value)}/></label>
    </div>
    {error && <p role="alert" className="rec-error">{error}</p>}
    <div className="rec-dialog-foot"><button className="btn secondary" type="button" onClick={close}>取消</button><button className="btn primary" type="submit">保存快照</button></div></form>
  </Modal>
}

function CompleteDays({ state, today, update, month }: Pick<PageProps, 'state' | 'today' | 'update'> & { month: string }) {
  const summary = monthSummary(state, today, month)
  const lastDay = shiftDate(month + '-01', 32).slice(0,7) + '-01'
  const maxDate = month === today.slice(0,7) ? today : shiftDate(lastDay, -1)
  const [date, setDate] = useState(maxDate)
  const marked = state.completedDates.includes(date)
  function toggle() {
    if (!isDate(date) || date > today || date.slice(0, 7) !== month) return
    update(s => ({ ...s, completedDates: s.completedDates.includes(date) ? s.completedDates.filter(d => d !== date) : [...s.completedDates, date] }))
  }
  return <section className="panel rec-block rec-complete">
    <h2><ClipboardCheck size={19}/>记录完整度</h2>
    <div className="rec-completion-line"><b>{summary.completedDays} <small>/ {summary.elapsedDays} 天</small></b><span>已完成 / 可记账</span></div>
    <progress aria-label="本月记录完整度" value={summary.completedDays} max={Math.max(1,summary.elapsedDays)}/>
    <dl className="rec-dl"><div><dt>已完成日的日均支出</dt><dd>{summary.averageDailyExpenseFen === null ? '待补充' : yuan(summary.averageDailyExpenseFen)}</dd></div></dl>
    <p className="rec-help">只统计已完成日期，当天零支出也可以标记完成。</p>
    {summary.elapsedDays > 0 && <div className="rec-completion-controls">
      <label className="field">记账日期<input type="date" min={month + '-01'} max={maxDate} value={date} onChange={e => setDate(e.target.value)}/></label>
      <button className={'btn ' + (marked ? 'secondary' : 'primary')} disabled={!isDate(date) || date < month+'-01' || date > maxDate} onClick={toggle}>{marked ? '撤销完成标记' : <><Check size={15}/>标为记录完成</>}</button>
    </div>}
  </section>
}

function SnapshotReview({ state, today, edit, navigate }: Pick<PageProps, 'state' | 'today' | 'navigate'> & { edit: (s: AssetSnapshot) => void }) {
  const [limit, setLimit] = useState(12)
  const { snapshot, estimatedFinancialAssetsFen } = balance(state, today)
  const pairs = new Map(reconcile(state, today).map(pair => [pair.current.id, pair]))
  const snapshots = [...state.snapshots].sort((a, b) => b.asOfDate.localeCompare(a.asOfDate))
  const base = state.baselinePlan
  return <div className="rec-review">
    <div className="panel rec-block">
      <div className="rec-section-head"><h2><Landmark size={19}/>资产余额</h2><span className="rec-meta">{snapshot ? '确认于 ' + snapshot.asOfDate : '尚无快照'}</span></div>
      <div className="rec-asset-values">
        <div><span>已确认金融资产</span><strong>{snapshot ? yuan(snapshot.financialAssetsFen) : '—'}</strong></div>
        <div><span>其中可动用现金</span><strong>{snapshot ? yuan(snapshot.liquidCashFen) : '—'}</strong></div>
        <div><span>按后续流水估算的金融资产</span><strong>{estimatedFinancialAssetsFen !== null ? yuan(estimatedFinancialAssetsFen) : '—'}</strong></div>
      </div><p className="rec-help">估算余额从最近日终快照加上之后的净流水，未包含未更新的投资价格或漏记项目。</p>
    </div>
    <div className="panel rec-block">
      <div className="rec-section-head"><h2><BookOpen size={19}/>快照与对账</h2><span className="rec-meta">{snapshots.length} 份快照</span></div>
      {snapshots.length === 0 && <div className="rec-empty"><Landmark/><p>尚无资产快照</p><span>使用「确认资产」记录金融资产和可动用现金。</span></div>}
      {snapshots.slice(0,limit).map(s => {
        const pair = pairs.get(s.id)
        const monthly = s.asOfDate.slice(0,7)
        const monthEnd = shiftDate(s.asOfDate, 1).slice(0,7) !== monthly
        let expected: number | null = null
        if (base && s.asOfDate >= base.asOfDate) {
          try { expected = baselineNominalAssets(base.plan, base.openingAssetsFen, monthly) } catch { /* Historical baseline can be outside its projection horizon. */ }
        }
        return <article className="rec-snapshot" key={s.id}>
          <div className="rec-section-head"><h3>{s.asOfDate} <small>日终</small></h3><button className="rec-link" onClick={() => edit(s)} aria-label={'编辑 '+s.asOfDate+' 快照'}><Pencil size={14}/>编辑快照</button></div>
          <dl className="rec-dl rec-snapshot-values">
            <div><dt>确认金融资产</dt><dd>{yuan(s.financialAssetsFen)}</dd></div>
            <div><dt>可动用现金</dt><dd>{yuan(s.liquidCashFen)}</dd></div>
            {pair && <>
              <div><dt>较上次实际资产变化</dt><dd>{signed(pair.actualAssetChangeFen)}</dd></div>
              <div><dt>区间已知净流水</dt><dd>{signed(pair.knownNetFlowFen)}</dd></div>
              <div><dt>未归因资产变动</dt><dd>{signed(pair.unattributedChangeFen)}</dd></div>
            </>}
            {expected !== null && <>
              <div><dt>{monthly === base?.plan.baseYearMonth ? '原方案期初资产' : '原方案月末预计资产'}</dt><dd>{yuan(expected * 100)}</dd></div>
              {(monthEnd || s.asOfDate === base?.asOfDate) && <div><dt>较原方案偏差（名义金额）</dt><dd>{signed(s.financialAssetsFen - expected * 100)}</dd></div>}
            </>}
          </dl>
          {pair ? <p className="rec-help">对账区间为 {shiftDate(pair.previous.asOfDate, 1)} 至 {s.asOfDate}。未归因金额可能来自价格变化或漏记。</p>
            : <p className="rec-help">这是最早的快照，确认下一份余额后即可对账。</p>}
          {base && s.asOfDate >= base.asOfDate && <p className="rec-help">{expected === null ? '该日期超出原方案有效路径。' : monthEnd || s.asOfDate === base.asOfDate ? '原方案与实际资产均为该时点名义金额。' : '原方案按月预测。非月末快照显示当月方案参考值，月末快照可比较偏差。'}</p>}
          {s.note && <p className="rec-user-text">{s.note}</p>}
        </article>
      })}
      {snapshots.length > limit && <button className="btn secondary rec-more" onClick={() => setLimit(limit + 12)}>查看较早快照（剩余 {snapshots.length - limit} 份）</button>}
    </div>
    <div className="panel rec-block rec-adjust"><div><h2>校准当前方案</h2><p className="rec-help">根据复盘结果，重新确认收入假设与生活预算。</p></div><button className="btn secondary" onClick={() => navigate('plan')}>调整方案<ArrowRight size={15}/></button></div>
  </div>
}

export default function RecordsPage({ state, today, update, navigate }: PageProps) {
  const [month, setMonth] = useState(today.slice(0,7))
  const [view, setView] = useState<'ledger' | 'assets'>('ledger')
  const [filter, setFilter] = useState<'all'|'todos'>('all')
  const [editor, setEditor] = useState<Editor | null>(null)
  const [message, setMessage] = useState('')
  const [deleteError, setDeleteError] = useState('')
  const summary = monthSummary(state, today, month)
  const plannedWork = state.currentPlan?.annualWorkIncomeAfterTaxFen
  const todos = state.transactions.filter(t => t.status !== 'cancelled' && !isRealized(t, today))
  const rows = (filter === 'todos' ? todos : state.transactions.filter(t => t.occurredOn.startsWith(month)))
    .sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || b.createdAt.localeCompare(a.createdAt))
  const [limit, setLimit] = useState(20)
  function selectMonth(value: string) {
    if (isMonth(value)) { setMonth(value); setLimit(20); setFilter('all') }
  }
  function saved(day: string) {
    setMessage(editor?.type === 'snapshot' ? '资产快照已保存。' : '流水记录已保存。')
    setView(editor?.type === 'snapshot' ? 'assets' : 'ledger')
    setEditor(null)
    selectMonth(day.slice(0,7))
  }
  function remove(row: Transaction) {
    const now = systemClock.now().toISOString()
    if (update(s => removeTransaction(s, row.id, now))) {
      setEditor(null)
      setMessage(row.kind === 'resale' ? '出售记录已删除，关联费用已保留为普通支出。' : '记录已删除。')
    } else {
      setDeleteError('删除未能保存，请检查浏览器存储后重试。')
    }
  }
  const hasRelated = editor?.type === 'delete' && state.transactions.some(t => t.relatedResaleId === editor.row.id)
  const open = (next: Editor) => { setMessage(''); setDeleteError(''); setEditor(next) }
  const editorProps = { state, today, update, close: () => setEditor(null), saved }
  return <div className="records-page">
    <header className="rec-page-head"><div><h1>记录与复盘</h1><p>记下每一笔收支，用真实余额回看计划进度。</p></div>
      <div className="rec-actions">
        <button className="btn secondary" onClick={() => open({ type: 'snapshot' })}><Landmark size={16}/>确认资产</button>
        <button className="btn primary" onClick={() => open({ type: 'entry' })}><Plus size={17}/>记一笔</button>
      </div>
    </header>
    <div className="rec-toolbar"><div className="rec-tabs" aria-label="记录视图">
      <button aria-pressed={view === 'ledger'} onClick={() => setView('ledger')}><Receipt size={16}/>日常流水</button>
      <button aria-pressed={view === 'assets'} onClick={() => setView('assets')}><Landmark size={16}/>资产复盘</button>
    </div>
      {view === 'ledger' && <label className="rec-month"><CalendarDays size={15}/><input type="month" aria-label="查看月份" min="1800-01" max="2199-12" value={month} onChange={e => selectMonth(e.target.value)}/></label>}
    </div>
    {message && <div role="status" className="rec-success"><Check size={15}/>{message}<button aria-label="关闭提示" onClick={() => setMessage('')}><X size={14}/></button></div>}
    {view === 'assets' ? <SnapshotReview state={state} today={today} navigate={navigate} edit={row => open({ type:'snapshot', row })}/> :
      <>
        <section className="rec-top-metrics" aria-label="月度收支汇总">
          {([
            ['资金净增加', signed(summary.netCashAdditionFen), Wallet, 'net'],
            ['已记收入', yuan(summary.incomeFen), ArrowDownLeft, 'income'],
            ['已记支出', yuan(summary.expenseFen), ArrowUpRight, 'expense'],
            ['闲置回款', yuan(summary.resaleReceiptsFen), Package, 'resale'],
          ] as const).map(([name, value, Icon, tone]) => <div className={'panel rec-metric rec-metric-' + tone} key={name}>
              <div><span>{name}</span><Icon size={16}/></div><strong>{value}</strong>
          </div>)}
        </section>
        <div className="rec-columns">
          <section className="panel rec-block rec-ledger">
            <div className="rec-section-head"><h2><NotebookPen size={19}/>流水明细</h2>
              <select className="rec-filter" aria-label="流水筛选" value={filter} onChange={e => { setFilter(e.target.value as typeof filter); setLimit(20) }}>
                <option value="all">本月全部</option><option value="todos">全部待办（{todos.length}）</option>
              </select>
            </div>
            {!rows.length && <div className="rec-empty"><div className="rec-empty-icon"><Receipt size={25}/></div>
              <p>{filter === 'todos' ? '没有待处理流水' : '本月还没有流水'}</p>
              <span>{filter === 'todos' ? '待结算和未来日期的记录会显示在这里。' : '点击「记一笔」，记录收入、支出或闲置回款。'}</span>
            </div>}
            {rows.slice(0,limit).map(t => {
              const Icon = kindIcon[t.kind]
              const title = t.itemName || t.category
              const resale = t.relatedResaleId ? state.transactions.find(r => r.id === t.relatedResaleId) : null
              const difference = t.kind === 'resale' ? saleDifference(state, t.id, today) : null
              const realized = isRealized(t, today)
              const direction = t.kind === 'expense' ? '−' : t.kind === 'transfer' ? '' : '+'
              return <article className="rec-row" key={t.id}>
                <div className={'rec-kind-icon rec-tone-' + t.kind}><Icon size={17}/></div>
                <div className="rec-row-content">
                  <div className="rec-row-main"><div><h3>{title}</h3><span className="rec-meta">{t.occurredOn} · {kindName[t.kind]}{t.platform ? ' · ' + t.platform : ''}</span></div>
                    <div className={'rec-row-amount ' + (realized ? 'rec-value-' + t.kind : 'rec-unsettled')}>
                      <strong>{direction}{yuan(t.amountFen)}</strong><span>{t.status !== 'cancelled' && t.occurredOn > today ? '未来待办 · ' : ''}{statusName(t.status, t.kind)}{t.kind === 'transfer' ? ' · 净额 ¥0' : ''}</span>
                    </div>
                  </div>
                  {t.note && <p className="rec-user-text">{t.note}</p>}
                  {resale && <p className="rec-help">关联物品 · {resale.itemName}</p>}
                  {difference !== null && <p className="rec-help">历史买卖差额 {signed(difference)}</p>}
                  <div className="rec-row-actions">
                    {t.kind === 'resale' && <button className="rec-link rec-fee" onClick={() => open({ type: 'entry', related: t })}><Plus size={13}/>登记相关费用</button>}
                    <button className="rec-link" aria-label={'编辑 ' + title} onClick={() => open({type: 'entry', row:t})}><Pencil size={13}/>编辑</button>
                    <button className="rec-link" aria-label={'删除 ' + title} onClick={() => open({type:'delete', row:t})}><Trash2 size={13}/>删除</button>
                  </div>
                </div>
              </article>
            })}
            {rows.length > limit && <button className="btn secondary rec-more" onClick={() => setLimit(limit + 20)}>查看更多流水（剩余 {rows.length - limit} 笔）</button>}
          </section>
          <aside className="rec-side">
            <CompleteDays key={month} state={state} today={today} update={update} month={month}/>
            <section className="panel rec-block">
              <h2><CircleDollarSign size={19}/>本月收支复盘</h2>
              <dl className="rec-dl">
                <div><dt>日常结余</dt><dd>{signed(summary.ordinarySurplusFen)}</dd></div>
                <div><dt>闲置回款</dt><dd>{yuan(summary.resaleReceiptsFen)}</dd></div>
                <div className="rec-total"><dt>资金净增加</dt><dd>{signed(summary.netCashAdditionFen)}</dd></div>
              </dl>
              <p className="rec-help">日常结余为已记收入减支出。加上闲置回款，即为资金净增加。</p>
              {plannedWork != null && <div className="rec-plan-work"><Banknote size={16}/><div>方案月均工作收入 <strong>{yuan(plannedWork / 12)}</strong><small>税后年工作收入按 12 个月平滑，流水按实际日期到账。</small></div></div>}
              {summary.completedDays < summary.elapsedDays && <p className="rec-help">部分日期未标记完成，收支归因与日均支出仅供当前记录参考。</p>}
            </section>
          </aside>
        </div>
      </>}
    {editor?.type === 'entry' && <EntryForm {...editorProps} editor={editor}/>}
    {editor?.type === 'snapshot' && <SnapshotForm {...editorProps} editor={editor}/>}
    {editor?.type === 'delete' && <Modal title="删除这条记录？" close={editorProps.close}>
      <p>将删除 {editor.row.occurredOn} 的「{editor.row.itemName || editor.row.category}」{yuan(editor.row.amountFen)}，收支汇总将随之更新。</p>
      {hasRelated && <p className="rec-callout">关联费用会解除关联并保留为普通支出。</p>}
      {deleteError && <p role="alert" className="rec-error">{deleteError}</p>}
      <div className="rec-dialog-foot"><button className="btn secondary" onClick={editorProps.close}>取消</button><button className="btn rec-danger" onClick={() => remove(editor.row)}>确认删除</button></div>
    </Modal>}
  </div>
}
