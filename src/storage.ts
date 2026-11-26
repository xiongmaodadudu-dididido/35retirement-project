import { isDate, isMonth, monthIndex, systemClock, type Clock } from './domain/dates'
import type { AppState, Mode, Plan } from './domain/types'
import { project } from './domain/finance'

export const MAX_BACKUP_BYTES = 4 * 1024 * 1024
// 保存时预留完整导出的 UTC 时间戳；四位年份的 toISOString() 长度恒定。
const EXPORT_TIMESTAMP_BYTES = ',"exportedAt":"2000-01-01T00:00:00.000Z"'.length

export function emptyState(): AppState {
  return { schemaVersion: 1, profile: null, currentPlan: null, baselinePlan: null, snapshots: [], transactions: [], completedDates: [], settings: {} }
}

function requireValue(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function entries(value: unknown, label: string): unknown[] {
  requireValue(Array.isArray(value), label + '必须是列表。')
  return value
}
function string(value: unknown, max: number, required = true): value is string {
  return typeof value === 'string' && value.length <= max && (!required || value.trim().length > 0)
}
function option(value: unknown, choices: readonly string[]): boolean {
  return typeof value === 'string' && choices.includes(value)
}
function fen(value: unknown, min = 0): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min
}
function rate(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > -1
}
function stamp(value: unknown): value is string {
  return typeof value === 'string' && isDate(value.slice(0, 10))
    && /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value)
    && Number.isFinite(Date.parse(value))
}
function unique(set: Set<string>, value: string, label: string) {
  requireValue(!set.has(value), label + '重复。')
  set.add(value)
}
function planFields(v: unknown, today: string): asserts v is Plan {
  requireValue(object(v) && string(v.id, 128) && v.modelVersion === 1 && stamp(v.updatedAt), '方案标识、模型版本或更新时间无效。')
  requireValue(isMonth(v.baseYearMonth) && v.baseYearMonth <= today.slice(0, 7), '方案基准月无效。')
  requireValue(isMonth(v.birthYearMonth) && v.birthYearMonth <= v.baseYearMonth, '方案出生年月无效。')
  requireValue(fen(v.targetAge) && fen(v.horizonAge) && v.horizonAge <= 120 && v.targetAge < v.horizonAge, '请检查目标与规划结束年龄。')
  requireValue(monthIndex(v.birthYearMonth) + v.targetAge * 12 >= monthIndex(v.baseYearMonth), '目标月份早于保存方案的基准月。')
  requireValue(string(v.city, 100) && option(v.housingStatus, ['owned', 'rent', 'other'])
    && option(v.lifestyleLabel, ['基本', '舒适', '宽裕']), '方案城市、住房或生活品质无效。')
  requireValue(fen(v.currentMonthlyExpenseFen) && fen(v.desiredMonthlyExpenseFen, 1) && fen(v.annualWorkIncomeAfterTaxFen)
    && fen(v.recurringNonWorkMonthlyIncomeFen), '方案金额需为整数分，期望预算应大于零。')
  requireValue(typeof v.hasUnmodeledDebt === 'boolean' && rate(v.inflationAnnual), '负债设置或通胀假设无效。')
  requireValue(v.budgetMode === undefined || v.budgetMode === 'total' || v.budgetMode === 'details', '生活预算口径无效。')
  if (v.budgetMode === 'details' || v.budgetDetailsFen !== undefined) {
    const items = entries(v.budgetDetailsFen, '六类预算明细')
    requireValue(items.length === 6 && items.every(item => fen(item)), '预算明细需要六个非负整数分金额。')
    if (v.budgetMode === 'details') requireValue(items.reduce<number>((a, b) => a + Number(b), 0) === v.desiredMonthlyExpenseFen, '期望预算与明细合计不一致。')
  }
  const scenarios = entries(v.nominalReturnScenarios, '收益情景')
  requireValue(scenarios.length === 3, '方案需要三个收益情景。')
  const ids = new Set<string>()
  for (const scenario of scenarios) {
    requireValue(object(scenario) && string(scenario.id, 128) && rate(scenario.nominalAnnual), '情景标识或名义收益率无效。')
    unique(ids, scenario.id, '情景标识')
  }
  requireValue(typeof v.selectedScenarioId === 'string' && ids.has(v.selectedScenarioId), '请选择已定义的收益情景。')
}

