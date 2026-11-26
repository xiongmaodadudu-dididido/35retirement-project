import type { Plan } from './types'
import { isMonth, monthIndex } from './dates'

/** All projected amounts are yuan at baseYearMonth purchasing power, unless marked nominal. */
export interface Projection {
  n: number
  H: number
  currentAgeMonths: number
  searchLimitAge: number
  realAnnualReturn: number
  growth: number
  targetCapital: number
  targetNominalCapital: number
  targetAssets: number | null
  gap: number | null
  targetMet: boolean | null
  earliestMonth: number | null
  depletionMonth: number | null
  expenseCap: number | null
  budgetStatus: 'immediate' | 'infeasible' | 'depleted' | 'valid'
  nextNominalSaving: number | null
  additionalMonthlyIncome: number | null
  usesPrincipal: boolean
  work: (number | null)[]
  required: number[]
  drawdown: (number | null)[]
  drawdownDepletionMonth: number | null
}

function finite(value: number): number {
  if (!Number.isFinite(value)) throw new Error('预测超出数值范围，请检查收益率、通胀和规划期限。')
  return value
}

function validFen(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('金额须为非负数，且在支持的金额范围内。')
  return value
}

function checkAnnualRate(value: number) {
  if (!Number.isFinite(value) || value <= -1) throw new Error('年通胀与名义年收益率必须是大于 −100% 的有限数。')
}

function priceFactor(rate: number, months: number): number {
  const factor = finite((1 + rate) ** (months / 12))
  if (factor <= 0) throw new Error('通胀假设超出支持的计算范围。')
  return factor
}

function monthNumber(month: string): number {
  if (!isMonth(month)) throw new Error('请输入有效的年月。')
  return monthIndex(month)
}

export function rebasePlan(plan: Plan, month: string): Plan {
  const elapsed = monthNumber(month) - monthNumber(plan.baseYearMonth)
  if (elapsed < 0) throw new Error('新的方案基准月不能早于原基准月。')
  checkAnnualRate(plan.inflationAnnual)
  const factor = priceFactor(plan.inflationAnnual, elapsed)
  const reprice = (fen: number) => validFen(Math.round(validFen(fen) * factor))
  const budgetDetailsFen = plan.budgetDetailsFen?.map(reprice)
  const desiredMonthlyExpenseFen = plan.budgetMode === 'details' && budgetDetailsFen
    ? validFen(budgetDetailsFen.reduce((sum, value) => sum + value, 0))
    : reprice(plan.desiredMonthlyExpenseFen)
  return {
    ...plan,
    ...(budgetDetailsFen ? { budgetDetailsFen } : {}),
    baseYearMonth: month,
    currentMonthlyExpenseFen: reprice(plan.currentMonthlyExpenseFen),
    desiredMonthlyExpenseFen,
    recurringNonWorkMonthlyIncomeFen: reprice(plan.recurringNonWorkMonthlyIncomeFen),
  }
}

export function bufferMonths(cashFen: number, expenseFen: number, nonWorkFen: number): number | null {
  const gap = validFen(expenseFen) - validFen(nonWorkFen)
  validFen(cashFen)
  return gap <= 0 ? null : cashFen / gap
}

// Allow for floating point cancellation, keeping tolerance below a cent.
function tolerance(value: number) {
  return Math.min(0.001, Math.max(1e-8, Math.abs(value) * Number.EPSILON * 32))
}

function nonnegativeBalance(previous: number, growth: number, flow: number): number | null {
  const invested = finite(previous * growth)
  const next = finite(invested + flow)
  if (next < -tolerance(invested)) return null
  return Math.max(0, next)
}

type Path = { balances: (number | null)[]; depletionMonth: number | null }

function assetPath(
  start: number,
  end: number,
  initial: number | null,
  growth: number,
  monthlyFlow: (month: number) => number,
): Path {
  const balances: (number | null)[] = Array(end + 1).fill(null)
  if (initial === null) return { balances, depletionMonth: null }
  let balance = initial
  balances[start] = initial
  for (let t = start + 1; t <= end; t++) {
    const next = nonnegativeBalance(balance, growth, monthlyFlow(t))
    if (next === null) return { balances, depletionMonth: t }
    balances[t] = balance = next
  }
  return { balances, depletionMonth: null }
}

export function drawdownPath(
  plan: Plan,
  projection: Pick<Projection, 'work' | 'growth' | 'H'>,
  stopMonth: number,
): Path {
  if (!Number.isInteger(stopMonth) || stopMonth < 0 || stopMonth > projection.H) {
    throw new Error('停止工作月份超出规划期限。')
  }
  const monthlyFlow = (plan.recurringNonWorkMonthlyIncomeFen - plan.desiredMonthlyExpenseFen) / 100
  return assetPath(stopMonth, projection.H, projection.work[stopMonth], projection.growth, () => monthlyFlow)
}

