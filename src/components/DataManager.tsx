import { useEffect, useRef, useState } from 'react'
import { ArchiveRestore, Download, FileJson, FolderLock, Trash2, Upload, X } from 'lucide-react'
import { MAX_BACKUP_BYTES, type Repository } from '../storage'
import { type AppState, type Mode } from '../domain/types'

type Props = {state:AppState; mode:Mode; today:string; repo:Repository; locked:boolean;
  replace:(state:AppState)=>boolean; clear:()=>boolean; close:()=>void; showDemo:()=>void}

export default function DataManager({state,mode,today,repo,locked,replace,clear,close,showDemo}:Props) {
  const selectedFile = useRef(0)
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [candidate,setCandidate] = useState<AppState|null>(null)
  const [clearing,setClearing] = useState(false)
  const [message,setMessage] = useState('')
  const [error,setError] = useState('')
  const demo = mode === 'demo'
  useEffect(()=>{dialog.current?.showModal()},[])
  async function pick(file?:File) {
    const selection = ++selectedFile.current
    setError(''); setMessage(''); setCandidate(null); setClearing(false)
    if (!file || demo) return
    try {
      if (file.size > MAX_BACKUP_BYTES) throw new Error('文件超过 4 MiB，请选择较小的完整备份。')
      const candidate = repo.parseImport(await file.text(),today)
      if (selection === selectedFile.current) setCandidate(candidate)
    } catch(e) {if (selection === selectedFile.current) setError(e instanceof Error ? e.message : '备份读取失败。')}
  }
  function download() {
    if (demo || locked) return
    try {
      const url=URL.createObjectURL(new Blob([repo.export(state,today)],{type:'application/json'}))
      const a=document.createElement('a'); a.href=url; a.download='底气-'+today+'.json'
      document.body.append(a); a.click(); a.remove(); window.setTimeout(()=>URL.revokeObjectURL(url),1000)
      setMessage('已生成完整 JSON 备份。'); setError('')
    } catch(e) {setError(e instanceof Error ? e.message : '导出失败。')}
  }
  return <dialog className="data-dialog" ref={dialog} onCancel={close} aria-labelledby="data-title">
    <div className="dialog-head"><div className="data-icon"><FolderLock size={23}/></div><button className="icon-button" aria-label="关闭" onClick={close}><X size={20}/></button></div>
    <h2 id="data-title">数据管理</h2>
    <p className="muted">数据保存在当前浏览器，请定期导出备份。</p>
    {demo && <div className="notice"><strong>当前为虚构示例</strong><p>请退出演示后管理你的真实数据。</p><button className="btn secondary" onClick={showDemo}>退出演示</button></div>}
    <div className="backup-stats"><span><b>{state.transactions.length}</b> 笔流水</span><span><b>{state.snapshots.length}</b> 份资产快照</span><span><b>{state.completedDates.length}</b> 个完成日</span></div>
    <div className="backup-action"><div><strong><FileJson size={16}/>完整数据备份</strong><small>保存方案、基准、流水和快照</small></div><button className="btn secondary" disabled={demo||locked} onClick={download}><Download size={15}/>导出 JSON</button></div>
    <div className="backup-action"><div><strong><ArchiveRestore size={16}/>从备份恢复</strong><small>选择 JSON 文件，确认后整体替换</small></div>
    <button className="btn secondary" disabled={demo} onClick={()=>input.current?.click()}><Upload size={15}/>导入备份</button>
    <input ref={input} type="file" aria-label="选择 JSON 备份" accept="application/json,.json" hidden disabled={demo} onChange={event=>{void pick(event.target.files?.[0]);event.target.value=''}}/></div>
    {candidate && <div className="notice"><strong>整体恢复将覆盖当前真实数据</strong><p>备份包含 {candidate.transactions.length} 笔流水、{candidate.snapshots.length} 份快照、{candidate.completedDates.length} 个完成日和 {candidate.currentPlan ? 1 : 0} 个当前方案。</p>
      <div className="button-row"><button className="btn primary" onClick={()=>{if(replace(candidate)){setCandidate(null);setMessage('备份已恢复。')}else setError('恢复失败，请检查本地存储状态。')}}>确认恢复</button><button className="btn secondary" onClick={()=>setCandidate(null)}>取消</button></div></div>}
    <div className="backup-action danger-row"><strong>清空真实数据</strong><button disabled={demo} className="icon-button danger" aria-label="清空真实数据" onClick={()=>{setClearing(true);setCandidate(null);setMessage('');setError('')}}><Trash2 size={17}/></button></div>
    {clearing && <div className="notice warn"><strong>确认清空这个浏览器中的全部真实数据？</strong><p>包括方案、基准、流水和快照。建议先导出备份。</p><div className="button-row"><button className="btn danger-button" onClick={()=>{if(clear()){setClearing(false);setMessage('真实数据已清空。')}else setError('清空失败，请检查本地存储状态。')}}>确认清空</button><button className="btn secondary" onClick={()=>setClearing(false)}>取消</button></div></div>}
    {error && <p className="form-error" role="alert">{error}</p>}{message && <p className="success-text" role="status">{message}</p>}
  </dialog>
}
