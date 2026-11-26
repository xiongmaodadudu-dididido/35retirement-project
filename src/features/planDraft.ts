import { isDate, isMonth, monthIndex, yesterday } from '../domain/dates'
import { rebasePlan } from '../domain/finance'
import { balance } from '../domain/ledger'
import { defaultScenarios } from '../domain/types'
import type { AppState, AssetSnapshot, HousingStatus, LifestyleLabel, Plan } from '../domain/types'

export const expenseCategories = ['住房', '餐饮', '交通', '健康', '兴趣旅行', '其他']
export const lifestyleOptions: LifestyleLabel[] = ['基本', '舒适', '宽裕']
export const housingOptions: Record<HousingStatus, string> = { owned: '自有无贷', rent: '租房', other: '其他' }

export interface Draft {
  birth: string
  age: string
  city: string
  housing: HousingStatus | ''
  lifestyle: LifestyleLabel | ''
  desired: string
  budgetMode: 'total' | 'details'
  details: string[]
  asOf: string
  assets: string
  cash: string
  income: string
  expense: string
  nonWork: string
  debt: boolean
  horizon: string
  inflation: string
  rates: { id: string; value: string }[]
  selected: string
}

const yuanInput = (fen?: number) => fen === undefined ? '' : String(fen / 100)
export const percentInput = (rate: number) => String(Number((rate * 100).toFixed(10)))

export function loadDraft(state: AppState, today: string): { draft: Draft; warning: string } {
  let plan = state.currentPlan
  let warning = ''
  if (plan) {
    try {
      plan = rebasePlan(plan, today.slice(0, 7))
    } catch {
      warning = '旧方案的预算换算超出范围，请按当月购买力重新输入生活预算、支出及持续收入。'
    }
  }
  const { snapshot } = balance(state, today)
  return {
    warning,
    draft: {
      birth: plan?.birthYearMonth ?? '', age: String(plan?.targetAge ?? 35), city: plan?.city ?? '',
      housing: plan?.housingStatus ?? '', lifestyle: plan?.lifestyleLabel ?? '',
      desired: warning ? '' : yuanInput(plan?.desiredMonthlyExpenseFen),
      budgetMode: plan?.budgetMode ?? 'total',
      details: expenseCategories.map((_, i) => warning ? '' : yuanInput(plan?.budgetDetailsFen?.[i])),
      asOf: snapshot?.asOfDate ?? yesterday(today),
      assets: yuanInput(snapshot?.financialAssetsFen), cash: yuanInput(snapshot?.liquidCashFen),
      income: yuanInput(plan?.annualWorkIncomeAfterTaxFen),
      expense: warning ? '' : yuanInput(plan?.currentMonthlyExpenseFen),
      nonWork: warning ? '' : yuanInput(plan?.recurringNonWorkMonthlyIncomeFen ?? 0),
      debt: plan?.hasUnmodeledDebt ?? false, horizon: String(plan?.horizonAge ?? 90),
      inflation: percentInput(plan?.inflationAnnual ?? 0.02),
      rates: (plan?.nominalReturnScenarios ?? defaultScenarios()).map(s => ({ id: s.id, value: percentInput(s.nominalAnnual) })),
      selected: plan?.selectedScenarioId ?? 's0',
    },
  }
}

export function moneyInput(value: string, label: string): number {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) throw new Error(`请填写${label}，金额应为非负数，最多保留两位小数。`)
  const [yuan, jiaoFen = ''] = value.split('.')
  const fen = Number(yuan) * 100 + Number(jiaoFen.padEnd(2, '0'))
  if (!Number.isSafeInteger(fen)) throw new Error(`${label}超出可保存的金额范围。`)
  return fen
}

export function desiredFen(draft: Draft): number {
  if (draft.budgetMode === 'total') return moneyInput(draft.desired, '期望月生活预算')
  const total = draft.details.reduce((sum, value, i) => sum + moneyInput(value || '0', expenseCategories[i]), 0)
  if (!Number.isSafeInteger(total)) throw new Error('预算合计超出可保存的金额范围。')
  return total
}

function rateInput(value: string, name: string) {
  const rate = Number(value) / 100
  if (!value.trim() || !Number.isFinite(rate) || rate <= -1) throw new Error(`${name}必须是大于 -100% 的有限数值。`)
  return rate
}

