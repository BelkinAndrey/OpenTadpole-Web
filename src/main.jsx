import { t, errorText, language } from './i18n.js'
import LanguageSwitch, { useLanguage } from './LanguageSwitch.jsx'
import React, { useEffect, useCallback, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Waves, RotateCcw, Pause, Play, SlidersHorizontal, Scan, PanelRightClose, PanelRightOpen, ChevronDown,
  Wind, Hand, Minus, Plus, Maximize, Gauge, RotateCw, Grid2X2, Timer, Activity, MousePointer2, Trash2,
  HeartPulse, Apple, Zap, Network, Pointer, Dna } from 'lucide-react'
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
const fmtRate = rate => rate.toLocaleString(language(), { maximumFractionDigits: 2 }) + ' ' + t('%/с')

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
    <span className="input-shell"><input aria-label={label} title={t('От 15 до 300 см. Изменение размера перезапускает сцену.')} type="number" {...dimensionLimits}
      value={draft} onChange={e => setDraft(e.target.value)} onBlur={apply}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} /><span>{t('см')}</span></span>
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
  const display = value === 0 ? '0%' : (value < 0 ? t('Влево') + ' ' : t('Вправо') + ' ') + Math.abs(value) + '%'
  return <div className="balance">
    <Slider label={t('Баланс амплитуд')} {...limits.balance} value={value} display={display} change={change} />
    <div className="balance-labels">
      <span>{t('Влево')} {Math.round(amplitude - offset)}°</span>
      <button onClick={() => change(0)} aria-label={t('Выровнять амплитуды')}>{t('Центр')}</button>
      <span>{t('Вправо')} {Math.round(amplitude + offset)}°</span>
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
    <div className="view-modes" role="group" aria-label={t('Режим отображения')}>
      {modes.map(m => <button key={m.id} aria-pressed={active.id === m.id} onClick={() => change(m.id)}>
        <i className={'mode-preview ' + m.id} />{t(m.name)}
      </button>)}
    </div>
    <label className="mode-select">
      <i className={'mode-preview ' + active.id} />
      <select aria-label={t('Режим отображения')} value={active.id} onChange={e => change(e.target.value)}>
        {modes.map(m => <option key={m.id} value={m.id}>{t(m.name)}</option>)}
      </select>
      <ChevronDown size={14} aria-hidden="true" />
    </label>
  </>
}

function Resolution({ stats, value, change }) {
  const gpu = stats.renderer !== 'Canvas 2D'
  return <label className="resolution">
    {gpu ? t('Разрешение шейдера') : t('Разрешение воды')}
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
  return <div className="vitals" role="group" aria-label={t('Состояние головастика')}>
    <Vital Icon={HeartPulse} label={t('Здоровье')} value={values.health} color="#6ee3b0"
      hint={t('Угроза отнимает 10 пунктов не чаще раза в секунду. Пища возвращает {0} пунктов. Голод и усталость при 100% отнимают по {1}. Потери складываются.',mealHealing,fmtRate(limitDamage))} />
    <Vital Icon={Apple} label={t('Голод')} value={values.hunger} color="#efb968"
      hint={t('Голод растёт со временем. Коснитесь пищи мордой, чтобы утолить голод.')} />
    <Vital Icon={Zap} label={t('Усталость')} value={values.fatigue} color="#b4a1f8"
      hint={t('Чем чаще и сильнее взмахи, тем быстрее растёт усталость. В покое мышцы восстанавливаются.')} />
  </div>
}

function Receptors({ readings }) {
  return <table className="receptors" aria-label={t('Обонятельные рецепторы')}>
    <thead><tr><th scope="col">{t('Запах')}</th><th scope="col">{t('Слева')}</th><th scope="col">{t('Справа')}</th></tr></thead>
    <tbody>{[['food', t('Пища')], ['threat', t('Угроза')]].map(([odor, label]) =>
      <tr key={odor} className={odor}>
        <th scope="row">{label}</th>
        {['left', 'right'].map(side => {
          const receptor = readings?.[side]
          const percent = receptor && (100 * receptor.response[odor]).toFixed(1) + '%'
          return <td key={side} title={receptor && t('Концентрация') + ' ' + receptor[odor].toFixed(5)}>
            <div className="signal"><i><i style={{ width: percent ?? '0%' }} /></i>{percent ?? '—'}</div>
          </td>
        })}
      </tr>
    )}</tbody>
  </table>
}

window.name = 'tadpole-simulation'

