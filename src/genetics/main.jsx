import { t, displayName, errorText, geneCount, networkCounts } from '../i18n.js'
import LanguageSwitch, { useLanguage } from '../LanguageSwitch.jsx'
import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { AlertTriangle, ArrowRight, Check, CircleDot, Copy, Dna, Download, FilePlus2, GitMerge,
  Layers3, Network, Plus, Redo2, RotateCcw, Trash2, Undo2, Upload, Users, Waves, X } from 'lucide-react'
import { command, observe } from '../client.js'
import { download } from '../editor/api'
import { cross, duplicate, genomeKey, mutate, newGene, newGenome, synthesize } from './genome.js'
import { examples } from './examples.js'
import Inspector, { IconButton, Select } from './Inspector.jsx'
import BodyMap from './BodyMap.jsx'
import Population from '../population/Population.jsx'
import '../styles.css'
import './genetics.css'
import '../population/population.css'

window.name = 'tadpole-genetics'
const backupKey = 'opentadpole.beforeGenesis.v1'

function initial() {
  try {
    const data = JSON.parse(localStorage.getItem(genomeKey))
    if (data?.items?.[data.index]) {
      data.items.forEach(synthesize)
      return data
    }
  } catch {
    return { items: examples(), index:0, failed:true }
  }
  return {items:examples(),index:0}
}
function Dialog({ title, close, children }) {
  const ref = useRef()
  useEffect(()=>{
    ref.current.showModal()
  },[])
  return <dialog ref={ref} aria-label={title} onCancel={close}>
    <div className="gen-row"><h2>{title}</h2><IconButton title={t('Закрыть')} icon={X} onClick={close}/></div>{children}
  </dialog>
}

function Crossing({ library, create }) {
  const a = library.items[library.index]
  const choices = Object.fromEntries(library.items.map((g,i)=>[i,g.name]).filter(([i])=>i!==library.index))
  const [partner,setPartner]=useState(Object.keys(choices)[0])
  const b = library.items[partner]
  const [cut,setCut]=useState(21)
  const child = b && cross(a,b,cut)
  const firstCount = child?.genes.filter(g=>g.along<cut).length || 0
  const secondCount = (child?.genes.length || 0) - firstCount
  return <>
    <p>{t('От «{0}» потомок получит гены со стороны носа, от второго родителя — со стороны хвоста. Совпадающие записи учитываются один раз.',displayName(a.name))}</p>
    {b && <Select title={t('Второй родитель')} value={partner} options={choices} change={setPartner} format={displayName}/>}
    {child ? <>
      <label>{t('Граница на оси нос → хвост ·')} {cut}%
        <input type="range" min="0" max="100" step=".1" value={cut} onChange={e=>setCut(+e.target.value)}/>
      </label>
      <p>{t('Первый родитель ·')} {firstCount}　{t('Второй ·')} {secondCount}</p>
      <div className="cross-preview">{child.genes.map(g=><span key={g.id} className={g.along<cut?'':'purple'}>{displayName(g.label)}</span>)}</div>
      {(!firstCount || !secondCount) && <p className="gen-warn">{t('Сдвиньте границу или выберите другую пару, чтобы наследовать гены обоих родителей.')}</p>}
      <button className="primary wide-gen" disabled={!firstCount || !secondCount} onClick={()=>create(child)}>{t('Создать потомка ·')} {geneCount(child.genes.length)}</button>
    </> : <p>{t('Добавьте второй геном в библиотеку.')}</p>}
  </>
}