export function validateLife(d: Draft, today: string) {
  const month = today.slice(0, 7)
  if (!isMonth(d.birth) || d.birth > month) throw new Error('请填写有效的出生年月，最晚为本月。')
  if (!d.age || !Number.isInteger(Number(d.age)) || Number(d.age) < 0 || Number(d.age) > 119) throw new Error('目标年龄须为 0 至 119 之间的整数。')
  if (monthIndex(d.birth) + Number(d.age) * 12 < monthIndex(month)) throw new Error('目标年龄所在月份已过，请调整目标年龄。')
  if (!d.city.trim() || d.city.trim().length > 100) throw new Error('请填写期望城市，限 100 个字。')
  if (!d.housing || !d.lifestyle) throw new Error('请选择住房情况和生活品质。')
  if (desiredFen(d) <= 0) throw new Error('请将期望月生活预算设为大于 0 的金额。')
  if (!d.horizon || !Number.isInteger(Number(d.horizon)) || Number(d.horizon) > 120 || Number(d.horizon) < Number(d.age) + 1)
    throw new Error('请在计算假设中设置规划结束年龄，至少比目标年龄大 1 岁，最高 120 岁。')
  rateInput(d.inflation, '年通胀')
  d.rates.forEach(s => rateInput(s.value, '情景年收益'))
}

/** An existing end-of-day balance can only be edited explicitly in 记录与复盘. */
export function snapshotFor(state: AppState, d: Draft, today: string, id: string, timestamp: string): AssetSnapshot {
  const current = balance(state, today).snapshot
  if (current) return current
  if (!isDate(d.asOf) || d.asOf >= today) throw new Error('资产确认日期必须是昨日或更早的有效日期。')
  const financialAssetsFen = moneyInput(d.assets, '金融资产')
  const liquidCashFen = moneyInput(d.cash, '可随时动用的现金')
  if (liquidCashFen > financialAssetsFen) throw new Error('现金属于金融资产，可随时动用的现金不能超过金融资产总额。')
  return { id, asOfDate: d.asOf, financialAssetsFen, liquidCashFen, note: '首次确认', createdAt: timestamp, updatedAt: timestamp }
}

export function makePlan(state: AppState, d: Draft, today: string, id: string, updatedAt: string): Plan {
  validateLife(d, today)
  if (!d.housing || !d.lifestyle) throw new Error('请选择住房情况和生活品质。')
  return {
    id: state.currentPlan?.id ?? id, modelVersion: 1, updatedAt, baseYearMonth: today.slice(0, 7),
    birthYearMonth: d.birth, targetAge: Number(d.age), city: d.city.trim(), housingStatus: d.housing, lifestyleLabel: d.lifestyle,
    desiredMonthlyExpenseFen: desiredFen(d), currentMonthlyExpenseFen: moneyInput(d.expense, '当前月生活支出'),
    annualWorkIncomeAfterTaxFen: moneyInput(d.income, '税后年工作收入'), recurringNonWorkMonthlyIncomeFen: moneyInput(d.nonWork || '0', '持续非工资月收入'),
    hasUnmodeledDebt: d.debt, horizonAge: Number(d.horizon), inflationAnnual: rateInput(d.inflation, '年通胀'),
    nominalReturnScenarios: d.rates.map(s => ({ id: s.id, nominalAnnual: rateInput(s.value, '情景年收益') })),
    selectedScenarioId: d.selected, budgetMode: d.budgetMode,
    ...(d.budgetMode === 'details' ? { budgetDetailsFen: d.details.map((v, i) => moneyInput(v || '0', expenseCategories[i])) } : {}),
  }
}

export function planInputs(state: AppState, d: Draft, today: string, ids: { plan: string; snapshot: string }, timestamp: string) {
  const plan = makePlan(state, d, today, ids.plan, timestamp)
  const snapshot = snapshotFor(state, d, today, ids.snapshot, timestamp)
  const snapshots = state.snapshots.length ? state.snapshots : [snapshot]
  const assetsFen = balance({ ...state, snapshots }, today).estimatedFinancialAssetsFen
  if (assetsFen === null || assetsFen < 0) throw new Error('估算金融资产为负，请检查已记流水或在记录与复盘中确认最新余额。')
  return { plan, snapshots, assetsFen }
}
