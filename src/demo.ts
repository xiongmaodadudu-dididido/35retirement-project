import { emptyState } from './storage'
import { defaultScenarios, type AppState, type Plan, type Transaction } from './domain/types'
import { yesterday } from './domain/dates'

// Fictional scenario, anchored to the current month so that the walkthrough stays usable.
export function createDemo(today: string): AppState {
  const month = today.slice(0,7)
  const year = Number(month.slice(0,4))
  const previousMonthEnd = yesterday(month + '-01')
  const asOf = yesterday(today)
  const startingDate = yesterday(previousMonthEnd.slice(0,7) + '-01')
  const stamp = today + 'T00:00:00+08:00'
  const plan: Plan = {
    id:'demo-plan', baseYearMonth:month, birthYearMonth:String(year-30)+month.slice(4), targetAge:45,
    city:'杭州', housingStatus:'rent', lifestyleLabel:'舒适',currentMonthlyExpenseFen:820000,
    desiredMonthlyExpenseFen:900000, annualWorkIncomeAfterTaxFen:36000000, recurringNonWorkMonthlyIncomeFen:100000,
    hasUnmodeledDebt:false, horizonAge:90, inflationAnnual:0.02, nominalReturnScenarios:defaultScenarios(),
    selectedScenarioId:'s0',modelVersion:1,updatedAt:stamp,
  }
  function row(id:string, day:string, kind:Transaction['kind'], category:string, amount:number, more:Partial<Transaction>={}):Transaction {
    return {id,occurredOn:day,kind,category,amountFen:amount*100,status:'settled',note:'',createdAt:stamp,updatedAt:stamp,...more}
  }
  const paidDay = asOf < month + '-01' ? today : asOf
  const transactions = [
    row('demo-salary',paidDay,'income','工资',24000),
    row('demo-rent',paidDay,'expense','住房',3500),
    row('demo-food',today,'expense','餐饮',86),
    row('demo-sale',today,'resale','闲置出售',620,{platform:'闲鱼',itemName:'闲置书架',originalCostFen:86000}),
    row('demo-post',today,'expense','邮费',28,{relatedResaleId:'demo-sale'}),
  ]
  const state = emptyState()
  const baseline = {...structuredClone(plan), baseYearMonth:startingDate.slice(0, 7), updatedAt:startingDate+'T23:59:00+08:00'}
  return {...state,profile:{birthYearMonth:plan.birthYearMonth},currentPlan:plan,
    baselinePlan:{plan:baseline,openingAssetsFen:82300000,asOfDate:startingDate},transactions,
    snapshots:[
      {id:'demo-start',asOfDate:startingDate,financialAssetsFen:82300000,liquidCashFen:7300000,note:'虚构示例',createdAt:stamp,updatedAt:stamp},
      ...(asOf > previousMonthEnd ? [{id:'demo-month-end',asOfDate:previousMonthEnd,financialAssetsFen:84500000,liquidCashFen:7500000,note:'虚构示例',createdAt:stamp,updatedAt:stamp}] : []),
      {id:'demo-latest',asOfDate:asOf,financialAssetsFen:86900000,liquidCashFen:8900000,note:'虚构示例',createdAt:stamp,updatedAt:stamp}
    ], completedDates:[...new Set([paidDay,today])]}
}