function Transfer({ result, restore, close, done }) {
  const [session,setSession] = useState()
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const [sent,setSent] = useState(false)
  useEffect(()=>{observe('project').then(setSession).catch(e=>setError(e.message))},[])
  async function submit() {
    setBusy(true)
    try {
      const current = {topology:session.project.topology,manual:session.settings.manual}
      const next = restore ? JSON.parse(localStorage.getItem(backupKey)) : {topology:result.net,manual:false}
      if (!next?.topology) throw Error('Копия сети не найдена')
      // Check storage before replacing a live circuit. The server checks its revision too.
      const previous = localStorage.getItem(backupKey)
      localStorage.setItem(backupKey,JSON.stringify(current))
      try {
        await command('topology',{topology:next.topology,revision:session.project.revision})
      } catch (e) {
        if (previous) localStorage.setItem(backupKey,previous)
        else localStorage.removeItem(backupKey)
        throw e
      }
      if (current.manual !== next.manual) await command('settings',{manual:next.manual})
      done(); setSent(true)
    } catch (e) { setError(e.message) }
    finally { setBusy(false) }
  }
  return <Dialog title={sent?t('Сеть передана'):restore?t('Вернуть предыдущую сеть?'):t('Передать в коннектом?')} close={close}>
    {sent ? <>
      <p>{t('Сеть доступна в редакторе и аквариуме. Состояние паузы сохранено.')}</p>
      <a className="gen-open" href="./connectome.html" target="tadpole-connectome" onClick={close}>{t('Открыть редактор')} <ArrowRight size={15}/></a>
    </> : <>
      {!restore && <p><b>{t('Нейронов')} {result.net.neurons.length} {t('· Синапсов')} {result.net.synapses.length} {t('· Ганглиев')} {result.net.ganglia.length}</b></p>}
      <p>{t('Это заменит общую сеть симуляции и редактора')}{restore?'':' ' + t('и включит управление от сети')}{t('. Предыдущая сеть сохранится в браузере до следующей передачи.')}</p>
      {!restore && !!result.missed.length && <p className="gen-warn">{t('Отростков без цели ·')} {result.missed.length}{t('. Они не создадут синапсов.')}</p>}
      <button className="primary wide-gen" disabled={!session || busy || !!error} onClick={submit}>{restore?t('Восстановить'):t('Заменить сеть')}</button>
    </>}
    {error && <p role="alert" className="gen-warn">{errorText(error)}</p>}
  </Dialog>
}

