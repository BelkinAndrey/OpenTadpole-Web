import { t, displayName, errorText } from '../i18n.js'
import React, { useEffect, useRef, useState } from 'react'
import { ChevronDown, Copy, Dna, GitMerge, HeartPulse, Play, Plus, RotateCcw, Shuffle,
  SlidersHorizontal, Square, SquareCheck, Timer, Trash2, Trophy, X, Zap } from 'lucide-react'
import { command, observe } from '../client.js'
import { readSettings, settingsKey, survivalSettings } from '../sim/settings.js'
import { cross } from '../genetics/genome.js'
import { IconButton, Select } from '../genetics/Inspector.jsx'
import { addMembers, conditions, crossoverSites, defaults, emptyPool, hueColor, maxPopulation, nextCycle, signature, specimenGenome } from './breeding.js'
import { openPopulation, loadPopulation, savePopulation } from './store.js'
import { evaluate } from './evaluate.js'
import Portrait from './Portrait.jsx'

const label = n => '№'+String(n).padStart(3,'0')
const seconds = n => Number(n.toFixed(1))+' ' + t('с')
const score = (metric,r) => metric==='food' ? r.meals+' ' + t('ед.') : seconds(r.elapsed)
const fresh = (p,key) => p.result?.key===key
function initialPopulation(source) {
  const pool=emptyPool()
  const original=addMembers(pool,source,1,0)
  return addMembers(original,source,pool.options.count-1,pool.options.strength)
}

function Field({title,value,min=1,max,change,disabled}) {
  const [draft,setDraft]=useState(null)
  return <label>{title}
    <input type="number" step={1} min={min} max={max} value={draft ?? value} disabled={disabled}
      onChange={e=>{
        const v=e.target.value
        setDraft(v)
        if (v && Number.isInteger(+v) && +v>=min && +v<=max) change(+v)
      }} onBlur={()=>setDraft(null)} onKeyDown={e=>{if(e.key==='Enter') e.target.blur()}}/>
  </label>
}
function Mark({hue}) {
  return <i className="pop-mark" style={{background:hueColor(hue)}}/>
}

function Specimen({member:p, chosen, sample, queued, testKey, best, options, locked, toggle, action}) {
  const result=fresh(p,testKey)?p.result:null
  const meter=sample || (!queued && result)
  const colour=hueColor(p.look.hue)
  const status=sample ? t('Идёт испытание') : queued ? t('В очереди') : result ? t('Фитнес') : p.result ? t('Другие условия') : t('Без испытания')
  const detail = p.parents.length
    ? p.parents.map((a,i)=><React.Fragment key={a.number}>{i?' × ':''}<Mark hue={a.hue}/>{label(a.number)}</React.Fragment>)
    : displayName(p.genome.name)
  return <article className={'specimen'+(chosen?' picked':'')+(sample?' testing':'')} style={{'--skin':colour}}>
    <button className="specimen-face" aria-pressed={chosen} aria-label={t('Выбрать') + ' '+label(p.number)} onClick={toggle}>
      <span className="specimen-head">
        <Mark hue={p.look.hue}/><b>{label(p.number)}</b><small>{t('Пок.')} {p.generation} {t('· Циклов')} {p.age}</small>
        {best && !queued && !sample && <Trophy className="pop-gold" size={14}/>}
        {chosen?<SquareCheck size={17}/>:<Square size={17}/>}
      </span>
      <Portrait member={p} pose={sample?.pose}/>
      <span className="specimen-lineage"><span title={displayName(p.genome.name)}>{detail}</span>
        <small title={t('Сила мутации при рождении')}>{p.strength?'±'+p.strength+'%':p.parents.length===1?t('Клон'):'0%'}</small>
      </span>
    </button>
    <div className="specimen-result" role="status">
      <div><span>{status}</span>
        <b>{sample ? seconds(sample.elapsed)+' / '+options.seconds+' ' + t('с') : !queued && result ? score(options.metric,result) : '—'}</b>
      </div>
      {sample ? <progress max={options.seconds} value={sample.elapsed} aria-label={t('Прогресс') + ' '+label(p.number)}/> : null}
      {meter ? <small>
        <span><Timer size={12}/>{seconds(meter.elapsed)}</span>
        <span><i/>{meter.meals}</span>
        <span><HeartPulse size={12}/>{Math.ceil(meter.health)}%</span>
        {!sample && <span>{meter.health<=0?t('Гибель'):t('Лимит')}</span>}
      </small> : <small>{t('Генов')} {p.genome.genes.length} · {p.parents.length===2?t('Скрещивание'):p.parents.length?t('Клонирование'):t('Исходная группа')}</small>}
    </div>
    <div className="specimen-tools">
      <button disabled={locked} onClick={()=>action('test')}><Play size={13}/>{t('Испытать')}</button>
      <IconButton title={t('Клонировать') + ' '+label(p.number)} icon={Copy} disabled={locked} onClick={()=>action('clone')}/>
      <IconButton title={t('Открыть геном {0} в Генетике',label(p.number))} icon={Dna} onClick={()=>action('open')}/>
      <IconButton title={t('Удалить') + ' '+label(p.number)} icon={Trash2} disabled={locked} onClick={()=>action('delete')}/>
    </div>
  </article>
}