function inverseBudget(
  n: number, initial: number, growth: number, prices: number[], capital: number,
  salary: number, nonWork: number, spending: number,
): Pick<Projection, 'expenseCap' | 'budgetStatus' | 'additionalMonthlyIncome' | 'nextNominalSaving' | 'usesPrincipal'> {
  if (!n) {
    return { expenseCap: null, budgetStatus: 'immediate', additionalMonthlyIncome: null, nextNominalSaving: null, usesPrincipal: false }
  }
  let salaryWeight = 0
  let spendingWeight = 0
  for (let t = 1; t <= n; t++) {
    salaryWeight = finite(salaryWeight * growth + 1 / prices[t])
    spendingWeight = finite(spendingWeight * growth + 1)
  }
  const resources = finite(initial * growth ** n + salary * salaryWeight + nonWork * spendingWeight)
  const rawCap = finite((resources - capital) / spendingWeight)
  const expenseCap = Math.abs(rawCap) <= tolerance(rawCap) ? 0 : rawCap
  const targetAtCurrentBudget = finite(resources - spending * spendingWeight)
  const additionalIncome = finite(Math.max(0, (capital - targetAtCurrentBudget) / salaryWeight))
  const validPath = (nominalSalary: number, budget: number) =>
    assetPath(0, n, initial, growth, t => nominalSalary / prices[t] + nonWork - budget).depletionMonth === null
  const budgetStatus = expenseCap < 0 ? 'infeasible' : validPath(salary, expenseCap) ? 'valid' : 'depleted'
  return {
    expenseCap, budgetStatus,
    additionalMonthlyIncome: validPath(salary + additionalIncome, spending) ? additionalIncome : null,
    nextNominalSaving: budgetStatus === 'valid' ? finite(salary + (nonWork - expenseCap) * prices[1]) : null,
    usesPrincipal: budgetStatus === 'valid' && expenseCap > salary + nonWork + tolerance(expenseCap),
  }
}

export function project(plan: Plan, assetsFen: number, scenarioId = plan.selectedScenarioId): Projection {
  const currentAgeMonths = monthNumber(plan.baseYearMonth) - monthNumber(plan.birthYearMonth)
  if (currentAgeMonths < 0) throw new Error('出生年月不能在未来。')
  if (!Number.isInteger(plan.targetAge) || plan.targetAge < 0 || !Number.isInteger(plan.horizonAge)
    || plan.horizonAge > 120 || plan.horizonAge - plan.targetAge < 1) {
    throw new Error('请输入整岁年龄，规划结束年龄最高 120 岁，并且至少比目标年龄大一岁。')
  }
  const n = plan.targetAge * 12 - currentAgeMonths
  const H = plan.horizonAge * 12 - currentAgeMonths
  if (n < 0) throw new Error('目标月份已过，请更新目标年龄。')
  const scenario = plan.nominalReturnScenarios.find(item => item.id === scenarioId)
  if (!scenario) throw new Error('请选择有效的收益情景。')
  checkAnnualRate(scenario.nominalAnnual)
  checkAnnualRate(plan.inflationAnnual)
  const growth = finite((1 + scenario.nominalAnnual) ** (1 / 12) / priceFactor(plan.inflationAnnual, 1))
  const realAnnualReturn = finite((1 + scenario.nominalAnnual) / (1 + plan.inflationAnnual) - 1)
  const salary = validFen(plan.annualWorkIncomeAfterTaxFen) / 1200
  const nonWork = validFen(plan.recurringNonWorkMonthlyIncomeFen) / 100
  const expense = validFen(plan.currentMonthlyExpenseFen) / 100
  const desired = validFen(plan.desiredMonthlyExpenseFen) / 100
  if (desired <= 0) throw new Error('请先确认大于 0 元的期望月生活预算。')
  const initial = validFen(assetsFen) / 100
  const prices = Array.from({ length: H + 1 }, (_, t) => priceFactor(plan.inflationAnnual, t))
  const required: number[] = Array(H + 1).fill(0)
  for (let t = H - 1; t >= 0; t--) {
    required[t] = Math.max(0, finite((desired - nonWork + required[t + 1]) / growth))
  }
  const workPath = assetPath(0, H, initial, growth, t => salary / prices[t] + nonWork - expense)
  const work = workPath.balances
  const isEnough = (t: number) => {
    const balance = work[t]
    return balance !== null && balance + tolerance(required[t]) >= required[t]
  }
  const searchLimitAge = Math.min(80, plan.horizonAge - 1)
  const searchMonths = Math.max(0, searchLimitAge * 12 - currentAgeMonths)
  let earliestMonth: number | null = null
  if (!plan.hasUnmodeledDebt) {
    for (let t = 0; t <= searchMonths && work[t] !== null; t++) {
      if (isEnough(t)) { earliestMonth = t; break }
    }
    if (earliestMonth === null && currentAgeMonths > searchLimitAge * 12 && isEnough(n)) earliestMonth = n
  }
  const targetCapital = required[n]
  const targetAssets = work[n]
  const retirement = drawdownPath(plan, { work, H, growth }, n)
  return {
    n, H, currentAgeMonths, searchLimitAge, growth, realAnnualReturn, targetCapital, targetAssets,
    targetNominalCapital: finite(targetCapital * prices[n]),
    gap: targetAssets === null ? null : isEnough(n) ? 0 : targetCapital - targetAssets,
    targetMet: plan.hasUnmodeledDebt ? null : isEnough(n),
    earliestMonth, depletionMonth: workPath.depletionMonth,
    work, required, drawdown: retirement.balances, drawdownDepletionMonth: retirement.depletionMonth,
    ...inverseBudget(n, initial, growth, prices, targetCapital, salary, nonWork, expense),
  }
}

/** Original plan through its chosen stop month, then drawdown. Compares month-end nominal yuan. */
export function baselineNominalAssets(plan: Plan, openingAssetsFen: number, yearMonth: string): number | null {
  const t = monthNumber(yearMonth) - monthNumber(plan.baseYearMonth)
  const result = project(plan, openingAssetsFen)
  if (t < 0 || t > result.H) return null
  const real = t <= result.n ? result.work[t] : result.drawdown[t]
  return real === null ? null : finite(real * priceFactor(plan.inflationAnnual, t))
}
