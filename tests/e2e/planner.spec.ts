import { test, expect, type Page, type TestInfo } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import type { AppState } from '../../src/domain/types'

// All values in this test are fictional. Playwright gives each run a separate browser profile.
const now = new Date('2026-11-24T02:00:00Z')
const realState = (page: Page): Promise<AppState | null> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('diqi.v1.real') ?? 'null'))

async function openPage(page: Page, name: string) {
  await page.getByRole('link', { name, exact: true }).click()
}

async function checkLayout(page: Page, info: TestInfo, name: string) {
  const { scroll, client, viewport } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
    viewport: innerWidth,
  }))
  expect(scroll, `${name} 页面横向尺寸`).toBeLessThanOrEqual(client + 1)
  expect(viewport).toBe(info.project.name === 'mobile' ? 390 : 1440)
  const path = info.outputPath(`${name}.png`)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({path})
  await info.attach(name, {path, contentType:'image/png'})
}

async function createPlan(page: Page) {
  await openPage(page, '目标与方案')
  await expect(page.getByLabel('出生年月')).toHaveValue('')
  await expect(page.getByLabel('期望月生活预算')).toHaveValue('')
  await page.getByLabel('出生年月').fill('1996-11')
  await page.getByLabel('目标年龄').fill('40')
  await page.getByLabel('期望城市').fill('测试城市')
  await page.getByLabel('住房情况').selectOption({ label: '租房' })
  await page.getByRole('radio', {name:'舒适'}).press('Space')
  await expect(page.getByRole('radio', {name:'舒适'})).toBeChecked()
  await page.getByLabel('期望月生活预算').fill('10000')
  await page.getByRole('button', {name: '确认预算并继续'}).click()
  await expect(page.getByLabel('资产确认日期')).toHaveValue('2026-11-23')
  await page.getByLabel('资产确认日期').fill('2026-11-01')
  await page.getByLabel('金融资产', {exact:true}).fill('110000')
  await page.getByLabel('可随时动用的现金').fill('25000')
  await page.getByLabel('税后年工作收入').fill('240000')
  await page.getByLabel('当前月生活支出').fill('10000')
  await page.getByRole('button', {name:'生成方案'}).click()
  for (const rate of [0,3,5]) await expect(page.getByRole('button', {name:`${rate}% 情景`,exact:true})).toBeVisible()
  const scenario = page.getByRole('button', {name:'3% 情景',exact:true})
  const originalResult = await scenario.textContent()
  expect(originalResult).toBeTruthy()
  await page.getByLabel('期望月生活预算').fill('14000')
  await expect(scenario).not.toHaveText(originalResult!)
  await page.getByLabel('期望月生活预算').fill('10000')
  await expect(scenario).toHaveText(originalResult!)
  await page.getByRole('button', {name:'保存为当前方案'}).click()
  await expect(page.getByRole('heading', {name:'我的底气',exact:true})).toBeVisible()
  const state = await realState(page)
  expect(state?.currentPlan?.city).toBe('测试城市')
  expect(state?.snapshots).toHaveLength(1)
  expect(state?.baselinePlan?.openingAssetsFen).toBe(11_000_000)
}

async function exportBackup(page: Page, info: TestInfo): Promise<Buffer> {
  await page.getByRole('button', {name:'数据管理',exact:true}).click()
  const pendingDownload = page.waitForEvent('download')
  await page.getByRole('button', {name:'导出 JSON'}).click()
  const file = await pendingDownload
  const path = info.outputPath('fictional-backup.json')
  await file.saveAs(path)
  return readFile(path)
}

interface Entry {
  kind: 'income' | 'expense' | 'resale'
  date: string
  amount: string
  note?: string
  item?: string
  cost?: string
}

async function addEntry(page: Page, data: Entry) {
  await page.getByRole('button', {name:'记一笔',exact:true}).click()
  const form = page.getByRole('dialog')
  await form.getByLabel('类型', {exact:true}).selectOption(data.kind)
  await form.getByLabel('日期', {exact:true}).fill(data.date)
  if (data.kind === 'resale') {
    await form.getByLabel('物品名称').fill(data.item!)
    await form.getByLabel('净到账金额').fill(data.amount)
    await form.getByLabel('原购入成本').fill(data.cost!)
  } else {
    await form.getByLabel('类别').selectOption({label: data.kind === 'income' ? '工资' : '餐饮'})
    await form.getByLabel('金额（元）', {exact:true}).fill(data.amount)
  }
  if (data.note) await form.getByLabel('备注').fill(data.note)
  await form.getByRole('button', {name:'保存记录'}).click()
  await expect(form).not.toBeVisible()
}

async function addSnapshot(page: Page) {
  await page.getByRole('button', {name:'确认资产',exact:true}).click()
  const form = page.getByRole('dialog')
  await form.getByLabel('快照日期').fill('2026-11-22')
  await form.getByLabel('金融资产（元）', {exact:true}).fill('141150')
  await form.getByLabel('其中可动用现金').fill('55000')
  await form.getByRole('button', {name:'保存快照'}).click()
  await expect(form).not.toBeVisible()
}

