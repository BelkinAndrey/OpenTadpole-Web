import { t, displayName, errorText, networkCounts } from '../i18n.js'
import LanguageSwitch, { useLanguage } from '../LanguageSwitch.jsx'
import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Dna, Waves, MousePointer2, Hand, CirclePlus, MoveUpRight, CircleDot, Waypoints,
  BoxSelect, Square, Undo2, Download, Upload, Network, Plus, Minus, Maximize, Expand,
  PanelRight, ChartLine, Pause, Play, RotateCcw, StepForward, LayoutGrid, FilePlus2, Workflow } from 'lucide-react'
import { command, observe } from '../client.js'
import { defaults } from '../sim/settings.js'
import { createTopology } from '../neural/anatomy.js'
import TempoSelect from '../TempoSelect.jsx'
import ExampleButton from '../ExampleButton.jsx'
import { Connection, handle, download, toast } from './api'
import { Viewport } from './canvas'
import { EditorView } from './editor'
import '../styles.css'
import './editor.css'

window.name = 'tadpole-connectome'
const icons = [MousePointer2, Hand, CirclePlus, MoveUpRight, CircleDot, Waypoints, BoxSelect, Square]
const labelKey = 'opentadpole.connectome.showLabels'

function Button({ label, icon: Icon, children, ...props }) {
  return <button aria-label={label} title={label} {...props}><Icon size={16} />{children}</button>
}

function Chart({ state, groups }) {
  const [selected, select] = useState('all')
  const history = state?.history ?? []
  const key = groups.some(g => g.id === selected) ? selected : 'all'
  const rates = history.map(sample => sample.rates[key] ?? 0)
  const max = Math.max(5, Math.ceil(Math.max(0, ...rates) / 5) * 5)
  const points = rates.map((y, i) => ((300 - rates.length + i) / 299 * 1000) + ',' + (50 - y * 48 / max))
  function exportCSV() {
    const ids = ['all', ...groups.map(g => g.id)]
    download('activity.csv', [['time_s','spikes',...ids].join(','), ...history.map(h =>
      [h.t.toFixed(2),h.spikes,...ids.map(id => h.rates[id])].join(','))].join('\n'), 'text/csv')
  }
  return <section className="activity-chart">
    <div><ChartLine size={15} />{t('Активность')}
      <select aria-label={t('Группа графика')} value={key} onChange={e => select(e.target.value)}>
        <option value="all">{t('Вся сеть')}</option>
        {groups.map(g => <option key={g.id} value={g.id}>{displayName(g.label)}</option>)}
      </select>
      <output>{(rates.at(-1) ?? 0).toFixed(1)} {t('Гц')}</output>
      <button onClick={exportCSV} title={t('Частота спайков за 30 секунд')}>CSV ↓</button>
    </div>
    <div className="plot"><span>{max} {t('Гц')}<br/>0</span>
      <svg viewBox="0 0 1000 52" preserveAspectRatio="none" aria-label={t('Средняя частота спайков за 30 секунд')}>
        <path d="M0 2H1000M0 26H1000M0 50H1000" stroke="#283742" vectorEffect="non-scaling-stroke" />
        <polyline points={points.join(' ')} fill="none" stroke="#63d6bf" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  </section>
}