function App() {
  useLanguage('Fluid Lab')
  const [cfg, setCfg] = useState(readSettings), [revision, reset] = useState(0)
  const [paused, setPaused] = useState(false), [mode, setMode] = useState('body'), [zoom, setZoom] = useState(1)
  const [stats, setStats] = useState(() => ({ elapsed: 0, ...gridSize(cfg.width, cfg.height), speed: 0, fps: 0 }))
  const [example, setExample] = useState()
  const api = useRef(null)
  const activeMode = modes.find(m => m.id === cfg.display)
  const placing = mode === 'food' || mode === 'threat'
  const panelLabel = cfg.panelHidden ? t('Показать панель параметров') : t('Скрыть панель параметров')
  const PanelIcon = cfg.panelHidden ? PanelRightOpen : PanelRightClose
  const legendHigh = activeMode.id === 'speed' ? speedRange(cfg.width,cfg.height)+' ' + t('см/с') : t(activeMode.high)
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
      <a className="page-link" href="./connectome.html" target="tadpole-connectome" aria-label={t('Коннектом')} title={t('Открыть редактор коннектома')}><Network size={16} /><span>{t('Коннектом')}</span></a>
      <a className="page-link" href="./genetics.html" target="tadpole-genetics" title={t('Открыть генетику')} aria-label={t('Генетика')}><Dna size={16} /><span>{t('Генетика')}</span></a>
      <LanguageSwitch/>
      <Vitals values={stats.vitals} />
      <div className="actions">
        <TempoSelect value={cfg.tempo} change={n => update('tempo', n)} />
        <button className="secondary" onClick={restart} aria-label={t('Сбросить')} title={t('Начать заплыв заново и расставить точки по текущим настройкам')}><RotateCcw size={15} /><span>{t('Сбросить')}</span></button>
        <button className="primary" onClick={() => send('pause', { paused: !paused })} aria-label={paused ? t('Продолжить') : t('Пауза')}>{paused ? <Play size={15} /> : <Pause size={15} />}<span>{paused ? t('Продолжить') : t('Пауза')}</span></button>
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
            <h2><Scan size={18} />{t('Поле симуляции')}</h2>
            <ViewModes active={activeMode} change={id => update('display', id)} />
            <span className={'status' + (paused ? ' paused' : '')}><i />{paused ? t('На паузе') : t('В работе')}</span>
          </div>
          <div className="stage">
            {error && <div role="alert" className="lab-error">{errorText(error)}</div>}
            <div className="scene-meta"><span><span className="live-cross">⌖</span> {t('ВИД СВЕРХУ')}</span>
              <span>{cfg.width} × {cfg.height} {t('СМ')}</span></div>
            <Aquarium api={api} width={cfg.width} height={cfg.height} revision={revision}
              options={{ ...cfg, paused, mode }} report={setStats} onControl={onControl} onError={setError} onZoom={setZoom} />
            <div className="legend"><span>{t(activeMode.low)}<i className="scale-key" style={{ background: 'linear-gradient(90deg,'+activeMode.colors.join(',')+')' }} />{legendHigh}</span><span><i className="body-key" />{t('Головастик')}</span></div>
          </div>
          <div className="toolbar">
            <div className="tools" aria-label={t('Инструмент')}>
              <button className={mode === 'body' ? 'selected' : ''} aria-pressed={mode === 'body'} onClick={() => setMode('body')} title={t('Потяните за голову для переноса или за хвост для изгиба')}><MousePointer2 size={15} />{t('Тело')}</button>
              <button className={mode === 'rotate' ? 'selected' : ''} aria-pressed={mode === 'rotate'} onClick={() => setMode('rotate')} title={t('Ведите по дуге вокруг головастика')}><RotateCw size={15} />{t('Поворот')}</button>
              <button className={mode === 'finger' ? 'selected' : ''} aria-pressed={mode === 'finger'} onClick={() => setMode('finger')}
                title={t('Коснуться головы головастика')}><Pointer size={15} />{t('Палец')}</button>
              <button className={mode === 'flow' ? 'selected' : ''} aria-pressed={mode === 'flow'} onClick={() => setMode('flow')}><Wind size={16} />{t('Поток')}</button>
              <button className={mode === 'pan' ? 'selected' : ''} aria-pressed={mode === 'pan'} onClick={() => setMode('pan')}><Hand size={15} />{t('Панорама')}</button></div>
            <div className="tools sources" role="group" aria-label={t('Источники запаха')}>
              <button className="food" aria-label={t('Пища')} aria-pressed={mode === 'food'} onClick={() => setMode('food')}
                title={t('Поставить пищу. При достижении лимита переносится самая старая точка')}><i />{t('Пища')}<small>{stats.food ?? 0}</small></button>
              <button className="threat" aria-label={t('Угроза')} aria-pressed={mode === 'threat'} onClick={() => setMode('threat')}
                title={t('Поставить угрозу. При достижении лимита переносится самая старая точка')}><i />{t('Угроза')}<small>{stats.threats ?? 0}</small></button>
              <button aria-label={t('Очистить точки и запахи')} title={t('Очистить точки и запахи')} onClick={() => api.current.clearSources()}>
                <Trash2 size={14} />
              </button>
            </div>
            <div className="camera">
              <button aria-label={t('Уменьшить')} disabled={zoom <= zoomLimits.min} onClick={() => api.current.zoom(1 / 1.25)}><Minus size={15} /></button>
              <output>{Math.round(zoom * 100)}%</output>
              <button aria-label={t('Увеличить')} disabled={zoom >= zoomLimits.max} onClick={() => api.current.zoom(1.25)}><Plus size={15} /></button>
              <i /><button aria-label={t('Вписать аквариум')} title={t('Вписать аквариум')} onClick={() => api.current.fit()}><Maximize size={15} /></button>
            </div>
          </div>
          <div className="stats">
            <div className="metrics">
              <Metric Icon={Grid2X2} label={t('Сетка')}>{stats.nx} × {stats.ny}</Metric>
              <Metric Icon={Gauge} label={t('Скорость')}>{stats.speed.toFixed(1)} <small>{t('см/с')}</small></Metric>
              <Metric Icon={Activity} label={t('Частота')}>{stats.fps || '—'} <small>FPS</small></Metric>
              <Metric Icon={Timer} label={t('Время')}>{fmtTime(stats.elapsed)}</Metric>
            </div>
            <Receptors readings={stats.receptors} />
          </div>
        </section>
        <aside className="panel inspector" hidden={cfg.panelHidden} id="scene-settings">
          <div className="panel-head"><h2><SlidersHorizontal size={17} />{t('Параметры сцены')}</h2></div>
          <div className="group swim-group"><h3>{t('Движение хвоста')}</h3>
            <div className="example-row">
              {example && <span>{t('Поиск пищи')}</span>}
              <ExampleButton active={example} />
            </div>
            <Toggle label={t('Ручное управление')} checked={cfg.manual} change={n=>update('manual',n)} />
            {cfg.manual ? <div className="manual-settings">
            <Slider label={t('Амплитуда изгиба')} {...limits.amplitude} value={cfg.amplitude} display={cfg.amplitude+'°'} change={n=>update('amplitude',n)} />
            <Slider label={t('Частота взмахов')} {...limits.frequency} value={cfg.frequency} display={cfg.frequency.toFixed(1)+' ' + t('Гц')} change={n=>update('frequency',n)} />
            <Balance value={cfg.balance} amplitude={cfg.amplitude} change={n=>update('balance',n)} />
            </div> : <div className="neural-drive">
              <a href="./connectome.html" target="tadpole-connectome"><Network size={14} /> {t('Нервная система')} <span>↗</span></a>
              {['left','right'].map((side,i) => {
                const percent = Math.round(100 * (stats.levels?.[side] ?? 0))
                return <div key={side}>{i ? t('Справа') : t('Слева')}<i><i style={{width:percent+'%'}} /></i><b>{percent}%</b></div>
              })}
            </div>}
          </div>
          <div className="group vital-settings"><h3>{t('Голод и усталость')}</h3>
            <Slider label={t('Рост голода')} {...limits.hungerRate} value={cfg.hungerRate}
              display={fmtRate(cfg.hungerRate)} change={n=>update('hungerRate',n)} />
            <Slider label={t('Рост усталости')} {...limits.fatigueRate} value={cfg.fatigueRate}
              display={fmtRate(cfg.fatigueRate)} change={n=>update('fatigueRate',n)} />
            <Slider label={t('Снижение усталости')} {...limits.recoveryRate} value={cfg.recoveryRate}
              display={fmtRate(cfg.recoveryRate)} change={n=>update('recoveryRate',n)} />
            <p>{t('Усталость растёт с усилием хвоста и снижается в покое.')}</p>
            <div><span>{t('Здоровье за порцию')}</span><b>+{mealHealing} %</b></div>
            <div><span>{t('За каждую шкалу на 100 %')}</span><b>−{fmtRate(limitDamage)}</b></div>
          </div>
          <div className="group food-group"><h3>{t('Пища')}</h3>
            <Slider label={t('Максимум пищи')} {...limits.maxFood} value={cfg.maxFood}
              display={cfg.maxFood ? cfg.maxFood+' ' + t('шт.') : t('Вручную')} change={n=>update('maxFood',n)} />
            <Slider label={t('Восстановление пищи')} {...limits.foodRate} value={cfg.foodRate}
              display={cfg.foodRate ? cfg.foodRate.toFixed(1)+' ' + t('шт/с') : t('Выкл.')} change={n=>update('foodRate',n)} />
          </div>
          <div className="group threat-group"><h3>{t('Угрозы')}</h3>
            <Slider label={t('Количество угроз')} {...limits.threatCount} value={cfg.threatCount}
              display={cfg.threatCount ? cfg.threatCount+' ' + t('шт.') : t('Вручную')} change={n=>update('threatCount',n)} />
            <Slider label={t('Скорость угроз')} {...limits.threatSpeed} value={cfg.threatSpeed}
              display={cfg.threatSpeed+' ' + t('см/с')} change={n=>update('threatSpeed',n)} />
            <Slider label={t('Радиус обнаружения')} {...limits.chaseRadius} value={cfg.chaseRadius}
              display={cfg.chaseRadius+' ' + t('см')} change={n=>update('chaseRadius',n)} />
            <Slider label={t('Длительность погони')} {...limits.chaseDuration} value={cfg.chaseDuration}
              display={cfg.chaseDuration+' ' + t('с')} change={n=>update('chaseDuration',n)} />
            <Slider label={t('До возрождения')} {...limits.respawnTime} value={cfg.respawnTime}
              display={cfg.respawnTime+' ' + t('с')} change={n=>update('respawnTime',n)} />
          </div>
          <div className="group fluid-group"><h3>{t('Водная среда')}</h3>
            <Slider label={t('Вязкость')} {...limits.viscosity} value={cfg.viscosity} display={cfg.viscosity.toFixed(2)+' ' + t('см²/с')} change={n=>update('viscosity',n)} />
            <details className="tank-settings"><summary>{t('Размер аквариума и кисть')}</summary>
              <div className="dimensions"><Dimension label={t('Ширина')} value={cfg.width} change={n => update('width', n)} />
                <span className="times">×</span><Dimension label={t('Высота')} value={cfg.height} change={n => update('height', n)} /></div>
              <Slider label={t('Сила потока')} {...limits.strength} value={cfg.strength} display={cfg.strength+'%'} change={n=>update('strength',n)} />
              <Slider label={t('Радиус кисти')} {...limits.radius} value={cfg.radius} display={cfg.radius+' ' + t('см')} change={n=>update('radius',n)} />
            </details>
            <div className="tempo">
              <Slider label={t('Темп симуляции')} {...limits.tempo} value={cfg.tempo} display={cfg.tempo+'×'} change={n=>update('tempo',n)} />
              <div role="group" aria-label={t('Быстрый выбор темпа')}>
                {tempos.map(n=><button key={n} aria-label={t('Темп') + ' '+n+'×'} aria-pressed={cfg.tempo===n} onClick={()=>update('tempo',n)}>{n}×</button>)}
              </div>
            </div>
          </div>
          <div className="group display-group"><h3>{t('Отображение')}</h3>
            <Resolution stats={stats} value={cfg.shaderScale} change={n=>update('shaderScale',n)} />
            {cfg.display === 'scent' && <>
              <Slider label={t('Сила запахов')} {...limits.scentStrength} value={cfg.scentStrength}
                display={cfg.scentStrength+'%'} change={n=>update('scentStrength', n)} />
              <Slider label={t('Диффузия запахов')} {...limits.diffusion} value={cfg.diffusion}
                display={cfg.diffusion.toFixed(2)+' ' + t('см²/с')} change={n=>update('diffusion', n)} />
              <Slider label={t('Контраст обоняния')} {...limits.receptorContrast} value={cfg.receptorContrast}
                display={cfg.receptorContrast+'×'} change={n=>update('receptorContrast', n)} />
            </>}
            <Toggle label={t('Линии тока')} checked={cfg.lines} change={n => update('lines', n)} />
            <Toggle label={t('Траектория')} checked={cfg.trail} change={n=>update('trail',n)} />
            <Toggle label={t('Сетка тела')} checked={cfg.mesh} change={n=>update('mesh',n)} />
            <Toggle label={t('Координатная сетка')} checked={cfg.grid} change={n => update('grid', n)} />
          </div>
          <div className="solver"><Waves size={16} /><span>Stable Fluids</span><span className="solver-dim">{stats.renderer || '2D'}</span></div>
        </aside>
      </div>
      <footer className="hints"><MousePointer2 size={14} /><span>{mode === 'finger' ? t('Наведите круг на голову головастика без нажатия кнопки мыши.') : placing ? t('Клик в воде ставит точку, клик по точке убирает её.') : t('Потяните за голову для переноса, за хвост для изгиба.')}</span><i />
        <span><kbd>Shift</kbd> + <kbd>{t('ЛКМ')}</kbd> {t('поворот')}</span><i /><span><kbd>{t('ПКМ')}</kbd> {t('панорама')}</span><i /><span><kbd>{t('Колесо')}</kbd> {t('масштаб')}</span></footer>
      <footer className="hints touch-hint"><Hand size={14} />{mode === 'finger' ? t('Коснитесь головы головастика пальцем.') : placing ? t('Коснитесь воды, чтобы поставить точку. Повторное касание убирает её.') : t('Тяните за голову или хвост. Для разворота выберите «Поворот». Два пальца управляют камерой.')}</footer>
    </main>
  </>
}

createRoot(document.getElementById('root')).render(<App />)