test('首次方案、日常记录、余额复盘与备份恢复', async ({page}, info) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.clock.setFixedTime(now)
  await page.goto('/')
  await expect(page.getByRole('heading', {name:'让工作成为选择'})).toBeVisible()
  await checkLayout(page, info, '首次进入')

  await test.step('确认空白资料、填写预算、比较三种情景并保存', async () => {
    await createPlan(page)
    await page.getByRole('button', {name:'支用',exact:true}).click()
    await expect(page.getByRole('slider', {name:'停止工作月份'})).toBeVisible()
    await page.getByRole('slider', {name:'逐月查看资产路径'}).focus()
    await page.keyboard.press('Home')
    await expect(page.getByRole('slider', {name:'逐月查看资产路径'})).toHaveAttribute('aria-valuenow','0')
    await checkLayout(page, info, '已保存方案')
  })

  await test.step('录入工资、消费、两笔闲置回款和单独支付的费用', async () => {
    await openPage(page, '记录与复盘')
    await addEntry(page, {kind:'income',date:'2026-11-22',amount:'20000'})
    await addEntry(page, {kind:'expense',date:'2026-11-22',amount:'200'})
    await addEntry(page, {kind:'resale',date:'2026-11-22',amount:'7900',item:'验收相机',cost:'10000'})
    await addEntry(page, {kind:'resale',date:'2026-11-22',amount:'2500',item:'验收镜头',cost:'2000'})
    const saleRow = page.getByRole('article').filter({ has: page.getByRole('heading', {name:'验收相机'}) })
    await saleRow.getByRole('button', {name:'登记相关费用'}).click()
    const form = page.getByRole('dialog')
    await form.getByLabel('日期', {exact:true}).fill('2026-11-22')
    await form.getByLabel('金额（元）', {exact:true}).fill('50')
    await form.getByRole('button', {name:'保存记录'}).click()
    await expect(saleRow.getByText('历史买卖差额 −¥2,150')).toBeVisible()
    await expect(page.getByText('+¥30,150', {exact:true}).first()).toBeVisible()
    await page.getByLabel('记账日期').fill('2026-11-22')
    await page.getByRole('button', {name:'标为记录完成'}).click()
    await expect(page.getByRole('button', {name:'撤销完成标记'})).toBeVisible()
    const state = await realState(page)
    expect(state?.transactions).toHaveLength(5)
    expect(state?.completedDates).toContain('2026-11-22')
    const sale = state?.transactions.find(row => row.itemName === '验收相机')
    expect(state?.transactions.find(row => row.relatedResaleId === sale?.id)?.amountFen).toBe(5_000)
  })

  await test.step('确认日终余额，核对真实变化与未归因差额', async () => {
    await addSnapshot(page)
    await expect(page.getByText(/未归因/).first()).toBeVisible()
    await expect(page.getByText('+¥1,000', {exact:true})).toBeVisible()
    await expect(page.getByText('¥141,150', {exact:true}).first()).toBeVisible()
    await addEntry(page, {kind:'expense',date:'2026-11-24',amount:'220',note:'快照后测试消费'})
    const latest = page.getByRole('article').filter({hasText:'快照后测试消费'})
    await latest.getByRole('button',{name:'编辑 餐饮'}).click()
    const entryForm = page.getByRole('dialog')
    await entryForm.getByLabel('金额（元）',{exact:true}).fill('200')
    await entryForm.getByRole('button',{name:'保存记录'}).click()
    await page.getByRole('button', {name:'资产复盘',exact:true}).click()
    await expect(page.getByText('¥140,950',{exact:true})).toBeVisible()
    await checkLayout(page, info, '月度复盘')
    await page.reload()
    const state = await realState(page)
    expect(state?.snapshots).toHaveLength(2)
    expect(state?.snapshots.find(row => row.asOfDate === '2026-11-22')?.financialAssetsFen).toBe(14_115_000)
  })

  await test.step('导出备份，拦截损坏的文件，整体恢复', async () => {
    const before = await realState(page)
    const backup = await exportBackup(page, info)
    const {exportedAt, ...payload} = JSON.parse(backup.toString('utf8'))
    expect(exportedAt).toBeTruthy()
    expect(payload).toEqual(before)
    const modal = page.getByRole('dialog')
    const upload = modal.locator('input[type=file]')
    await upload.setInputFiles({name:'broken.json',mimeType:'application/json',buffer:Buffer.from('{')})
    await expect(modal.getByText(/格式|无效|有效的 JSON/).first()).toBeVisible()
    expect(await realState(page)).toEqual(before)
    await page.keyboard.press('Escape')
    await openPage(page, '记录与复盘')
    await page.getByRole('button', {name:'日常流水',exact:true}).click()
    await page.getByRole('button', {name:'删除 验收相机'}).click()
    await expect(page.getByText(/关联费用会解除关联/)).toBeVisible()
    await page.getByRole('button', {name:'确认删除'}).click()
    const changed = await realState(page)
    expect(changed?.transactions).toHaveLength(5)
    expect(changed?.transactions.find(row=>row.category==='出售费用')?.relatedResaleId).toBeUndefined()
    await page.getByRole('button', {name:'数据管理',exact:true}).click()
    await upload.setInputFiles({name:'diqi-backup.json',mimeType:'application/json',buffer:backup})
    await modal.getByRole('button', {name:'确认恢复'}).click()
    await page.reload()
    expect(await realState(page)).toEqual(before)
  })

  await test.step('虚构演示与真实方案隔离', async () => {
    await openPage(page, '我的底气')
    const before = await realState(page)
    await page.getByRole('button', {name:'载入演示',exact:true}).first().click()
    await expect(page.getByText('虚构示例 · 演示模式', {exact:true})).toBeVisible()
    await checkLayout(page, info, '虚构演示')
    await page.getByRole('button', {name:'数据管理',exact:true}).click()
    await expect(page.getByRole('button', {name:'导出 JSON'})).toBeDisabled()
    await page.keyboard.press('Escape')
    await page.getByRole('button', {name:'退出演示',exact:true}).first().click()
    expect(await realState(page)).toEqual(before)
  })
  expect(errors).toEqual([])
})
