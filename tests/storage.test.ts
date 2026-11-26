import { describe, expect, it } from 'vitest'
import { emptyState, MAX_BACKUP_BYTES, Repository } from '../src/storage'
import { defaultScenarios, type AppState, type Plan } from '../src/domain/types'

const today = '2026-05-12'
const stamp = '2026-05-12T00:00:00.000Z'
const plan: Plan = {
  id: 'test', baseYearMonth: '2026-05', birthYearMonth: '1995-08', targetAge: 40, horizonAge: 70, city: '虚构城市',
  housingStatus: 'rent', lifestyleLabel: '基本', currentMonthlyExpenseFen: 10000, desiredMonthlyExpenseFen: 15000,
  annualWorkIncomeAfterTaxFen: 2000000, recurringNonWorkMonthlyIncomeFen: 0, hasUnmodeledDebt: false,
  inflationAnnual: .02, nominalReturnScenarios: defaultScenarios(), selectedScenarioId: 's0', modelVersion: 1, updatedAt: stamp,
}

function fixture(): AppState {
  return {
    ...emptyState(), profile: { birthYearMonth: plan.birthYearMonth }, currentPlan: structuredClone(plan),
    baselinePlan: { openingAssetsFen: 120000, plan: structuredClone(plan), asOfDate: today },
    snapshots: [{ id: 's', createdAt: stamp, updatedAt: stamp, asOfDate: '2026-05-11', financialAssetsFen: 120000, liquidCashFen: 55000, note: '' }],
    transactions: [
      { id: 'sale', occurredOn: today, kind: 'resale', status: 'pending', category: '闲置出售', amountFen: 10000, platform: '其他', itemName: '虚构物品', originalCostFen: null, note: '', createdAt: stamp, updatedAt: stamp },
      { id: 'fee', occurredOn: today, kind: 'expense', status: 'settled', category: '邮费', amountFen: 2500, relatedResaleId: 'sale', note: '', createdAt: stamp, updatedAt: stamp },
    ],
    completedDates: [today],
  }
}
function database() {
  const data = new Map<string, string>()
  const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value) } }
  return { data, storage, repo: new Repository(storage, { now: () => new Date(stamp) }) }
}

