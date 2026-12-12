import { useEffect, useRef, useState } from 'react';
import { anatomyCatalog } from '../../src/components/anatomy/anatomyCatalog';
import type { HeartLook, Organ, RenderMode, Version } from './catalog';
import { createAnatomyScene } from './scene';
import type { FirstFrame, Structure } from './scene';

type ModelState = 'loading' | 'ready' | 'error';
type Scene = ReturnType<typeof createAnatomyScene>;

export default function Viewer({ organ, version, mode, look }: { organ: Organ; version: Version; mode: RenderMode; look: HeartLook }) {
  const workspace = useRef<HTMLDivElement>(null);
  const commits = useRef(0);
  const viewport = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLDivElement>(null);
  const scene = useRef<Scene>(null);
  const [status, setStatus] = useState<ModelState>('loading');
  const [attempt, setAttempt] = useState(0);
  const [progress, setProgress] = useState<number | null>(null);
  const [structures, setStructures] = useState<Structure[]>([]);
  const [search, setSearch] = useState('');
  const [metrics, setMetrics] = useState<FirstFrame | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [hidden, setHidden] = useState<number[]>([]);
  const [isolated, setIsolated] = useState(false);
  const [opacity, setOpacity] = useState(1);
  const [labels, setLabels] = useState(true);
  const [rotate, setRotate] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const heartReview = organ === 'heart' && version === 'Phase 4';

  useEffect(() => {
    if (workspace.current) workspace.current.dataset.reactCommits = String(++commits.current);
  });

  useEffect(() => {
    let current: Scene | undefined;
    try {
      current = createAnatomyScene(host.current!, label.current!, organ, version, mode, {
        progress: setProgress,
        loaded: (next, firstFrame) => {
          setStructures(next);
          setMetrics(firstFrame);
          setStatus('ready');
        },
        selected: id => {
          setSelected(id);
          if (id === null) setIsolated(false);
        },
        failed: () => setStatus('error'),
      });
      scene.current = current;
    } catch {
      // Defer the fallback transition when WebGL initialization fails synchronously.
      const timer = window.setTimeout(() => setStatus('error'), 0);
      return () => window.clearTimeout(timer);
    }
    return () => { scene.current = null; current?.dispose(); };
  }, [organ, version, mode, attempt]);

  useEffect(() => {
    scene.current?.apply({ selected, hidden, isolated, opacity, labels, rotate, look });
  }, [selected, hidden, isolated, opacity, labels, rotate, look, attempt]);

  useEffect(() => {
    const change = () => setFullscreen(document.fullscreenElement === viewport.current);
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setExpanded(false); };
    document.addEventListener('fullscreenchange', change);
    window.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('fullscreenchange', change);
      window.removeEventListener('keydown', escape);
    };
  }, []);

  async function present() {
    if (expanded) return setExpanded(false);
    if (fullscreen) return document.exitFullscreen();
    const element = viewport.current!;
    try {
      await Promise.race([
        element.requestFullscreen(),
        new Promise(resolve => window.setTimeout(resolve, 750)),
      ]);
      if (document.fullscreenElement === element) return;
    } catch {
      // Expanded local presentation is available when the browser blocks fullscreen.
    }
    setExpanded(true);
  }

  function select(id: number | null) {
    setSelected(id);
    if (id === null) setIsolated(false);
    else setHidden(previous => previous.filter(value => value !== id));
  }

  function toggleSelected() {
    if (selected === null) return;
    setIsolated(false);
    setHidden(previous => previous.includes(selected) ? previous.filter(id => id !== selected) : [...previous, selected]);
  }

  return (
    <div className="workspace" ref={workspace} data-model-state={status}>
      <div className={`viewport${heartReview ? ' heart-studio' : ''}${expanded ? ' expanded' : ''}`} ref={viewport}>
        <div className="surface" ref={host} data-metrics={metrics ? JSON.stringify(metrics) : undefined}>
          <div className="mesh-label" ref={label} hidden />
        </div>
        {status === 'loading' && <div className="stage-message" role="status">
          <span>{progress === 1 ? 'Preparing anatomy…' : 'Loading anatomy…'}</span>
          <progress aria-label="Model download" value={progress ?? undefined} max={1} />
        </div>}
        {status === 'error' && <div className="stage-message failure" role="alert">
          <img src={anatomyCatalog[organ].illustration} alt="Static illustration of the existing GBK model" />
          <span>3D preview unavailable. Showing the existing illustration.</span>
          <button onClick={() => { setProgress(null); setStatus('loading'); setAttempt(value => value + 1); }}>Retry 3D preview</button>
        </div>}
        <div className="camera-tools" aria-label="Camera controls">
          <button disabled={status !== 'ready'} onClick={() => scene.current?.zoom(1.2)} aria-label="Zoom in">+</button>
          <button disabled={status !== 'ready'} onClick={() => scene.current?.zoom(1 / 1.2)} aria-label="Zoom out">−</button>
          <button disabled={status !== 'ready'} onClick={() => scene.current?.reset()}>Reset camera</button>
          <button disabled={status !== 'ready'} onClick={() => void present()}>{fullscreen || expanded ? 'Exit fullscreen' : 'Fullscreen'}</button>
        </div>
        {heartReview && <div className="heart-views" aria-label="Heart camera presets">
          <button disabled={status !== 'ready'} onClick={() => scene.current?.heartView('front')}>Front</button>
          <button disabled={status !== 'ready'} onClick={() => scene.current?.heartView('side')}>Side</button>
          <button disabled={status !== 'ready'} onClick={() => scene.current?.heartView('rear')}>Rear</button>
          <button disabled={status !== 'ready'} onClick={() => scene.current?.heartDetail()}>Tissue detail</button>
        </div>}
      </div>
      <aside className="structure-panel" aria-label="Anatomical structure controls">
        <h3>Structures</h3>
        {heartReview && look === 'educational' && <p className="heart-legend">
          <span className="legend-arteries">Arteries</span><span className="legend-veins">Veins</span>
          <span className="legend-pulmonary">Pulmonary arteries</span><span className="legend-coronary">Coronary arteries</span>
          <span className="legend-valves">Valves</span>
        </p>}
        <input aria-label="Search structures" type="search" placeholder="Search structures"
          value={search} onChange={event => setSearch(event.target.value)} disabled={status !== 'ready'} />
        <label htmlFor="structure">Select structure</label>
        <select id="structure" disabled={status !== 'ready'} value={selected ?? ''} onChange={event => select(event.target.value ? Number(event.target.value) : null)}>
          <option value="">Whole model</option>
          {structures.filter(item => item.id === selected || item.label.toLowerCase().includes(search.trim().toLowerCase()))
            .map(item => <option key={item.id} value={item.id}>{item.label}{hidden.includes(item.id) ? ' (hidden)' : ''}</option>)}
        </select>
        <div className="structure-actions">
          <button disabled={selected === null} onClick={toggleSelected}>{selected !== null && hidden.includes(selected) ? 'Show structure' : 'Hide structure'}</button>
          <button disabled={selected === null || hidden.includes(selected)} aria-pressed={isolated} onClick={() => setIsolated(value => !value)}>{isolated ? 'Exit isolation' : 'Isolate structure'}</button>
          <button disabled={status !== 'ready'} onClick={() => { setHidden([]); setIsolated(false); }}>Show all</button>
        </div>
        <label htmlFor="opacity">Surrounding opacity <output>{Math.round(opacity * 100)}%</output></label>
        <input id="opacity" type="range" min=".18" max="1" step=".01" value={opacity} disabled={status !== 'ready' || isolated} onChange={event => setOpacity(Number(event.target.value))} />
        <label className="toggle"><input type="checkbox" checked={labels} onChange={event => setLabels(event.target.checked)} /> Show labels</label>
        <label className="toggle"><input type="checkbox" checked={rotate} onChange={event => setRotate(event.target.checked)} /> Auto-rotate</label>
        <p className="gesture">Drag to rotate. Right-drag or use arrow keys to pan. On touch, drag to rotate and use two fingers to pan or zoom.</p>
      </aside>
    </div>
  );
}