function validateState(value: unknown, today: string): asserts value is AppState {
  requireValue(object(value) && value.schemaVersion === 1, '此文件的版本不兼容，需要底气 V1 的完整 JSON 备份。')
  requireValue(isDate(today), '当前日期无效。')
  requireValue(!Object.hasOwn(value, 'exportedAt'), '导出时间属于备份信息，请通过整体恢复载入此文件。')
  requireValue(object(value.settings) && !Object.keys(value.settings).length, '当前版本不支持这些设置。')
  const profile = value.profile
  requireValue(profile === null || (object(profile) && isMonth(profile.birthYearMonth) && profile.birthYearMonth <= today.slice(0, 7)), '个人资料中的出生年月无效。')
  if (value.currentPlan !== null) {
    planFields(value.currentPlan, today)
    requireValue(profile && profile.birthYearMonth === value.currentPlan.birthYearMonth, '个人资料和当前方案的出生年月不一致。')
  }
  if (value.baselinePlan !== null) {
    const baseline = value.baselinePlan
    requireValue(object(baseline) && fen(baseline.openingAssetsFen) && isDate(baseline.asOfDate) && baseline.asOfDate <= today, '基准方案的起点日期或期初资产无效。')
    planFields(baseline.plan, today)
    requireValue(baseline.plan.baseYearMonth === baseline.asOfDate.slice(0, 7), '基准方案的建立日期与基准月不一致。')
    requireValue(value.currentPlan !== null, '基准方案缺少与之对应的当前方案。')
    requireValue(baseline.plan.baseYearMonth <= value.currentPlan.baseYearMonth, '原始基准月不能晚于当前方案的基准月。')
    for (const scenario of baseline.plan.nominalReturnScenarios) project(baseline.plan, baseline.openingAssetsFen, scenario.id)
  }
  const snapshotIds = new Set<string>()
  const dates = new Set<string>()
  let largestSnapshot = 0
  for (const row of entries(value.snapshots, '资产快照')) {
    requireValue(object(row) && string(row.id, 128) && isDate(row.asOfDate) && row.asOfDate < today, '快照必须为昨日及以前的有效日终余额。')
    requireValue(fen(row.financialAssetsFen) && fen(row.liquidCashFen) && row.liquidCashFen <= row.financialAssetsFen, '金融资产与现金需非负，且现金不能超过金融资产。')
    requireValue(string(row.note, 4000, false) && stamp(row.createdAt) && stamp(row.updatedAt), '快照备注或时间戳无效。')
    unique(snapshotIds, row.id, '快照标识')
    unique(dates, row.asOfDate, '快照日期')
    largestSnapshot = Math.max(largestSnapshot, row.financialAssetsFen)
  }
  const transactionIds = new Set<string>()
  const sales = new Set<string>()
  const linkedSales: string[] = []
  let grossFen = 0
  let maxOriginalCostFen = 0
  for (const tx of entries(value.transactions, '流水')) {
    requireValue(object(tx) && string(tx.id, 128) && isDate(tx.occurredOn) && stamp(tx.createdAt) && stamp(tx.updatedAt), '流水标识、发生日期或时间戳无效。')
    requireValue(option(tx.kind, ['income', 'expense', 'resale', 'transfer']) && option(tx.status, ['pending', 'settled', 'cancelled']), '流水类型或结算状态无效。')
    requireValue(fen(tx.amountFen, 1) && string(tx.category, 120) && string(tx.note, 4000, false), '流水金额必须为正整数分，类别与备注应为有效文本。')
    unique(transactionIds, tx.id, '流水标识')
    if (tx.kind === 'resale') {
      requireValue(string(tx.itemName, 200) && option(tx.platform, ['闲鱼', '藏宝阁', '其他']), '闲置出售需包含物品名称和有效平台。')
      requireValue(tx.originalCostFen == null || fen(tx.originalCostFen), '原购入成本需留空或填写非负整数分。')
      maxOriginalCostFen = Math.max(maxOriginalCostFen, Number(tx.originalCostFen ?? 0))
      sales.add(tx.id)
    } else {
      requireValue(tx.itemName === undefined && tx.platform === undefined && tx.originalCostFen === undefined, '仅闲置出售可填写物品、平台与成本。')
    }
    if (tx.relatedResaleId !== undefined) {
      requireValue(tx.kind === 'expense' && string(tx.relatedResaleId, 128), '只有支出可以关联闲置出售。')
      linkedSales.push(tx.relatedResaleId)
    }
    if (tx.kind !== 'transfer') grossFen += tx.amountFen
  }
  requireValue(Number.isSafeInteger(grossFen + Math.max(largestSnapshot, maxOriginalCostFen)), '金额合计超过可精确记录的范围。')
  requireValue(linkedSales.every(id => sales.has(id)), '费用关联的出售记录不存在。')
  const completed = new Set<string>()
  for (const date of entries(value.completedDates, '已完成日期')) {
    requireValue(isDate(date) && date <= today, '记录完成日期不能晚于今天。')
    unique(completed, date, '记录完成日期')
  }
  if (value.currentPlan !== null) {
    requireValue(snapshotIds.size > 0 && value.baselinePlan !== null, '已保存的方案缺少资产快照或基准方案。')
    for (const scenario of value.currentPlan.nominalReturnScenarios) project(value.currentPlan, largestSnapshot, scenario.id)
  }
}

