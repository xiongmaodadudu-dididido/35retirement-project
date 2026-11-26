import { describe, expect, it } from 'vitest'
import { baselineNominalAssets, bufferMonths, drawdownPath, project, rebasePlan } from '../src/domain/finance'
import { isDate, shanghaiToday, yesterday } from '../src/domain/dates'
import { defaultScenarios, type Plan } from '../src/domain/types'

const asOf = '2026-01'
function plan(changes: Partial<Plan> = {}): Plan {
  return {
    id: 'fictional', baseYearMonth: asOf, birthYearMonth: '1996-01',
    city: '虚构城市', housingStatus: 'rent', lifestyleLabel: '基本',
    targetAge: 40, horizonAge: 70, inflationAnnual: 0, hasUnmodeledDebt: false,
    annualWorkIncomeAfterTaxFen: 20000 * 12 * 100, currentMonthlyExpenseFen: 10000 * 100,
    desiredMonthlyExpenseFen: 10000 * 100, recurringNonWorkMonthlyIncomeFen: 0,
    nominalReturnScenarios: defaultScenarios(), selectedScenarioId: 's0',
    modelVersion: 1, updatedAt: '2026-01-01T00:00:00Z', ...changes,
  }
}

function shortPlan(u = 0, p = 0): Plan {
  return plan({
    nominalReturnScenarios: [{ id: 'test', nominalAnnual: u }], selectedScenarioId: 'test',
    inflationAnnual: p, targetAge: 31, horizonAge: 32,
  })
}

describe('月末资金模型 · 验收 A–D', () => {
  it('A：积累、资本、资金缺口与最早月份来自同一条有效路径', () => {
    const result = project(plan(), 0)
    expect([result.n, result.H, result.targetCapital, result.targetAssets, result.gap])
      .toEqual([120, 480, 3600000, 1200000, 2400000])
    expect(result.earliestMonth).toBe(240)
    expect(result.currentAgeMonths + result.earliestMonth!).toBe(50 * 12)
    expect(result.work[240]).toBe(result.required[240])
    expect(result.expenseCap).toBe(-10000)
    expect(result.additionalMonthlyIncome).toBe(20000)
    expect(result.budgetStatus).toBe('infeasible')
    expect(result.nextNominalSaving).toBeNull()
  })

  it('B：最后一个工作月月末存入，首个支用月月末扣除', () => {
    const scenario = shortPlan(1.01 ** 12 - 1)
    const result = project(scenario, 0)
    expect(result.targetCapital).toBeCloseTo(112550.7747348463, 7)
    expect(result.expenseCap).toBeCloseTo(11125.5077473485, 7)
    expect(result.nextNominalSaving).toBeCloseTo(8874.4922526515, 7)
    let accumulated = 0
    for (let month = 1; month <= 12; month++) accumulated = accumulated * 1.01 + 20000 - result.expenseCap!
    expect(accumulated).toBeCloseTo(result.targetCapital, 7)
    const work = [...result.work]
    work[12] = accumulated
    const { balances, depletionMonth } = drawdownPath(scenario, { ...result, work }, 12)
    expect(balances[11]).toBeNull()
    expect(balances[13]).toBeCloseTo(accumulated * 1.01 - 10000, 7)
    expect(balances[24]).toBeCloseTo(0, 7)
    expect(depletionMonth).toBeNull()
  })

  it('C：工资名义值固定，购买力预算和下月名义结余分别倒推', () => {
    const p = 1.01 ** 12 - 1
    const result = project(shortPlan(p, p), 0)
    expect(result.targetAssets).toBeCloseTo(105101.5494696926, 7)
    expect(result.targetCapital).toBeCloseTo(120000, 8)
    expect(result.targetNominalCapital).toBeCloseTo(120000 * 1.01 ** 12, 7)
    expect(result.expenseCap).toBeCloseTo(8758.4624558077, 7)
    expect(result.nextNominalSaving).toBeCloseTo(11153.9529196342, 7)
    expect(result.additionalMonthlyIncome).toBeCloseTo(1323.7092828020, 7)
    let accumulated = 0
    for (let t = 1; t <= 12; t++) accumulated += 20000 / 1.01 ** t - result.expenseCap!
    expect(accumulated).toBeCloseTo(result.targetCapital, 7)
  })

  it('D：静态缓冲只使用已确认现金，非工资收入覆盖后分母为零', () => {
    expect(bufferMonths(12000000, 1000000, 200000)).toBe(15)
    expect(bufferMonths(12000000, 1000000, 1000000)).toBeNull()
    expect(bufferMonths(0, 0, 1)).toBeNull()
    expect(bufferMonths(0, 1, 0)).toBe(0)
  })
})

