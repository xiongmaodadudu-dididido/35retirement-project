import { useEffect, useState } from 'react'
import { ArrowLeftRight, ArrowUpRight, BookOpen, ChartNoAxesCombined, ChevronRight, Database, FlaskConical, LayoutDashboard, LockKeyhole, X } from 'lucide-react'
import DashboardPage from './features/Dashboard'
import PlanPage from './features/Plan'
import RecordsPage from './features/Records'
import DataManager from './components/DataManager'
import { Repository, emptyState } from './storage'
import { createDemo } from './demo'
import { shanghaiToday } from './domain/dates'
import type { AppState, Page, Mode } from './domain/types'

const pages = [
  {id:'dashboard', name:'我的底气', icon:LayoutDashboard},
  {id:'plan', name:'目标与方案',icon:ChartNoAxesCombined},
  {id:'records', name:'记录与复盘',icon:BookOpen},
] as const
const repo = new Repository({
  getItem: key => window.localStorage.getItem(key),
  setItem: (key,value) => window.localStorage.setItem(key,value),
})
function pageFromHash():Page {
  const slug = location.hash.slice(1)
  return pages.find(p => p.id === slug)?.id ?? 'dashboard'
}
function getMode():Mode {
  try { return sessionStorage.getItem('diqi.view') === 'demo' ? 'demo' : 'real' }
  catch { return 'real' }
}
function message(e:unknown) {return e instanceof Error ? e.message : '数据读取失败，请检查浏览器存储权限。'}
function read(mode:Mode,today:string) {
  try {return {state:repo.load(mode,today) ?? (mode==='demo'?createDemo(today):emptyState()),mode,locked:false,error:''}}
  catch(e) {return {state:emptyState(),mode,locked:true,error:message(e)}}
}
function Brand() {return <div className="brand"><img width="42" height="42" alt="" src="/mark.svg"/><div><strong>底气</strong><small>工作选择权规划</small></div></div>}
export default function App(){
  const [today,setToday] = useState(shanghaiToday)
  const [data,setData] = useState(()=>read(getMode(),today))
  const [page,setPage] = useState<Page>(pageFromHash)
  const [manage,setManage] = useState(false)
  const [epoch,setEpoch] = useState(0)
  const [error,setError] = useState('')
  const {state,mode,locked}=data
  const demo=mode==='demo'
  useEffect(()=>{
    const hash=()=>{setPage(pageFromHash());window.scrollTo(0,0)}
    const sync=()=>setToday(shanghaiToday())
    const timer=window.setInterval(sync,30_000)
    window.addEventListener('hashchange',hash);window.addEventListener('focus',sync)
    return ()=>{window.clearInterval(timer);window.removeEventListener('hashchange',hash);window.removeEventListener('focus',sync)}
  },[])
  function navigate(p:Page){
    if(location.hash!=='#'+p) location.hash=p
    setPage(p);window.scrollTo(0,0)
  }
  function save(next:AppState,replace=false) {
    if(locked && !replace){setError('本地数据需要恢复。请打开数据管理并选择有效的备份。');return false}
    try {
      repo.save(mode,next,today)
      setData({mode,state:next,error:'',locked:false});setError('')
      if(replace) setEpoch(e=>e+1)
      return true
    } catch(e) {setError(message(e));return false}
  }
  function update(fn:(s:AppState)=>AppState){
    try{return save(fn(state))}catch(e){setError(message(e));return false}
  }
  function toggleDemo(){
    const next:Mode=demo?'real':'demo'
    const loaded=read(next,today)
    setData(loaded);setError('');setManage(false);setEpoch(e=>e+1);navigate('dashboard')
    try {sessionStorage.setItem('diqi.view',next)} catch { /* The current view still works without session storage. */ }
  }
  const props={state,today,update,navigate}
  const links=pages.map(({id,name,icon:Icon})=><a key={id} className={'nav-link'+(page===id?' active':'')} href={'#'+id} aria-current={page===id?'page':undefined} aria-label={name} onClick={event=>{event.preventDefault();navigate(id)}}><Icon size={19}/><span>{name}</span>{page===id && <span className="active-dot" aria-hidden="true"/>}</a>)
  return <div className="app-layout">
    <aside className="sidebar" aria-label="侧栏"><Brand/>
      <nav className="desktop-nav" aria-label="主导航">{links}</nav>
      <div className="sidebar-foot">
        <button className={'demo-shortcut'+(demo?' is-demo':'')} onClick={toggleDemo} aria-label={demo?'退出演示':'载入演示'}><FlaskConical size={16}/>{demo?'退出演示':'载入演示'}<ArrowUpRight size={14}/></button>
        <button className="data-shortcut" onClick={()=>setManage(true)} aria-label="数据管理"><Database size={17}/> 数据管理<ChevronRight size={15}/></button>
        <div className="local-status"><i/>{demo?'虚构示例空间':'浏览器本地保存'}</div>
      </div>
    </aside>
    <div className="mobile-brandbar"><Brand/><div>
      <button className="icon-button" aria-label={demo?'退出演示':'载入演示'} onClick={toggleDemo}><FlaskConical size={19}/></button>
      <button className="icon-button" aria-label="数据管理" onClick={()=>setManage(true)}><Database size={19}/></button>
    </div></div>
    <main id="main-content" className="workspace-main">
      {demo && <div className="demo-banner"><span><FlaskConical size={15}/>虚构示例 · 演示模式</span><button onClick={toggleDemo}>返回真实数据 <ArrowLeftRight size={14}/></button></div>}
      {(error||data.error) && <div className="app-alert" role="alert"><span>{error||data.error}</span>{locked?<button onClick={()=>setManage(true)}>数据管理</button>:<button aria-label="关闭提示" onClick={()=>setError('')}><X size={15}/></button>}</div>}
      <div key={mode+'-'+epoch+'-'+today.slice(0,7)} className="page-container">
        {page==='dashboard' && <DashboardPage {...props} demo={demo} toggleDemo={toggleDemo}/>}
        <div hidden={page!=='plan'}><PlanPage {...props}/></div>
        {page==='records' && <RecordsPage {...props}/>}
      </div>
      <footer className="main-footer"><LockKeyhole size={13}/> 数据保存在当前浏览器，请定期导出备份。</footer>
    </main>
    <nav className="mobile-nav" aria-label="主导航">{links}</nav>
    {manage && <DataManager state={state} mode={mode} today={today} repo={repo} locked={locked} replace={s=>!demo&&save(s,true)} clear={()=>!demo&&save(emptyState(),true)} close={()=>setManage(false)} showDemo={toggleDemo}/>}
  </div>
}