function serializeState(state: AppState): string {
  const json = JSON.stringify(state)
  requireValue(new Blob([json]).size + EXPORT_TIMESTAMP_BYTES <= MAX_BACKUP_BYTES, '完整备份超过 4 MiB，无法保存或恢复。')
  return json
}

function parse(text: string, today: string): AppState {
  requireValue(new TextEncoder().encode(text).byteLength <= MAX_BACKUP_BYTES, '文件超过 4 MiB，无法恢复。')
  let value: unknown
  try { value = JSON.parse(text) } catch { throw new Error('JSON 格式错误，请选择完整的底气备份。') }
  if (object(value) && 'exportedAt' in value) {
    requireValue(stamp(value.exportedAt), '备份导出时间无效。')
    delete value.exportedAt
  }
  validateState(value, today)
  return value
}

export class Repository {
  private revisions = new Map<Mode, string | null>()
  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'>, private readonly clock: Clock = systemClock) {}

  private read(mode: Mode): string | null {
    try { return this.storage.getItem('diqi.v1.' + mode) }
    catch { throw new Error('浏览器未允许读取本地数据，请检查站点存储权限。') }
  }

  load(mode: Mode, today: string): AppState | null {
    const raw = this.read(mode)
    this.revisions.set(mode, raw)
    return raw === null ? null : parse(raw, today)
  }

  save(mode: Mode, state: AppState, today: string): void {
    validateState(state, today)
    const data = serializeState(state)
    const raw = this.read(mode)
    requireValue(raw === (this.revisions.get(mode) ?? null), '数据已在其他标签页更新，请刷新后重试。')
    try { this.storage.setItem('diqi.v1.' + mode, data) }
    catch { throw new Error('本地保存失败，请检查浏览器存储权限或可用空间。原数据仍保留。') }
    this.revisions.set(mode, data)
  }

  export(state: AppState, today: string): string {
    validateState(state, today)
    const now = this.clock.now()
    requireValue(Number.isFinite(now.getTime()), '导出时间无效，请检查设备时钟。')
    const exportedAt = now.toISOString()
    requireValue(stamp(exportedAt), '导出时间无效，请检查设备时钟。')
    const json = JSON.stringify({ ...state, exportedAt })
    requireValue(new Blob([json]).size <= MAX_BACKUP_BYTES, '完整备份超过 4 MiB，无法导出。')
    return json
  }

  parseImport(text: string, today: string): AppState {
    const state = parse(text, today)
    // 手工或旧工具生成的 JSON 可能没有时间戳，恢复后也必须能再次导出。
    serializeState(state)
    return state
  }
}