describe('日期、支用与不可行情形', () => {
  it('耗尽月及其后不生成有效资产，不以 H 月虚假达标', () => {
    const result = project(plan({ annualWorkIncomeAfterTaxFen: 0 }), 1000000)
    expect(result.work.slice(0, 4)).toEqual([10000, 0, null, null])
    expect(result.depletionMonth).toBe(2)
    expect(result.targetAssets).toBeNull()
    expect(result.gap).toBeNull()
    expect(result.earliestMonth).toBeNull()
    expect(result.targetMet).toBe(false)
    const zero = project(plan({ currentMonthlyExpenseFen: 0, annualWorkIncomeAfterTaxFen: 0 }), 0)
    expect(zero.earliestMonth).toBeNull()
    expect(zero.work[zero.H]).toBe(0)
  })

  it('目标当月直接判断，余额充足时可显示动用本金', () => {
    const immediate = project(plan({ targetAge: 30 }), 500000000)
    expect(immediate.n).toBe(0)
    expect(immediate.targetCapital).toBe(4800000)
    expect(immediate.gap).toBe(0)
    expect(immediate.earliestMonth).toBe(0)
    expect(immediate.expenseCap).toBeNull()
    expect(immediate.targetMet).toBe(true)
    const budget = project(shortPlan(), 15000000)
    expect(budget.budgetStatus).toBe('valid')
    expect(budget.usesPrincipal).toBe(true)
    expect(budget.nextNominalSaving).toBe(-2500)
  })

  it('名义零收益时仍有通胀损失，负债状态保留数字但不判定达标', () => {
    const p = plan({ hasUnmodeledDebt: true, inflationAnnual: 0.02 })
    const result = project(p, 5000000000)
    expect(result.realAnnualReturn).toBeCloseTo(1 / 1.02 - 1, 12)
    expect(result.gap).toBe(0)
    expect(result.targetMet).toBeNull()
    expect(result.earliestMonth).toBeNull()
    expect(project(p, 5000000000, 's2').targetCapital).toBeLessThan(result.targetCapital)
  })

  it('独立非工资收入覆盖期望支出，不要求资本以外的资产', () => {
    const result = project(plan({ recurringNonWorkMonthlyIncomeFen: 1000100 }), 0)
    expect(result.targetCapital).toBe(0)
    expect(result.earliestMonth).toBe(0)
    expect(result.drawdown[result.H]).toBeGreaterThan(result.work[result.n]!)
  })

  it('通缩时远期购买力上升，终点公式即使有解也不能透支早期现金', () => {
    const p = shortPlan(-0.5, -0.5)
    const result = project({ ...p, desiredMonthlyExpenseFen: 100 }, 0)
    expect(result.expenseCap).toBeGreaterThan(20000)
    expect(result.budgetStatus).toBe('depleted')
    expect(result.nextNominalSaving).toBeNull()
  })

  it('工作可继续积累时，选择不同停止月份会改变资产支用路径', () => {
    const p = shortPlan()
    const result = project(p, 0)
    const early = drawdownPath(p, result, 3)
    expect(early.balances[3]).toBe(30000)
    expect(early.balances[6]).toBe(0)
    expect(early.depletionMonth).toBe(7)
    expect(early.balances[7]).toBeNull()
    expect(result.work[7]).toBe(70000)
    expect(() => drawdownPath(p, result, 25)).toThrow()
  })

  it('生日月和搜索上限按整月，超过上限只验证当前和目标月份', () => {
    const birthday = project(plan({ baseYearMonth: '2025-12' }), 0)
    expect(birthday.n).toBe(121)
    expect(birthday.currentAgeMonths).toBe(30 * 12 - 1)
    const older = plan({ birthYearMonth: '1945-01', targetAge: 82, horizonAge: 84,
      annualWorkIncomeAfterTaxFen: 120000000 })
    const result = project(older, 0)
    expect(result.searchLimitAge).toBe(80)
    expect(result.earliestMonth).toBe(12)
    const limit = project({ ...older, birthYearMonth: '1946-01' }, 0)
    expect(limit.earliestMonth).toBeNull()
    expect(limit.targetMet).toBe(true)
  })

  it.each([
    { targetAge: 29 }, { birthYearMonth: '2027-01' }, { birthYearMonth: '0000-01' },
    { targetAge: 40.5 }, { horizonAge: 121 }, { targetAge: 70 }, { desiredMonthlyExpenseFen: 0 },
    { baseYearMonth: '2026-13' }, { inflationAnnual: -1 }, { inflationAnnual: Infinity },
    { inflationAnnual: Number.MAX_VALUE }, { nominalReturnScenarios: [{ id: 's0', nominalAnnual: NaN }] },
    { annualWorkIncomeAfterTaxFen: -1 },
  ])('无效参数安全退出 %o', change => {
    expect(() => project(plan(change), 0)).toThrow()
  })

  it('首月日期以注入的上海时钟解释，允许昨日跨年或闰日', () => {
    const midnight = shanghaiToday({ now: () => new Date('2025-12-31T16:00:00Z') })
    expect(midnight).toBe('2026-01-01')
    expect(shanghaiToday({ now: () => new Date('2025-12-31T15:59:59Z') })).toBe('2025-12-31')
    expect(yesterday(midnight)).toBe('2025-12-31')
    expect(yesterday('2024-03-01')).toBe('2024-02-29')
    expect(isDate('2025-02-29')).toBe(false)
  })
})