function BreedingDialog({kind, members, source, options, close, apply}) {
  const ref = useRef()
  const [a,b]=members
  const [count,setCount]=useState(kind==='reset'?options.count:1)
  const [strength,setStrength]=useState(kind==='clone'?0:options.strength)
  const [cut,setCut]=useState(()=>{
    if (kind!=='cross') return 21
    const sites=crossoverSites(a,b)
    return sites.length ? sites[Math.floor(sites.length/2)] : 21
  })
  const title={clone:t('Клонирование'),cross:t('Скрещивание'),delete:t('Удалить из популяции?'),reset:t('Новая популяция')}[kind]
  useEffect(()=>{ref.current.showModal()},[])
  const hybrid=kind==='cross' && cross(a.genome,b.genome,cut)
  const first=hybrid && hybrid.genes.filter(g=>g.along<cut).length
  const second=hybrid && hybrid.genes.length-first
  return <dialog ref={ref} aria-label={title} onCancel={close}>
    <div className="gen-row"><h2>{title}</h2><IconButton icon={X} title={t('Закрыть')} onClick={close}/></div>
    {kind==='reset' ? <p>{t('Текущая популяция и результаты будут заменены. Источник — «{0}». Первая особь получит исходный геном.',displayName(source.name))}</p> :
      <p className="pop-parents">{members.map(p=><span key={p.number}><Mark hue={p.look.hue}/>{label(p.number)}</span>)}</p>}
    {hybrid && <>
      <label>{t('Граница на оси нос → хвост ·')} {+cut.toFixed(2)}%
        <input type="range" min="0" max="100" step=".1" value={cut} onChange={e=>setCut(+e.target.value)}/>
      </label>
      <p>{t('От')} {label(a.number)} · {first}　{t('От')} {label(b.number)} · {second}</p>
      {(!first || !second) && <p className="gen-warn">{t('Для скрещивания нужны гены от обеих особей. Переместите границу или выберите другую пару.')}</p>}
    </>}
    {kind!=='delete' && <><Field title={t('Количество')} max={maxPopulation} value={count} change={setCount}/>
      <label>{t('Сила мутации ·')} {strength || 0}%
        <input type="range" min="0" max="30" value={strength} onChange={e=>setStrength(+e.target.value)}/>
      </label>
      {!strength && <p>{t('Без дополнительных мутаций.')}</p>}</>}
    <button className="primary wide-gen" disabled={!!hybrid && (!first || !second)}
      onClick={()=>apply({count,strength,cut})}>
      {{delete:t('Удалить'),clone:t('Создать клонов'),cross:t('Получить потомство'),reset:t('Заменить популяцию')}[kind]}
    </button>
  </dialog>
}

