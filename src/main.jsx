import React, { useEffect, useCallback, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Waves, RotateCcw, Pause, Play, SlidersHorizontal, Scan, PanelRightClose, PanelRightOpen, ChevronDown,
  Wind, Hand, Minus, Plus, Maximize, Gauge, RotateCw, Grid2X2, Timer, Activity, MousePointer2, Trash2,
  HeartPulse, Apple, Zap, Network, Pointer } from 'lucide-react'
import Aquarium from './Aquarium.jsx'
import TempoSelect from './TempoSelect.jsx'
import ExampleButton from './ExampleButton.jsx'
import { gridSize, modes, speedRange, shaderScales, waterSize, zoomLimits } from './sim/fields.js'
import { swingOffset } from './sim/tadpole.js'
import { command } from './client.js'
import { limits, dimensionLimits, tempos, readSettings } from './sim/settings.js'
import { initialVitals, limitDamage, mealHealing } from './sim/habitat.js'
import './styles.css'

const fmtTime = t => [Math.floor(t / 60), Math.floor(t % 60)].map(n => String(n).padStart(2, '0')).join(':')
const fmtRate = rate => rate.toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' %/с'

function Dimension({ label, value, change }) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => { setDraft(String(value)) }, [value])
  function apply() {
    const raw = Number(draft)
    const { min, max } = dimensionLimits
    const n = draft.trim() && Number.isFinite(raw) ? Math.min(max, Math.max(min, Math.round(raw))) : value
    setDraft(String(n)); change(n)
  }
  return <label className="dimension"><span>{label}</span>
    <span className="input-shell"><input aria-label={label} title="От 15 до 300 см. Изменение размера перезапускает сцену." type="number" {...dimensionLimits}
      value={draft} onChange={e => setDraft(e.target.value)} onBlur={apply}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} /><span>см</span></span>
  </label>
}

function Slider({ label, value, min, max, step = 1, display, change }) {
  return <label className="slider">
    <span><span>{label}</span><output>{display}</output></span>
    <input type="range" min={min} max={max} step={step} value={value}
      aria-label={label} aria-valuetext={display} style={{ '--progress': (value - min) / (max - min) * 100 + '%' }}
      onChange={e => change(Number(e.target.value))} />
  </label>
}

function Balance({ value, amplitude, change }) {
  const offset = swingOffset(amplitude, value)
  const display = value === 0 ? '0%' : (value < 0 ? 'Влево ' : 'Вправо ') + Math.abs(value) + '%'
  return <div className="balance">
    <Slider label="Баланс амплитуд" {...limits.balance} value={value} display={display} change={change} />
    <div className="balance-labels">
      <span>Влево {Math.round(amplitude - offset)}°</span>
      <button onClick={() => change(0)} aria-label="Выровнять амплитуды">Центр</button>
      <span>Вправо {Math.round(amplitude + offset)}°</span>
    </div>
  </div>
}

function Toggle({ label, checked, change }) {
  return <label className="toggle"><span>{label}</span>
    <input type="checkbox" checked={checked} onChange={e => change(e.target.checked)} />
    <span className="switch" aria-hidden="true" />
  </label>
}