describe('基准转换和历史路径', () => {
  it('用原通胀假设换算当前支出、期望支出和非工资收入，工资名义值及历史方案保留', () => {
    const p = plan({ inflationAnnual: 0.02, recurringNonWorkMonthlyIncomeFen: 200000 })
    const next = rebasePlan(p, '2027-01')
    expect(next.currentMonthlyExpenseFen).toBe(1020000)
    expect(next.desiredMonthlyExpenseFen).toBe(1020000)
    expect(next.recurringNonWorkMonthlyIncomeFen).toBe(204000)
    expect(next.annualWorkIncomeAfterTaxFen).toBe(p.annualWorkIncomeAfterTaxFen)
    expect(next.baseYearMonth).toBe('2027-01')
    expect(p.baseYearMonth).toBe(asOf)
    expect(() => rebasePlan(p, '2025-12')).toThrow()
    const edited = { ...next, inflationAnnual: 0.05 }
    expect(rebasePlan(edited, '2028-01').currentMonthlyExpenseFen).toBe(1071000)
  })

  it('使用明细作为有效预算时，各类换算到分再求和，合计只用一次', () => {
    const original = plan({ inflationAnnual: 0.02, budgetMode: 'details',
      budgetDetailsFen: [33, 33, 33, 0, 0, 0], desiredMonthlyExpenseFen: 99 })
    const next = rebasePlan(original, '2027-01')
    expect(next.budgetDetailsFen).toEqual([34, 34, 34, 0, 0, 0])
    expect(next.desiredMonthlyExpenseFen).toBe(102)
    expect(original.budgetDetailsFen).toEqual([33, 33, 33, 0, 0, 0])
  })

  it('跨时点复盘按原方案当月名义金额比较；目标后按停工支用路径', () => {
    const p = shortPlan(0, 0.02)
    const result = project(p, 500000)
    expect(baselineNominalAssets(p, 500000, asOf)).toBe(5000)
    expect(baselineNominalAssets(p, 500000, '2027-01')).toBeCloseTo(result.targetAssets! * 1.02, 7)
    expect(baselineNominalAssets(p, 500000, '2027-02')).toBeCloseTo(result.drawdown[13]! * 1.02 ** (13 / 12), 7)
    expect(baselineNominalAssets(p, 500000, '2025-12')).toBeNull()
    expect(baselineNominalAssets(p, 500000, '2028-02')).toBeNull()
  })
})
