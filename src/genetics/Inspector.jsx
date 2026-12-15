import { t, displayName } from '../i18n.js'
import React, { useState } from 'react'
import { CircleDot, Copy, Crosshair, Dna, LockKeyhole, Plus, Trash2, X } from 'lucide-react'
import { axonFields, cellFields, groupFields, isIntegerField, kinds, newAxon, polarities, signedWeight, targets } from './genome.js'

export function IconButton({ title, icon:Icon, ...props }) {
  return <button type="button" className="gen-icon" title={title} aria-label={title} {...props}><Icon size={15}/></button>
}
export function Select({ title, options, value, change, format=t }) {
  return <label>{title}<select value={value} onChange={e=>change(e.target.value)}>
    {Object.entries(options).map(([v,s])=><option key={v} value={v}>{format(s)}</option>)}
  </select></label>
}
function NumberBox({ name, value, spec, change, disabled }) {
  const [draft,setDraft] = useState(null)
  const [label,min,max,step] = spec
  function input(raw) {
    setDraft(raw)
    const n = Number(raw)
    if (raw !== '' && n >= min && n <= max && (!isIntegerField(name) || Number.isInteger(n))) change(n)
  }
  return <input type="number" aria-label={t(label)} disabled={disabled} step={step} min={min} max={max}
    value={draft ?? Number(value.toFixed(4))} onChange={e=>input(e.target.value)}
    onKeyDown={e=>{if(e.key==='Enter') e.target.blur()}} onBlur={()=>setDraft(null)} />
}
function Fields({ data, schema, names=Object.keys(schema), update }) {
  return names.map(k=><label key={k}>{t(schema[k][0])}<NumberBox name={k} value={data[k]} spec={schema[k]} change={n=>update({[k]:n})}/></label>)
}
function Position({ gene, update }) {
  return <div className="gene-coords">
    {['along','across'].map((k,i)=>{
      const label = i?t('Лево → право, %'):t('Нос → хвост, %')
      return <div key={k}><span>{label}</span>
        <input aria-label={label+' ' + t('· ползунок')} type="range" min="0" max="100" step=".1" value={gene[k]}
          disabled={!!gene.anchor} onChange={e=>update({[k]:+e.target.value})}/>
        <NumberBox spec={[label,0,100,.1]} value={gene[k]} disabled={!!gene.anchor} change={n=>update({[k]:n})}/>
      </div>
    })}
  </div>
}