describe('版本化备份、恢复与存储隔离', () => {
  it('真实和演示数据分开，备份包含时间、基准和记录，跨实例恢复一致', () => {
    const { repo, storage } = database()
    const real = fixture()
    expect(repo.load('real', today)).toBeNull()
    repo.save('real', real, today)
    repo.save('demo', emptyState(), today)
    const text = repo.export(real, today)
    expect(JSON.parse(text).exportedAt).toBe(stamp)
    expect(repo.parseImport(text, today)).toEqual(real)
    expect(new Repository(storage).load('real', today)).toEqual(real)
    expect(repo.load('demo', today)).toEqual(emptyState())
  })
  it('过期目标的原始方案可在后续年月继续记账、加载和恢复', () => {
    const { repo } = database()
    const real = fixture()
    repo.save('real', real, today)
    const later = '2040-06-05'
    expect(repo.load('real', later)).toEqual(real)
    const amended = { ...real, completedDates: [...real.completedDates, later] }
    repo.save('real', amended, later)
    expect(repo.parseImport(repo.export(amended, later), later)).toEqual(amended)
  })
  const invalid: Array<[string, (state: AppState) => void]> = [
    ['自引用费用', s => { s.transactions[1].relatedResaleId = 'fee' }],
    ['无效关联', s => { s.transactions[1].relatedResaleId = 'gone' }],
    ['重复流水ID', s => { s.transactions[1].id = 'sale' }],
    ['未来完成日期', s => { s.completedDates = ['2026-05-13'] }],
    ['重复快照日期', s => { s.snapshots.push({ ...s.snapshots[0], id: 'other' }) }],
    ['今日快照', s => { s.snapshots[0].asOfDate = today }],
    ['现金超过资产', s => { s.snapshots[0].liquidCashFen = 120001 }],
    ['非闰年2月29日', s => { s.snapshots[0].asOfDate = '2025-02-29' }],
    ['负成本', s => { s.transactions[0].originalCostFen = -1 }],
    ['小数分', s => { s.transactions[1].amountFen = 12.1 }],
    ['未来出生年月', s => { s.currentPlan!.birthYearMonth = '2060-01' }],
    ['超长规划循环', s => { s.currentPlan!.horizonAge = 14000 }],
    ['孤立基准方案', s => { s.currentPlan = null }],
    ['已保存方案缺少基准', s => { s.baselinePlan = null }],
    ['已保存方案缺少快照', s => { s.snapshots = [] }],
    ['基准日期月份不一致', s => { s.baselinePlan!.asOfDate = '2026-04-30' }],
    ['基准晚于当前方案', s => { s.currentPlan!.baseYearMonth = '2026-04' }],
    ['错误基准目标月份', s => { s.baselinePlan!.plan.targetAge = 1 }],
    ['收益越界', s => { s.currentPlan!.nominalReturnScenarios[2].nominalAnnual = -1 }],
    ['计算溢出', s => { s.currentPlan!.inflationAnnual = 1e299 }],
    ['无效情景', s => { s.currentPlan!.selectedScenarioId = 'missing' }],
    ['无效预算明细', s => { s.currentPlan!.budgetMode = 'details'; s.currentPlan!.budgetDetailsFen = [1, 1, 1, 1, 1, 1] }],
  ]
  it.each(invalid)('%s 拒绝整份恢复和保存，原数据保留', (_label, mutate) => {
    const { repo } = database()
    const real = fixture()
    repo.save('real', real, today)
    const invalid = fixture()
    mutate(invalid)
    expect(() => repo.parseImport(JSON.stringify(invalid), today)).toThrow()
    expect(() => repo.save('real', invalid, today)).toThrow()
    expect(repo.load('real', today)).toEqual(real)
  })
  it('格式、版本、大小、读取损坏和配额失败均不能覆盖已有状态', () => {
    const { data, repo, storage } = database()
    const real = fixture()
    repo.save('real', real, today)
    for (const bad of ['oops', '{}', '{"schemaVersion":2}', 'x'.repeat(MAX_BACKUP_BYTES + 1)]) {
      expect(() => repo.parseImport(bad, today)).toThrow()
    }
    const full = new Repository({ ...storage, setItem: () => { throw new Error('QuotaExceededError') } })
    expect(full.load('real', today)).toEqual(real)
    expect(() => full.save('real', emptyState(), today)).toThrow('本地保存失败')
    expect(repo.load('real', today)).toEqual(real)
    data.set('diqi.v1.demo', 'broken')
    expect(() => repo.load('demo', today)).toThrow('JSON')
    expect(data.get('diqi.v1.demo')).toBe('broken')
  })
  it('尚未建方案也可保存与恢复独立的日终余额和流水', () => {
    const { repo } = database()
    const ledgerOnly = { ...fixture(), profile: null, currentPlan: null, baselinePlan: null }
    repo.save('real', ledgerOnly, today)
    expect(repo.parseImport(repo.export(ledgerOnly, today), today)).toEqual(ledgerOnly)
  })
  it('完整备份恰好 4 MiB 可往返，多一个字节在存储和导入预检时拒绝', () => {
    const { repo } = database()
    const data = emptyState()
    const row = fixture().transactions[1]
    data.transactions = Array.from({ length: 400 }, (_, i) => ({
      ...row, id: 'tx-' + i, relatedResaleId: undefined, note: '',
    }))
    let remaining = MAX_BACKUP_BYTES - new Blob([JSON.stringify({ ...data, exportedAt: stamp })]).size
    for (const tx of data.transactions) {
      const chars = Math.min(3998, Math.floor(remaining / 3))
      const ascii = Math.min(2, remaining - 3 * chars)
      tx.note = '财'.repeat(chars) + 'x'.repeat(ascii)
      remaining -= chars * 3 + ascii
    }
    expect(remaining).toBe(0)
    repo.save('real', data, today)
    const backup = repo.export(data, today)
    expect(new Blob([backup]).size).toBe(MAX_BACKUP_BYTES)
    expect(repo.parseImport(backup, today)).toEqual(data)
    data.transactions.at(-1)!.note += 'x'
    expect(() => repo.save('real', data, today)).toThrow('4 MiB')
    expect(() => repo.parseImport(JSON.stringify(data), today)).toThrow('4 MiB')
    expect(() => repo.export(data, today)).toThrow('4 MiB')
  })
  it('导出时间不能作为流水状态持久化，无效设备时钟保留原状态', () => {
    const { repo, storage } = database()
    const state = fixture()
    repo.save('real', state, today)
    expect(() => repo.save('real', { ...state, exportedAt: '异常' } as AppState, today)).toThrow('导出时间')
    expect(() => repo.parseImport(JSON.stringify({ ...state, exportedAt: '异常' }), today)).toThrow('导出时间')
    const badClock = new Repository(storage, { now: () => new Date(NaN) })
    expect(() => badClock.export(state, today)).toThrow('检查设备时钟')
    expect(badClock.load('real', today)).toEqual(state)
  })
  it('已打开页面无法用旧副本覆盖其他标签页的新记录', () => {
    const { storage, repo } = database()
    const tab = new Repository(storage)
    tab.load('real', today)
    repo.save('real', fixture(), today)
    expect(() => tab.save('real', emptyState(), today)).toThrow('其他标签页')
    expect(tab.load('real', today)).toEqual(fixture())
  })
})