function App() {
  const [library,setLibrary] = useState(initial)
  const [population,setPopulation] = useState(location.hash==='#population')
  useLanguage(population ? 'Популяция' : 'Генетика')
  const [visited,setVisited] = useState(population)
  const [running,setRunning] = useState(false)
  const tabs = <div className="gen-tabs">
    <button aria-pressed={!population} onClick={()=>switchTab(false)}><Dna size={19}/>{t('Генетика')}</button>
    <button aria-pressed={population} onClick={()=>switchTab(true)}><Users size={18}/>{t('Популяция')}{running && <i/>}</button>
  </div>
  function switchTab(open) {
    setMode('')
    if (open) setVisited(true)
    setPopulation(open)
    window.history.replaceState(null,'',open?'#population':'#genetics')
  }
  const { items, index } = library, genome=items[index]
  const [selected,setSelected] = useState(genome.genes[0]?.id)
  const [base,setBase] = useState()
  const [active,setActive] = useState(0)
  const [mode,setMode] = useState('')
  const [compiled,setCompiled] = useState(false)
  const [dialog,setDialog] = useState('')
  const [strength,setStrength] = useState(5)
  const [error,setError]=useState('')
  const [storageError,setStorageError]=useState('')
  const [hasBackup,backup]=useState(()=>{try{return !!localStorage.getItem(backupKey)}catch{return false}})
  const undo=useRef([]), redo=useRef([]), file=useRef(), inspector=useRef(), history=useRef()
  const [result,setResult] = useState(()=>synthesize(genome))
  const gene=genome.genes.find(g=>g.id===selected)
  const missed=new Set(result.missed.map(p=>p.gene))
  useEffect(()=>{
    if (library.failed) { setStorageError('Хранилище недоступно или данные повреждены. Экспортируйте геном перед выходом.');return }
    try { localStorage.setItem(genomeKey,JSON.stringify(library)); setStorageError('') }
    catch { setStorageError('Геном не сохранён. Экспортируйте JSON перед выходом.') }
  },[library])
  function choose(key,n) {
    setSelected(key);setBase(key?null:n);setActive(0);setMode('')
    inspector.current?.scrollTo(0,0)
  }
  function change(next, key, merge=false) {
    try {
      const built = synthesize(next.items[next.index])
      if (!merge) {
        undo.current.push({library,selected})
        if (undo.current.length>60) undo.current.shift()
      }
      redo.current=[]
      setLibrary(next);setResult(built);setCompiled(false);setError('')
      if (key !== selected || next.index!==index) choose(key)
      return true
    } catch(e) {setDialog('');setError(e.message);return false}
  }
  function update(patch,key=selected,merge=false) {
    const next=items.slice()
    next[index]={...genome,...patch}
    return change({...library,items:next},key,merge)
  }
  function edit(key,patch,merge=false) {
    return update({genes:genome.genes.map(g=>g.id===key?{...g,...patch}:g)},key,merge)
  }
  function add(g) {
    if (update({genes:[...genome.genes,g]},g.id)) {
      requestAnimationFrame(()=>document.querySelector('.gene-list [aria-current=true]')?.scrollIntoView({block:'nearest'}))
    }
  }
  function create(g) {
    const name=g.name.slice(0,148) || 'Без названия'
    let unique=name
    for(let i=2;items.some(item=>item.name===unique);i++) unique=name+' ('+i+')'
    if (change({...library,index:items.length,items:[...items,{...g,name:unique}]},g.genes[0]?.id)) {
      setDialog('')
      switchTab(false)
    }
  }
  function rewind(back) {
    const from = back?undo:redo, to=back?redo:undo
    if (!from.current.length) return
    const saved=from.current.pop()
    to.current.push({library,selected})
    setLibrary(saved.library);setResult(synthesize(saved.library.items[saved.library.index]))
    choose(saved.selected);setCompiled(false);setError('')
  }
  history.current = rewind
  useEffect(()=>{
    const key=e=>{
      if(e.key==='Escape')setMode('')
      if (location.hash!=='#population' && !document.querySelector('dialog[open]') && (e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='z' && !e.target.closest('input,select')) {
        e.preventDefault();history.current(!e.shiftKey)
      }
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  },[])
  function alter(all=false) {
    const genes=genome.genes.map(g=>all || g.id===selected ? mutate(g,strength,crypto.getRandomValues(new Uint32Array(1))[0]):g)
    if (update({genes})) setDialog('')
  }
  async function upload(e) {
    const item=e.target.files[0];e.target.value=''
    if (!item) return
    try {
      const data=JSON.parse(await item.text())
      synthesize(data)
      create(data)
    } catch(e){setError('Ошибка импорта. '+e.message)}
  }
  const placement=type=>{
    setCompiled(false);setMode(mode===type?'':type)
    if (type && window.innerWidth<=700) document.querySelector('.gene-map')?.scrollIntoView({block:'nearest'})
  }
  const status = errorText(storageError || error)
  const setProjection=i=>{setActive(i);setMode('')}
  return <div className="genetics">
    <header className="topbar"><div className="top-inner">
      <div className="identity"><img src="./tadpole.svg" alt="" /><span>Open<span className="brand-bold">Tadpole</span></span></div>
      <a href="./" target="tadpole-simulation" aria-label={t('Симуляция')} className="page-link"><Waves size={16}/> <span>{t('Симуляция')}</span></a>
      <a href="./connectome.html" target="tadpole-connectome" aria-label={t('Коннектом')} className="page-link"><Network size={16}/><span>{t('Коннектом')}</span></a>
      <LanguageSwitch/>
      {population ? <div className="gen-saved">{running?t('Идут испытания'):t('Лаборатория отбора')}</div> : <>
      <div className="gen-saved">{!status && <><Check size={14}/>{t('Сохранено в браузере')}</>}</div>
      <IconButton title={t('Отменить')} icon={Undo2} disabled={!undo.current.length} onClick={()=>rewind(true)}/>
      <IconButton title={t('Повторить')} icon={Redo2} disabled={!redo.current.length} onClick={()=>rewind(false)}/>
      <IconButton title={t('Импорт генома JSON')} icon={Upload} onClick={()=>file.current.click()}/>
      <input hidden ref={file} type="file" accept=".json,application/json" onChange={upload}/>
      <IconButton title={t('Экспорт генома JSON')} icon={Download} onClick={()=>download('genome.json',JSON.stringify(genome,null,2))}/>
      </>}
    </div></header>
    {visited && <Population visible={population} tabs={tabs} library={library} openGenome={create} onRunning={setRunning}/>}
    <div className="gen-work" style={population?{display:'none'}:undefined}>
      <div className="gen-heading">
        {tabs}
        <div className="gen-metrics"><b>{geneCount(genome.genes.length)}</b> <span>→</span> {networkCounts(result.net)}</div>
        {hasBackup && <IconButton title={t('Вернуть предыдущую сеть')} icon={RotateCcw} onClick={()=>setDialog('restore')}/>}
        <button className={compiled?'primary':''} onClick={()=>{setMode('');if(compiled)setDialog('send');else setCompiled(true)}}>
          {compiled?<ArrowRight size={16}/>:<Network size={16}/>}{compiled?t('В коннектом'):t('Собрать сеть')}
        </button>
      </div>
      <div className="gen-layout">
        <section className="gen-library panel">
          <div className="gen-section">
            <div className="gen-row"><h3>{t('Геном')}</h3>
              <IconButton title={t('Новый геном')} icon={FilePlus2} onClick={()=>create(newGenome())}/>
              <IconButton title={t('Создать копию генома')} icon={Copy} onClick={()=>create({...structuredClone(genome),name:genome.name.slice(0,150)+' · копия'})}/>
              <IconButton title={t('Удалить геном')} icon={Trash2} disabled={items.length<2} onClick={()=>setDialog('delete')}/>
            </div>
            <select className="gen-select" aria-label={t('Выбрать геном')} value={index} onChange={e=>{
              const i=+e.target.value
              setLibrary({...library,index:i});setResult(synthesize(items[i]));choose(items[i].genes[0]?.id);setCompiled(false)
            }}>{items.map((g,i)=><option key={i} value={i}>{displayName(g.name) || t('Без названия')}</option>)}</select>
            <div className="gen-row editing"><button onClick={()=>setDialog('name')}>{t('Переименовать')}</button>
              <button onClick={()=>setDialog('examples')}>{t('Примеры')}</button></div>
          </div>
          <div className="gen-section gene-tools">
            <div className="gen-row"><h3>{t('Гены ·')} {genome.genes.length}</h3></div>
            <div className="gen-row">
              <button aria-pressed={mode==='neuron'} onClick={()=>placement('neuron')}><Plus size={14}/>{t('Нейрон')}</button>
              <button aria-pressed={mode==='ganglion'} onClick={()=>placement('ganglion')}><Plus size={14}/>{t('Ганглий')}</button>
            </div>
          </div>
          <div className="gene-list">
            {!genome.genes.length && <p>{t('Разместите ген на карте или выберите базовый нейрон.')}</p>}
            {genome.genes.map((g,i)=><button key={g.id} aria-current={g.id===selected} onClick={()=>choose(g.id)}>
              <small>{String(i+1).padStart(2,'0')}</small>
              {g.type==='ganglion'?<Layers3 className="purple" size={16}/>:<CircleDot className={g.anchor?'blue':''} size={16}/>}
              <span>{displayName(g.label) || t('Без названия')}<small>↕ {+g.along.toFixed(1)}　↔ {+g.across.toFixed(1)}</small></span>
              {missed.has(g.id)?<AlertTriangle size={14} className="gen-warn"/>:<small>↗ {g.axons.length}</small>}
            </button>)}
          </div>
          <div className="gen-section variation">
            <button disabled={!genome.genes.length} onClick={()=>setDialog('mutate')}><Dna size={15}/>{t('Мутации')}</button>
            <button disabled={!genome.genes.length} onClick={()=>setDialog('cross')}><GitMerge size={15}/>{t('Скрестить')}</button>
          </div>
        </section>
        <BodyMap genome={genome} result={result} compiled={compiled} setCompiled={v=>{setCompiled(v);setMode('')}}
          selected={selected} active={active} mode={mode} setMode={setMode} select={choose}
          place={(type,at)=>add(newGene(type,at))} move={edit} aim={patch=>{
            if (gene && active>=0)edit(gene.id,{axons:gene.axons.map((a,i)=>i===active?{...a,...patch}:a)})
          }}/>
        <section className="gen-inspector panel" ref={inspector}>
          {!!result.missed.length && <button className="missing-links" onClick={()=>{
            const p=result.missed.find(p=>p.gene!==selected || p.index!==active) || result.missed[0]
            choose(p.gene);setActive(p.index)
            requestAnimationFrame(()=>inspector.current?.querySelector('.axon.expanded')?.scrollIntoView({block:'nearest'}))
          }}><AlertTriangle size={14}/>{t('Без цели ·')} {result.missed.length}<ArrowRight size={14}/></button>}
          <Inspector key={index+':'+selected} gene={gene} base={base} addBase={n=>add(newGene('neuron',null,n.id))}
            active={active} setActive={setProjection} result={result} mode={mode} setMode={placement}
            update={patch=>edit(selected,patch)} duplicate={()=>add(duplicate(gene))} mutate={()=>setDialog('mutate-gene')}
            remove={()=>{const genes=genome.genes.filter(g=>g.id!==selected);update({genes},genes[0]?.id);choose(genes[0]?.id)}}/>
        </section>
      </div>
      {status && <div role="alert" className="gen-error">{status}<IconButton title={t('Закрыть')} icon={X} onClick={()=>setError('')}/></div>}
    </div>
    {dialog==='name' && <Dialog title={t('Имя генома')} close={()=>setDialog('')}><form onSubmit={e=>{e.preventDefault();const name=e.target.elements.genomeName.value.trim();if(name!==displayName(genome.name))update({name});setDialog('')}}>
      <input aria-label={t('Имя генома')} name="genomeName" required maxLength={160} defaultValue={displayName(genome.name)}/>
      <button className="primary wide-gen">{t('Сохранить')}</button></form></Dialog>}
    {dialog==='examples' && <Dialog title={t('Новый геном из примера')} close={()=>setDialog('')}>
      {examples().map(g=><button key={g.name} className="wide-gen" onClick={()=>create(g)}>{displayName(g.name)} · {geneCount(g.genes.length)}</button>)}
    </Dialog>}
    {dialog==='delete' && <Dialog title={t('Удалить геном?')} close={()=>setDialog('')}>
      <p>{displayName(genome.name)} · {geneCount(genome.genes.length)}</p>
      <button className="wide-gen" onClick={()=>{
        const remaining=items.filter((_,i)=>i!==index)
        change({...library,index:0,items:remaining},remaining[0].genes[0]?.id);setDialog('')
      }}>{t('Удалить из библиотеки')}</button>
    </Dialog>}
    {dialog.startsWith('mutate') && <Dialog title={dialog==='mutate'?t('Мутация генома'):t('Мутация гена')} close={()=>setDialog('')}>
      <p>{displayName(dialog==='mutate'?genome.name:gene.label)} {t('· небольшие случайные изменения координат, параметров и отростков. Базовые нейроны остаются на месте.')}</p>
      <label>{t('Сила мутации ·')} {strength}%<input type="range" min="1" max="30" step="1" value={strength} onChange={e=>setStrength(+e.target.value)}/></label>
      <button className="primary wide-gen" onClick={()=>alter(dialog==='mutate')}>{t('Применить мутацию')}</button>
    </Dialog>}
    {dialog==='cross' && <Dialog title={t('Скрещивание')} close={()=>setDialog('')}><Crossing library={library} create={create}/></Dialog>}
    {['send','restore'].includes(dialog) && <Transfer result={result} restore={dialog==='restore'} close={()=>setDialog('')} done={()=>backup(true)}/>}
  </div>
}
createRoot(document.getElementById('root')).render(<App/>)