function Axon({ gene, index, active, setActive, update, projection, mode, setMode }) {
  const a=gene.axons[index], contacts=projection?.contacts || []
  const edit = changes => update({ axons:gene.axons.map((v,i)=>i===index?{...v,...changes}:v) })
  const weight = signedWeight(gene,a)
  const name = contacts.length ? contacts.slice(0,2).map(n=>displayName(n.label)).join(', ') + (contacts.length>2?' +'+(contacts.length-2):'') : t('Нет цели')
  return <div className={'axon'+(active?' expanded':'')}>
    <div className="axon-row">
      <button aria-expanded={active} onClick={()=>setActive(active?-1:index)}>
        <i className={!contacts.length?'miss':a.kind!=='direct'?'mod':weight<0?'negative':''}/>
        <span>{name}</span><small>{weight>0?'+':''}{weight} · {a.delay*10} {t('мс')}</small>
      </button>
      <IconButton title={t('Удалить отросток')} icon={X} onClick={()=>{
        update({axons:gene.axons.filter((_,i)=>i!==index)})
        setActive(-1)
      }}/>
    </div>
    {active && <div className="axon-fields">
      <button className="wide-gen" aria-pressed={mode==='aim'} onClick={()=>setMode(mode==='aim'?'':'aim')}><Crosshair size={14}/>{t('Указать цель на схеме')}</button>
      <div className="gen-fields">
        <Select title={t('Тип цели')} options={targets} value={a.target} change={target=>edit({target})}/>
        <Select title={t('Тип синапса')} options={kinds} value={a.kind} change={kind=>edit({kind})}/>
        <Fields data={a} schema={axonFields} update={edit}/>
      </div>
      <p>{t('0° — к носу, 90° — вправо. Для контакта выбираются ближайшие цели в круге на конце отростка.')}</p>
      {!contacts.length && <p className="gen-warn">{t('Нет подходящей цели. Измените направление, радиус или тип цели.')}</p>}
      {a.kind==='direct' && (gene.type==='ganglion' || gene.neuron.polarity!=='mixed') &&
        <p>{t('Знак прямой связи задаёт полярность нейрона-источника.')}</p>}
    </div>}
  </div>
}
export default function Inspector({gene,update,remove,duplicate,mutate,active,setActive,result,mode,setMode,base,addBase}) {
  if (!gene) return <div className="gen-empty">
    <CircleDot size={30}/><h3>{displayName(base?.label) || t('Выберите ген')}</h3>
    {base ? <><p>{t('Базовый нейрон с фиксированным положением. Добавьте запись в геном, чтобы изменить его свойства или задать исходящие связи.')}</p>
      <button className="wide-gen" onClick={()=>addBase(base)}><Plus size={15}/>{t('Добавить ген нейрона')}</button></> :
      <p>{t('Выберите запись в списке, нажмите на базовый нейрон или разместите новый ген на теле.')}</p>}
  </div>
  const group = gene.type==='ganglion'
  const editCell = changes=>update({neuron:{...gene.neuron,...changes}})
  const editGroup = changes=>update({group:{...gene.group,...changes}})
  const projections = result.projections.filter(p=>p.gene===gene.id)
  return <>
    <div className="gen-section">
      <div className="gen-row">
        {gene.anchor && <LockKeyhole size={13}/>}
        <h3>{gene.anchor?t('Базовый нейрон'):group?t('Ганглий'):t('Нейрон')}</h3>
        <IconButton title={t('Дублировать ген')} icon={Copy} onClick={duplicate}/>
        <IconButton title={t('Мутация гена')} icon={Dna} onClick={mutate}/>
        <IconButton title={t('Удалить ген')} icon={Trash2} onClick={remove}/>
      </div>
      <input className="gene-name" aria-label={t('Название гена')} maxLength={160} value={displayName(gene.label)} onChange={e=>update({label:e.target.value})}/>
      <Position gene={gene} update={update}/>
      {gene.anchor && <p>{t('Положение закреплено. Удаление гена вернёт исходные параметры нейрона.')}</p>}
    </div>
    {group && <details className="gen-section" open>
      <summary>{t('Состав ганглия')}</summary>
      <div className="gen-fields">
        <Fields data={gene.group} schema={groupFields} update={editGroup}/>
      </div>
      <Select title={t('Полярность задают')} options={{neurons:t('Нейроны'),synapses:t('Внутренние синапсы')}}
        value={gene.group.mode} change={mode=>editGroup({mode})}/>
      <p>{t('Исходящие отростки идут от общего порта.')}</p>
    </details>}
    <details className="gen-section">
      <summary>{group?t('Параметры нейронов'):t('Параметры нейрона')}</summary>
      <div className="gen-fields">
        {!group && <Select title={t('Полярность')} options={polarities} value={gene.neuron.polarity} change={polarity=>editCell({polarity})}/>}
        <Select title={t('После спайка')} options={{reset:'Сбросить в 0',retain:'Сохранить потенциал'}} value={gene.neuron.reset_mode} change={reset_mode=>editCell({reset_mode})}/>
        <Fields data={gene.neuron} schema={cellFields} update={editCell}/>
      </div>
    </details>
    <div className="gen-section">
      <div className="gen-row"><h3>{t('Отростки ·')} {gene.axons.length}</h3>
        <button onClick={()=>{update({axons:[newAxon(),...gene.axons]});setActive(0);setMode('aim')}}><Plus size={14}/>{t('Добавить')}</button>
      </div>
      {!gene.axons.length && <p>{t('Добавьте отросток и укажите мышью точку роста. При синтезе выберутся ближайшие подходящие цели.')}</p>}
      {gene.axons.map((a,i)=><Axon key={i} gene={gene} index={i} active={active===i} setActive={setActive}
        update={update} mode={mode} setMode={setMode} projection={projections[i]}/>)}
    </div>
  </>
}