function ViewModes({ active, change }) {
  return <>
    <div className="view-modes" role="group" aria-label="Режим отображения">
      {modes.map(m => <button key={m.id} aria-pressed={active.id === m.id} onClick={() => change(m.id)}>
        <i className={'mode-preview ' + m.id} />{m.name}
      </button>)}
    </div>
    <label className="mode-select">
      <i className={'mode-preview ' + active.id} />
      <select aria-label="Режим отображения" value={active.id} onChange={e => change(e.target.value)}>
        {modes.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
      <ChevronDown size={14} aria-hidden="true" />
    </label>
  </>
}

function Resolution({ stats, value, change }) {
  const gpu = stats.renderer !== 'Canvas 2D'
  return <label className="resolution">
    {gpu ? 'Разрешение шейдера' : 'Разрешение воды'}
    <span>
      <select value={value} onChange={e => change(Number(e.target.value))}>
        {shaderScales.map(scale => {
          const { width, height } = waterSize(stats, scale, gpu)
          return <option value={scale} key={scale}>{width} × {height} · {scale * 100}%</option>
        })}
      </select>
      <ChevronDown size={15} aria-hidden="true" />
    </span>
  </label>
}

function Metric({ Icon, label, children }) {
  return <div className="metric" title={label}><Icon size={16} /><span>{label}</span><b>{children}</b></div>
}

function Vital({ Icon, label, value, hint, color }) {
  const percent = value >= 100 ? 100 : Math.min(99, Math.round(value))
  return <div className="vital" style={{ '--color': color }} title={hint}
    role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={percent + '%'}>
    <Icon size={14} aria-hidden="true" /><span>{label}</span><b>{percent}%</b>
    <i><i style={{ width: value + '%' }} /></i>
  </div>
}

function Vitals({ values = initialVitals }) {
  return <div className="vitals" role="group" aria-label="Состояние головастика">
    <Vital Icon={HeartPulse} label="Здоровье" value={values.health} color="#6ee3b0"
      hint={`Угроза отнимает 10 пунктов не чаще раза в секунду. Пища возвращает ${mealHealing} пунктов. Голод и усталость при 100% отнимают по ${fmtRate(limitDamage)}. Потери складываются.`} />
    <Vital Icon={Apple} label="Голод" value={values.hunger} color="#efb968"
      hint="Голод растёт со временем. Коснитесь пищи мордой, чтобы утолить голод." />
    <Vital Icon={Zap} label="Усталость" value={values.fatigue} color="#b4a1f8"
      hint="Чем чаще и сильнее взмахи, тем быстрее растёт усталость. В покое мышцы восстанавливаются." />
  </div>
}

function Receptors({ readings }) {
  return <table className="receptors" aria-label="Обонятельные рецепторы">
    <thead><tr><th scope="col">Запах</th><th scope="col">Слева</th><th scope="col">Справа</th></tr></thead>
    <tbody>{[['food', 'Пища'], ['threat', 'Угроза']].map(([odor, label]) =>
      <tr key={odor} className={odor}>
        <th scope="row">{label}</th>
        {['left', 'right'].map(side => {
          const receptor = readings?.[side]
          const percent = receptor && (100 * receptor.response[odor]).toFixed(1) + '%'
          return <td key={side} title={receptor && 'Концентрация ' + receptor[odor].toFixed(5)}>
            <div className="signal"><i><i style={{ width: percent ?? '0%' }} /></i>{percent ?? '—'}</div>
          </td>
        })}
      </tr>
    )}</tbody>
  </table>
}

window.name = 'tadpole-simulation'

function App() {
  const [cfg, setCfg] = useState(readSettings), [revision, reset] = useState(0)
  const [paused, setPaused] = useState(false), [mode, setMode] = useState('body'), [zoom, setZoom] = useState(1)
  const [stats, setStats] = useState(() => ({ elapsed: 0, ...gridSize(cfg.width, cfg.height), speed: 0, fps: 0 }))
  const [example, setExample] = useState()
  const api = useRef(null)
  const activeMode = modes.find(m => m.id === cfg.display)
  const placing = mode === 'food' || mode === 'threat'
  const panelLabel = cfg.panelHidden ? 'Показать панель параметров' : 'Скрыть панель параметров'
  const PanelIcon = cfg.panelHidden ? PanelRightOpen : PanelRightClose
  const legendHigh = activeMode.id === 'speed' ? speedRange(cfg.width,cfg.height)+' см/с' : activeMode.high
  const [error, setError] = useState('')
  const version = useRef(0), pending = useRef(0)
  const onControl = useCallback(data => {
    if (pending.current || data.version === version.current) return
    version.current = data.version
    setExample(data.example)
    reset(data.session)
    setCfg(data.settings)
    setPaused(data.paused)
  }, [])
  function send(action, data) {
    pending.current++
    command(action, data).then(result => {
      pending.current--
      onControl(result)
    }).catch(e => {
      pending.current--
      version.current = 0
      setError(e.message)
    })
  }
  function update(key, value) {
    if (cfg[key] === value) return
    setCfg(c => ({ ...c, [key]: value }))
    send('settings', { [key]: value })
  }
  function restart() { send('reset') }
  return <>
    <header className="topbar"><div className="top-inner">
      <div className="identity"><img src={import.meta.env.BASE_URL + 'tadpole.svg'} alt="" /><span>Open<span className="brand-bold">Tadpole</span></span></div>
      <a className="page-link" href="./connectome.html" target="tadpole-connectome" aria-label="Коннектом" title="Открыть редактор коннектома"><Network size={16} /><span>Коннектом</span></a>
      <Vitals values={stats.vitals} />
      <div className="actions">
        <TempoSelect value={cfg.tempo} change={n => update('tempo', n)} />
        <button className="secondary" onClick={restart} aria-label="Сбросить" title="Начать заплыв заново и расставить точки по текущим настройкам"><RotateCcw size={15} /><span>Сбросить</span></button>
        <button className="primary" onClick={() => send('pause', { paused: !paused })} aria-label={paused ? 'Продолжить' : 'Пауза'}>{paused ? <Play size={15} /> : <Pause size={15} />}<span>{paused ? 'Продолжить' : 'Пауза'}</span></button>
        <button className="secondary panel-toggle" aria-label={panelLabel} title={panelLabel}
          aria-expanded={!cfg.panelHidden} aria-controls="scene-settings" onClick={() => update('panelHidden', !cfg.panelHidden)}>
          <PanelIcon size={18} />
        </button>
      </div>
    </div></header>
    <main>
      <div className={'layout' + (cfg.panelHidden ? ' expanded' : '')}>
        <section className="panel viewer">
          <div className="panel-head">
            <h2><Scan size={18} />Поле симуляции</h2>
            <ViewModes active={activeMode} change={id => update('display', id)} />
            <span className={'status' + (paused ? ' paused' : '')}><i />{paused ? 'На паузе' : 'В работе'}</span>
          </div>
          <div className="stage">
            {error && <div role="alert" className="lab-error">{error}</div>}
            <div className="scene-meta"><span><span className="live-cross">⌖</span> ВИД СВЕРХУ</span>
              <span>{cfg.width} × {cfg.height} СМ</span></div>
            <Aquarium api={api} width={cfg.width} height={cfg.height} revision={revision}
              options={{ ...cfg, paused, mode }} report={setStats} onControl={onControl} onError={setError} onZoom={setZoom} />
            <div className="legend"><span>{activeMode.low}<i className="scale-key" style={{ background: 'linear-gradient(90deg,'+activeMode.colors.join(',')+')' }} />{legendHigh}</span><span><i className="body-key" />Головастик</span></div>
          </div>
          <div className="toolbar">
            <div className="tools" aria-label="Инструмент">
              <button className={mode === 'body' ? 'selected' : ''} aria-pressed={mode === 'body'} onClick={() => setMode('body')} title="Потяните за голову для переноса или за хвост для изгиба"><MousePointer2 size={15} />Тело</button>
              <button className={mode === 'rotate' ? 'selected' : ''} aria-pressed={mode === 'rotate'} onClick={() => setMode('rotate')} title="Ведите по дуге вокруг головастика"><RotateCw size={15} />Поворот</button>
              <button className={mode === 'finger' ? 'selected' : ''} aria-pressed={mode === 'finger'} onClick={() => setMode('finger')}
                title="Коснуться головы головастика"><Pointer size={15} />Палец</button>
              <button className={mode === 'flow' ? 'selected' : ''} aria-pressed={mode === 'flow'} onClick={() => setMode('flow')}><Wind size={16} />Поток</button>
              <button className={mode === 'pan' ? 'selected' : ''} aria-pressed={mode === 'pan'} onClick={() => setMode('pan')}><Hand size={15} />Панорама</button></div>
            <div className="tools sources" role="group" aria-label="Источники запаха">
              <button className="food" aria-label="Пища" aria-pressed={mode === 'food'} onClick={() => setMode('food')}
                title="Поставить пищу. При достижении лимита переносится самая старая точка"><i />Пища<small>{stats.food ?? 0}</small></button>
              <button className="threat" aria-label="Угроза" aria-pressed={mode === 'threat'} onClick={() => setMode('threat')}
                title="Поставить угрозу. При достижении лимита переносится самая старая точка"><i />Угроза<small>{stats.threats ?? 0}</small></button>
              <button aria-label="Очистить точки и запахи" title="Очистить точки и запахи" onClick={() => api.current.clearSources()}>
                <Trash2 size={14} />
              </button>
            </div>
            <div className="camera">
              <button aria-label="Уменьшить" disabled={zoom <= zoomLimits.min} onClick={() => api.current.zoom(1 / 1.25)}><Minus size={15} /></button>
              <output>{Math.round(zoom * 100)}%</output>
              <button aria-label="Увеличить" disabled={zoom >= zoomLimits.max} onClick={() => api.current.zoom(1.25)}><Plus size={15} /></button>
              <i /><button aria-label="Вписать аквариум" title="Вписать аквариум" onClick={() => api.current.fit()}><Maximize size={15} /></button>
            </div>
          </div>
          <div className="stats">
            <div className="metrics">
              <Metric Icon={Grid2X2} label="Сетка">{stats.nx} × {stats.ny}</Metric>
              <Metric Icon={Gauge} label="Скорость">{stats.speed.toFixed(1)} <small>см/с</small></Metric>
              <Metric Icon={Activity} label="Частота">{stats.fps || '—'} <small>FPS</small></Metric>
              <Metric Icon={Timer} label="Время">{fmtTime(stats.elapsed)}</Metric>
            </div>
            <Receptors readings={stats.receptors} />
          </div>
        </section>
        <aside className="panel inspector" hidden={cfg.panelHidden} id="scene-settings">
          <div className="panel-head"><h2><SlidersHorizontal size={17} />Параметры сцены</h2></div>
          <div className="group swim-group"><h3>Движение хвоста</h3>
            <div className="example-row">
              {example && <span>Поиск пищи</span>}
              <ExampleButton active={example} />
            </div>
            <Toggle label="Ручное управление" checked={cfg.manual} change={n=>update('manual',n)} />
            {cfg.manual ? <div className="manual-settings">
            <Slider label="Амплитуда изгиба" {...limits.amplitude} value={cfg.amplitude} display={cfg.amplitude+'°'} change={n=>update('amplitude',n)} />
            <Slider label="Частота взмахов" {...limits.frequency} value={cfg.frequency} display={cfg.frequency.toFixed(1)+' Гц'} change={n=>update('frequency',n)} />
            <Balance value={cfg.balance} amplitude={cfg.amplitude} change={n=>update('balance',n)} />
            </div> : <div className="neural-drive">
              <a href="./connectome.html" target="tadpole-connectome"><Network size={14} /> Нервная система <span>↗</span></a>
              {['left','right'].map((side,i) => {
                const percent = Math.round(100 * (stats.levels?.[side] ?? 0))
                return <div key={side}>{i ? 'Справа' : 'Слева'}<i><i style={{width:percent+'%'}} /></i><b>{percent}%</b></div>
              })}
            </div>}
          </div>
          <div className="group vital-settings"><h3>Голод и усталость</h3>
            <Slider label="Рост голода" {...limits.hungerRate} value={cfg.hungerRate}
              display={fmtRate(cfg.hungerRate)} change={n=>update('hungerRate',n)} />
            <Slider label="Рост усталости" {...limits.fatigueRate} value={cfg.fatigueRate}
              display={fmtRate(cfg.fatigueRate)} change={n=>update('fatigueRate',n)} />
            <Slider label="Снижение усталости" {...limits.recoveryRate} value={cfg.recoveryRate}
              display={fmtRate(cfg.recoveryRate)} change={n=>update('recoveryRate',n)} />
            <p>Усталость растёт с усилием хвоста и снижается в покое.</p>
            <div><span>Здоровье за порцию</span><b>+{mealHealing} %</b></div>
            <div><span>За каждую шкалу на 100 %</span><b>−{fmtRate(limitDamage)}</b></div>
          </div>
          <div className="group food-group"><h3>Пища</h3>
            <Slider label="Максимум пищи" {...limits.maxFood} value={cfg.maxFood}
              display={cfg.maxFood ? cfg.maxFood+' шт.' : 'Вручную'} change={n=>update('maxFood',n)} />
            <Slider label="Восстановление пищи" {...limits.foodRate} value={cfg.foodRate}
              display={cfg.foodRate ? cfg.foodRate.toFixed(1)+' шт/с' : 'Выкл.'} change={n=>update('foodRate',n)} />
          </div>
          <div className="group threat-group"><h3>Угрозы</h3>
            <Slider label="Количество угроз" {...limits.threatCount} value={cfg.threatCount}
              display={cfg.threatCount ? cfg.threatCount+' шт.' : 'Вручную'} change={n=>update('threatCount',n)} />
            <Slider label="Скорость угроз" {...limits.threatSpeed} value={cfg.threatSpeed}
              display={cfg.threatSpeed+' см/с'} change={n=>update('threatSpeed',n)} />
            <Slider label="Радиус обнаружения" {...limits.chaseRadius} value={cfg.chaseRadius}
              display={cfg.chaseRadius+' см'} change={n=>update('chaseRadius',n)} />
            <Slider label="Длительность погони" {...limits.chaseDuration} value={cfg.chaseDuration}
              display={cfg.chaseDuration+' с'} change={n=>update('chaseDuration',n)} />
            <Slider label="До возрождения" {...limits.respawnTime} value={cfg.respawnTime}
              display={cfg.respawnTime+' с'} change={n=>update('respawnTime',n)} />
          </div>
          <div className="group fluid-group"><h3>Водная среда</h3>
            <Slider label="Вязкость" {...limits.viscosity} value={cfg.viscosity} display={cfg.viscosity.toFixed(2)+' см²/с'} change={n=>update('viscosity',n)} />
            <details className="tank-settings"><summary>Размер аквариума и кисть</summary>
              <div className="dimensions"><Dimension label="Ширина" value={cfg.width} change={n => update('width', n)} />
                <span className="times">×</span><Dimension label="Высота" value={cfg.height} change={n => update('height', n)} /></div>
              <Slider label="Сила потока" {...limits.strength} value={cfg.strength} display={cfg.strength+'%'} change={n=>update('strength',n)} />
              <Slider label="Радиус кисти" {...limits.radius} value={cfg.radius} display={cfg.radius+' см'} change={n=>update('radius',n)} />
            </details>
            <div className="tempo">
              <Slider label="Темп симуляции" {...limits.tempo} value={cfg.tempo} display={cfg.tempo+'×'} change={n=>update('tempo',n)} />
              <div role="group" aria-label="Быстрый выбор темпа">
                {tempos.map(n=><button key={n} aria-label={'Темп '+n+'×'} aria-pressed={cfg.tempo===n} onClick={()=>update('tempo',n)}>{n}×</button>)}
              </div>
            </div>
          </div>
          <div className="group display-group"><h3>Отображение</h3>
            <Resolution stats={stats} value={cfg.shaderScale} change={n=>update('shaderScale',n)} />
            {cfg.display === 'scent' && <>
              <Slider label="Сила запахов" {...limits.scentStrength} value={cfg.scentStrength}
                display={cfg.scentStrength+'%'} change={n=>update('scentStrength', n)} />
              <Slider label="Диффузия запахов" {...limits.diffusion} value={cfg.diffusion}
                display={cfg.diffusion.toFixed(2)+' см²/с'} change={n=>update('diffusion', n)} />
              <Slider label="Контраст обоняния" {...limits.receptorContrast} value={cfg.receptorContrast}
                display={cfg.receptorContrast+'×'} change={n=>update('receptorContrast', n)} />
            </>}
            <Toggle label="Линии тока" checked={cfg.lines} change={n => update('lines', n)} />
            <Toggle label="Траектория" checked={cfg.trail} change={n=>update('trail',n)} />
            <Toggle label="Сетка тела" checked={cfg.mesh} change={n=>update('mesh',n)} />
            <Toggle label="Координатная сетка" checked={cfg.grid} change={n => update('grid', n)} />
          </div>
          <div className="solver"><Waves size={16} /><span>Stable Fluids</span><span className="solver-dim">{stats.renderer || '2D'}</span></div>
        </aside>
      </div>
      <footer className="hints"><MousePointer2 size={14} /><span>{mode === 'finger' ? 'Наведите круг на голову головастика без нажатия кнопки мыши.' : placing ? 'Клик в воде ставит точку, клик по точке убирает её.' : 'Потяните за голову для переноса, за хвост для изгиба.'}</span><i />
        <span><kbd>Shift</kbd> + <kbd>ЛКМ</kbd> поворот</span><i /><span><kbd>ПКМ</kbd> панорама</span><i /><span><kbd>Колесо</kbd> масштаб</span></footer>
      <footer className="hints touch-hint"><Hand size={14} />{mode === 'finger' ? 'Коснитесь головы головастика пальцем.' : placing ? 'Коснитесь воды, чтобы поставить точку. Повторное касание убирает её.' : 'Тяните за голову или хвост. Для разворота выберите «Поворот». Два пальца управляют камерой.'}</footer>
    </main>
  </>
}

createRoot(document.getElementById('root')).render(<App />)