function App() {
  const locale = useLanguage('Коннектом')
  const tools = EditorView.prototype.toolbar()
  const canvas = useRef(), inspector = useRef(), file = useRef(), editor = useRef()
  const [state, setState] = useState(), [net, setNet] = useState(), [error, setError] = useState('')
  const [wide, setWide] = useState(false), [chart, setChart] = useState(() => innerHeight > 740), [full, setFull] = useState(false)
  const [zoom, setZoom] = useState(100)
  const [showLabels, setShowLabels] = useState(() => {
    try { return localStorage.getItem(labelKey) !== 'false' } catch { return true }
  })
  useEffect(() => { editor.current?.refreshLanguage() }, [locale])
  function toggleLabels() {
    const visible = !showLabels
    editor.current.showLabels = visible
    setShowLabels(visible)
    try { localStorage.setItem(labelKey, String(visible)) } catch {}
  }
  useEffect(() => {
    const api = new Connection()
    let animation, timer, view, stopped = false
    const warn = () => toast(t('Память браузера недоступна. Экспортируйте схему в JSON.'))
    const key = e => { if (e.key === 'Escape') setFull(false) }
    window.addEventListener('keydown', key)
    window.addEventListener('storageError', warn)
    async function poll() {
      try {
        const data = await observe('state')
        if (stopped) return
        if (data.revision > api.project.revision) {
          // A different tab can replace the whole circuit, including with another
          // unnamed genome. Discard selections and undo entries for the old graph.
          await api.refresh()
          if (stopped) return
          editor.current.resetDocument()
          editor.current.fit('head')
        }
        api.state = data
        editor.current.updateActivity()
        setState(data)
        setError('')
      } catch (e) { setError(e.message) }
      if (!stopped) timer = setTimeout(poll, document.hidden ? 500 : 50)
    }
    function draw() {
      editor.current.draw()
      setZoom(view.zoom < .05 ? Number((view.zoom * 100).toFixed(2)) : Math.round(view.zoom * 100))
      animation = requestAnimationFrame(draw)
    }
    async function init() {
      await api.init()
      if (stopped) return
      view = new Viewport(canvas.current, 'connectome')
      view.resize()
      const edit = new EditorView(api, view, inspector.current)
      editor.current = edit
      edit.showLabels = showLabels
      const refresh = () => {
        setNet(api.project.topology)
        edit.renderSide()
      }
      api.addEventListener('project', refresh)
      refresh()
      edit.setTool('select')
      view.onFit = () => edit.fit(edit.region)
      if (view.autoFit) edit.fit('head')
      draw()
      poll()
    }
    init().catch(e => setError(e.message))
    return () => {
      stopped = true
      clearTimeout(timer)
      cancelAnimationFrame(animation)
      window.removeEventListener('keydown', key)
      window.removeEventListener('storageError', warn)
    }
  }, [])

  const send = (action, data) => handle(command(action, data))
  const paused = state?.paused
  const tempo = state?.settings.tempo ?? defaults.tempo
  const edit = editor.current
  async function replace(graph, region = 'all') {
    await edit.commit(graph)
    edit.selected.clear()
    edit.selectedEdge = edit.selectedGanglion = edit.selectedFrame = undefined
    edit.tab = 'inspect'
    edit.setTool('select')
    edit.fit(region)
  }
  function importFile(e) {
    const item = e.target.files[0]
    e.target.value = ''
    if (!item) return
    handle(item.text().then(text => {
      const data = JSON.parse(text)
      return replace(data.topology ?? data)
    }))
  }
  const hideSide = wide || full
  return <div className={'editor-app' + (full ? ' full-canvas' : '')}>
    <header className="topbar"><div className="top-inner">
      <div className="identity"><img src="./tadpole.svg" alt="" /><span>Open<span className="brand-bold">Tadpole</span></span></div>
      <a className="page-link" href="./" target="tadpole-simulation" title={t('Открыть симуляцию')} aria-label={t('Симуляция')}><Waves size={16} /><span>{t('Симуляция')}</span></a>
      <a className="page-link" href="./genetics.html" target="tadpole-genetics" title={t('Открыть генетику')} aria-label={t('Генетика')}><Dna size={16} /><span>{t('Генетика')}</span></a>
      <LanguageSwitch/>
      <div className="editor-status"><i className={paused ? 'paused' : ''} />{state?.settings.manual ? t('Ручное управление') : state?.example ? t('Пример · Поиск пищи') : t('Нервная система')}</div>
      <div className="transport">
        <output>{(state?.t || 0).toFixed(2)} {t('с')}</output>
        <TempoSelect value={tempo} change={tempo => send('settings', { tempo })} />
        <Button label={t('Сбросить')} icon={RotateCcw} onClick={()=>send('reset')} />
        <Button label={t('Один такт 10 мс')} icon={StepForward} onClick={()=>send('step')} />
        <Button className="primary" label={paused?t('Продолжить'):t('Пауза')} icon={paused?Play:Pause}
          onClick={()=>send('pause',{paused:!paused})}><span>{paused?t('Продолжить'):t('Пауза')}</span></Button>
      </div>
    </div></header>
    <div className="editor-workspace">
      <div className="editor-heading">
        <h1><Network size={20}/>{t('Коннектом')}</h1>
        <span className="counts">{networkCounts(net)}</span>
        <div className="document-actions">
          <ExampleButton active={state?.example} compact />
          <Button icon={FilePlus2} label={t('Только закреплённые нейроны')} onClick={()=>handle(replace(createTopology(false), 'head'))}><span>{t('Новая сеть')}</span></Button>
          <Button icon={Workflow} label={t('Вернуть стартовую сеть')} onClick={()=>handle(replace(createTopology(), 'head'))}><span>{t('Стартовая')}</span></Button>
          <Button icon={LayoutGrid} label={t('Разложить граф')} onClick={()=>handle(edit.arrange())} />
          <Button icon={Undo2} label={t('Отменить изменение сети')} onClick={()=>edit.restore()} />
          <Button icon={Upload} label={t('Импорт JSON')} onClick={()=>file.current.click()}><span>{t('Импорт')}</span></Button>
          <Button icon={Download} label={t('Экспорт JSON')} onClick={()=>download('connectome.json',JSON.stringify(net,null,2))}><span>{t('Экспорт')}</span></Button>
          <input ref={file} type="file" accept=".json,application/json" hidden onChange={importFile} />
        </div>
      </div>
      <div className={'editor-panels' + (hideSide ? ' no-inspector' : '')}>
        <section className="panel graph-panel">
          <div className="graph-bar">
            <div className="graph-tools">{tools.map(([tool, , label], i) =>
              <Button key={tool} data-tool={tool} icon={icons[i]} label={label}
                onClick={()=>{ if (!full) setWide(false); edit.setTool(tool) }} />)}</div>
            <div className="graph-options">
              <Button label={chart?t('Скрыть график'):t('Показать график')} icon={ChartLine} onClick={()=>setChart(!chart)} />
              <Button label={hideSide?t('Показать инспектор'):t('Скрыть инспектор')} icon={PanelRight} onClick={()=>{setFull(false);setWide(!hideSide)}} />
              <Button label={t('Полноэкранный режим')} icon={Expand} onClick={()=>setFull(!full)} />
            </div>
          </div>
          <div className="graph-stage">
            <canvas id="scene" ref={canvas} tabIndex={0} aria-label={t('Схема коннектома головастика')} onContextMenu={e=>e.preventDefault()} />
            <div className="graph-legend">
              {[t('Контакт'),t('Пища'),t('Угроза'),t('Состояние'),t('Изгиб'),t('Мышцы'),t('Интернейроны')].map((name,i)=>
                <span key={name}><i style={{background:['#84bcca','#6ddd91','#ff7780','#f09bc7','#b09ff5','#e3ba7e','#c5d995'][i]}}/>{name}</span>)}
            </div>
            <span id="sampling"/>
            <button type="button" className="label-switch" role="switch" aria-checked={showLabels}
              aria-label={t('Подписи нейронов')} title={t('Подписи нейронов')} onClick={toggleLabels} disabled={!edit}>
              <span aria-hidden="true" />{t('Подписи')}
            </button>
            <div className="graph-camera">
              <Button label={t('Уменьшить')} icon={Minus} onClick={()=>edit.view.scale(.8)} />
              <button className="zoom-value" title={t('Масштаб 100%')} onClick={()=>edit.view.scale(1 / edit.view.zoom)}>{zoom}%</button>
              <Button label={t('Увеличить')} icon={Plus} onClick={()=>edit.view.scale(1.25)} />
              <Button label={t('Вписать всё')} icon={Maximize} onClick={()=>edit.fit()} />
            </div>
            {error && <div className="lab-error" role="alert">{errorText(error)}</div>}
          </div>
          <div className="graph-info"><span id="stage-hint"/><span>{t('Такт')} {state?.tick || 0} {t('· 10 мс')}</span></div>
          {chart && !full && <Chart state={state} groups={net?.ganglia ?? []}/>}
        </section>
        <aside className="panel editor-side" hidden={hideSide} ref={inspector} aria-label={t('Инспектор сети')}/>
      </div>
    </div>
    <div id="toast" role="status"/>
  </div>
}

createRoot(document.getElementById('root')).render(<App/>)