export default function Population({visible, tabs, library, openGenome, onRunning}) {
  const [pool,setPool]=useState(null)
  const [sourceIndex,sourceChange]=useState(library.index)
  const source=library.items[sourceIndex] || library.items[library.index]
  const [chosen,setChosen]=useState([])
  const [dialog,show]=useState(null)
  const [error,warn]=useState('')
  const [storageError,storageWarn]=useState(false)
  const [scene,setScene]=useState(readSettings)
  const [sort,setSort]=useState('age')
  const [expanded,expand]=useState(false)
  const [queue,setQueue]=useState([])
  const [progress,setProgress]=useState({})
  const [busy,setBusy]=useState(false)
  const abort=useRef(), db=useRef(), scroller=useRef()
  const [firstGenome]=useState(source)
  useEffect(()=>{
    let closed=false
    async function init() {
      let saved
      try {
        const handle=await openPopulation()
        if (closed) return handle.close()
        db.current=handle
        saved=await loadPopulation(handle)
      } catch { storageWarn(true) }
      if (!closed) {
        try {setPool(saved || initialPopulation(firstGenome))}
        catch(e){setPool(emptyPool());warn(e.message)}
      }
    }
    init()
    return ()=>{closed=true;abort.current?.abort();db.current?.close()}
  },[firstGenome])
  useEffect(()=>{
    if (pool && db.current) savePopulation(db.current,pool).catch(()=>storageWarn(true))
  },[pool])
  useEffect(()=>{
    if (visible) sourceChange(library.index)
  },[visible,library.index])
  useEffect(()=>{
    if (!visible || busy) return
    const update=e=>{ if(e.key===settingsKey) setScene(readSettings()) }
    setScene(readSettings())
    window.addEventListener('storage',update)
    return ()=>window.removeEventListener('storage',update)
  },[visible,busy])
  if (!pool) return visible ? <div className="gen-work"><div className="gen-heading">{tabs}</div>{t('Загрузка популяции…')}</div>:null
  const {members,options:o}=pool
  const test=conditions(o,scene), key=signature(test)
  const scored=members.filter(p=>fresh(p,key))
  const best=scored.reduce((a,b)=>a.result.fitness>=b.result.fitness?a:b,scored[0])
  const mean=scored.length ? seconds(scored.reduce((sum,p)=>sum+p.result.elapsed,0)/scored.length) : '—'
  const selected=chosen.map(n=>members.find(p=>p.number===n)).filter(Boolean)
  const full=members.length===maxPopulation
  const ready=scored.length>0 && scored.length===members.length
  const options=patch=>setPool({...pool,options:{...o,...patch}})
  const highlight=n=>setChosen(chosen.includes(n)?chosen.filter(i=>i!==n):[...chosen,n])
  const presetActive = o.metric===defaults.metric && o.seconds===defaults.seconds &&
    Object.entries(survivalSettings).every(([key,value])=>scene[key]===value)
  async function applySurvival() {
    try {
      if (import.meta.env.VITE_STATIC==='true' && !window.SharedWorker) {
        const settings = {...readSettings(), ...survivalSettings}
        localStorage.setItem(settingsKey, JSON.stringify(settings))
        setScene(settings)
      } else {
        const result = await command('settings', survivalSettings)
        setScene(result.settings)
      }
      setPool(prev=>({...prev,options:{...prev.options,metric:defaults.metric,seconds:defaults.seconds}}))
      warn('')
    } catch (e) { warn(e.message) }
  }
  function commit(next,end=false) {
    setPool(next);setChosen([]);show(null);warn('')
    if (end) {
      setSort('age')
      requestAnimationFrame(()=>scroller.current?.scrollTo({top:scroller.current.scrollHeight}))
    }
  }
  function edit(doEdit,end=false) {
    try {commit(doEdit(),end)} catch(e) {show(null);warn(e.message)}
  }
  function apply({count,strength,cut}) {
    const {kind,group}=dialog
    if (kind==='delete') {
      edit(()=>({...pool,members:members.filter(p=>!group.includes(p))}))
    } else if (kind==='reset') {
      edit(()=>{
        const next=addMembers({...emptyPool(),options:{...o,count,strength}},source,1,0)
        return count>1?addMembers(next,source,count-1,strength):next
      })
    } else edit(()=>addMembers(pool,null,count,strength,group,cut),true)
  }
  function action(kind,group) {
    if (kind==='open') {
      const p=group[0]
      openGenome({...specimenGenome(p),name:label(p.number)+' · '+p.genome.name})
    } else if (kind==='test') start(group,false)
    else show({kind,group})
  }
  async function start(group,automatic) {
    if (abort.current || !group.length) return
    const controller=abort.current=new AbortController()
    const {signal}=controller
    setBusy(true);onRunning(true);warn('');expand(false)
    let current=pool
    let pending=group
    try {
      // Snapshot live settings once for the whole run, including all offspring.
      const settings=import.meta.env.VITE_STATIC==='true' && !window.SharedWorker
        ? readSettings() : (await observe('state')).settings
      signal.throwIfAborted()
      setScene(settings)
      const config=conditions(o,settings), conditionKey=signature(config)
      do {
        setQueue(pending.map(p=>p.number))
        let index=0
        async function work() {
          while (!signal.aborted && index<pending.length) {
            const p=pending[index++], n=p.number
            const report = sample => {
              if (!signal.aborted) setProgress(prev=>({...prev,[n]:sample}))
            }
            report({elapsed:0,meals:0,health:100})
            const result=await evaluate({...config,genome:p.genome,speed:o.speed},signal,report)
            signal.throwIfAborted()
            current={...current,members:current.members.map(m=>m.number===n?{...m,result:{...result,key:conditionKey}}:m)}
            setPool(current)
            setProgress(prev=>({...prev,[n]:undefined}))
            setQueue(prev=>prev.filter(x=>x!==n))
          }
        }
        await Promise.all([work(),work()])
        signal.throwIfAborted()
        if (!automatic) break
        current=nextCycle(current,conditionKey)
        setPool(current);setChosen([])
        pending=current.members.filter(p=>!fresh(p,conditionKey))
      } while (!signal.aborted)
    } catch(e) {
      if (!signal.aborted) warn(e.message)
      controller.abort()
    } finally {
      abort.current=null
      setBusy(false);onRunning(false);setQueue([]);setProgress({})
    }
  }
  const fitness=p=>fresh(p,key)?p.result.fitness:-1
  const ordered=sort==='fitness'?[...members].sort((a,b)=>fitness(b)-fitness(a)) : members
  return <div className="gen-work pop-work" style={visible?undefined:{display:'none'}}>
    <div className="gen-heading">
      {tabs}
      <div className="pop-summary">
        <span>{t('Цикл')} <b>{pool.cycle}</b></span>
        <span title={t('Среднее время до гибели или лимита по завершённым испытаниям')}>{t('Ср. жизнь')} <b>{mean}</b></span>
        <span><Trophy size={14}/> {t('Лучший')} <b>{best?score(o.metric,best.result):'—'}</b></span>
      </div>
      <button className={busy?'pop-stop':'primary'} disabled={!members.length} onClick={()=>busy?abort.current.abort():start(members,o.automatic)}>
        {busy?<Square size={14}/>:<Play size={15}/>}{busy?t('Остановить'):o.automatic?t('Запустить отбор'):t('Испытать всех')}
      </button>
    </div>
    <div className="pop-layout">
      <aside className="panel pop-settings">
        <button className="pop-expand" aria-expanded={expanded} onClick={()=>expand(!expanded)}>
          <SlidersHorizontal size={15}/>{t('Настройки')}
          <span>{o.metric==='life'?t('Жизнь'):t('Еда')} · {o.seconds} {t('с ·')} {o.speed?o.speed+'×':t('Максимум')}</span><ChevronDown size={15}/>
        </button>
        <fieldset disabled={busy} className={expanded?'expanded':''}>
          <div className="gen-section">
            <div className="gen-row"><h3><Dna size={15}/>{t('Исходный геном')}</h3>
              <IconButton icon={RotateCcw} title={t('Новая популяция')} onClick={()=>action('reset',[])}/>
            </div>
            <select className="gen-select" aria-label={t('Исходный геном')} value={sourceIndex} onChange={e=>sourceChange(+e.target.value)}>
              {library.items.map((g,i)=><option key={i} value={i}>{displayName(g.name)}</option>)}
            </select>
            <div className="pop-inputs">
              <Field title={t('Особей')} value={o.count} max={maxPopulation} change={count=>options({count})}/>
              <Field title={t('Мутации, %')} value={o.strength} min={0} max={30} change={strength=>options({strength})}/>
            </div>
            <button className="wide-gen" disabled={full} onClick={()=>edit(()=>addMembers(pool,source,o.count,o.strength),true)}>
              <Plus size={14}/>{t('Добавить особей')}
            </button>
          </div>
          <div className="gen-section">
            <h3><Trophy size={15}/>{t('Фитнес')}</h3>
            <select className="gen-select" aria-label={t('Критерий фитнеса')} value={o.metric}
              onChange={e=>options({metric:e.target.value,seconds:e.target.value==='life'?defaults.seconds:60})}>
              <option value="life">{t('Время жизни')}</option><option value="food">{t('Собранная еда')}</option>
            </select>
            <div className="pop-inputs">
              <Field title={o.metric==='life'?t('Лимит, с'):t('Время, с')} value={o.seconds} max={3600} change={seconds=>options({seconds})}/>
              <Select title={t('Ускорение')} value={o.speed} options={{0:t('Максимум'),1:'1×',5:'5×',10:'10×',20:'20×'}} change={speed=>options({speed:+speed})}/>
            </div>
            <button type="button" className="wide-gen" onClick={applySurvival} disabled={presetActive}
              title={t('Применить к аквариуму стандартные настройки голода, усталости и угроз')}>
              {t('Выживание · 300 с')}
            </button>
            <div className="pop-environment">
              <span>{scene.width} × {scene.height} {t('см · Еда')} {scene.maxFood} {t('· Угрозы')} {scene.threatCount}</span>
              <div className="gen-row">{t('Сценарий')} {o.seed}
                <IconButton icon={Shuffle} title={t('Изменить расстановку пищи и угроз')} onClick={()=>options({seed:o.seed+1})}/>
              </div>
            </div>
            <p>{t('Два испытания параллельно. Стартовые условия одинаковы. При нулевом здоровье испытание завершается.')}</p>
          </div>
          <div className="gen-section">
            <label className="gen-row pop-toggle"><h3><Zap size={15}/>{t('Автономный отбор')}</h3>
              <input role="switch" type="checkbox" checked={o.automatic} onChange={e=>options({automatic:e.target.checked})}/>
            </label>
            <div className="pop-inputs">
              <Field title={t('Ср. жизнь, циклы')} value={o.lifespan} max={Math.floor(maxPopulation/o.births)} change={lifespan=>options({lifespan})}/>
              <Field title={t('Новых за цикл')} value={o.births} max={Math.floor(maxPopulation/o.lifespan)} change={births=>options({births})}/>
            </div>
            <p>{t('Целевой размер ·')} {o.births*o.lifespan}{t('. Лучшие остаются, новые особи рождаются от лидеров. Мутации ·')} {o.strength}%.</p>
            {members.length>o.births*o.lifespan && <p className="gen-warn">{t('После отбора из текущей группы останется')} {o.births*(o.lifespan-1)}.</p>}
            {!o.automatic && <button className="wide-gen" disabled={!ready} onClick={()=>edit(()=>nextCycle(pool,key))}>{t('Следующий цикл')}</button>}
          </div>
        </fieldset>
      </aside>
      <div className="pop-main">
        <div className="pop-tools">
          <h3>{t('Особи')} <b>{members.length}</b></h3>
          <select aria-label={t('Сортировка')} value={sort} onChange={e=>setSort(e.target.value)}>
            <option value="age">{t('По номеру')}</option><option value="fitness">{t('По фитнесу')}</option>
          </select>
          <div className="pop-pick">
            <button onClick={()=>setChosen(chosen.length?[]:members.map(p=>p.number))} disabled={!members.length}>{chosen.length?t('Снять ·') + ' '+chosen.length:t('Выбрать всех')}</button>
            <button disabled={busy || !selected.length} onClick={()=>action('test',selected)} title={t('Испытать выбранных')}><Play size={13}/>{t('Испытать')}</button>
            <button disabled={busy || selected.length!==2 || full} title={t('Выберите двух родителей')} onClick={()=>action('cross',selected)}><GitMerge size={14}/>{t('Скрестить')}</button>
            <IconButton title={t('Удалить выбранных')} disabled={busy || !selected.length} icon={Trash2} onClick={()=>action('delete',selected)}/>
          </div>
        </div>
        <div className="pop-info">
          <span>{busy?t('Осталось испытаний ·') + ' '+queue.length : t('Оценено ·') + ' '+scored.length+' / '+members.length}</span>
          <span>{chosen.length===2?t('Выбрана пара для скрещивания'):chosen.length?t('Выбрано ·') + ' '+chosen.length:t('Для скрещивания выберите две особи')}</span>
        </div>
        {storageError && <p className="gen-warn">{t('Не удалось сохранить популяцию в браузере.')}</p>}
        {error && <div role="alert" className="pop-error">{errorText(error)}<IconButton title={t('Закрыть')} icon={X} onClick={()=>warn('')}/></div>}
        <div className="pop-scroll" ref={scroller}>
          <div className="pop-cards">
            {ordered.map(p=><Specimen key={p.number} member={p} chosen={chosen.includes(p.number)}
              sample={progress[p.number]} queued={queue.includes(p.number)} testKey={key}
              best={best===p} options={o} locked={busy} toggle={()=>highlight(p.number)} action={kind=>action(kind,[p])}/>)}
          </div>
          {!members.length && <div className="gen-empty"><Dna size={34}/><h3>{t('Популяция пуста')}</h3><p>{t('Выберите исходный геном и нажмите «Добавить особей».')}</p></div>}
        </div>
      </div>
    </div>
    {dialog && <BreedingDialog kind={dialog.kind} members={dialog.group} options={o} source={source} apply={apply} close={()=>show(null)}/>}
  </div>
}
