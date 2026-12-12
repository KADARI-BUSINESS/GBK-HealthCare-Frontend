import { lazy, Suspense, useState } from 'react';
import { anatomyCatalog } from '../../src/components/anatomy/anatomyCatalog';
import { heartLooks, organs, versions } from './catalog';
import type { HeartLook, Organ, RenderMode, Version } from './catalog';
import './review.css';
import attribution from './ATTRIBUTION.md?url';

const Viewer = lazy(() => import('./Viewer'));
const params = new URLSearchParams(location.search);
const initialOrgan = organs.find(organ => organ === params.get('organ')) ?? 'heart';
const initialVersion = versions.find(version => version === params.get('version') && (version !== 'Phase 4' || initialOrgan === 'heart'))
  ?? (initialOrgan === 'heart' ? 'Phase 4' : 'Phase 3');
const looks: Record<HeartLook, string> = {
  realistic: 'Realistic Anatomy', educational: 'Educational Anatomy', phase3: 'Phase 3 appearance',
};

export default function Review() {
  const [organ, setOrgan] = useState<Organ>(initialOrgan);
  const [version, setVersion] = useState<Version>(initialVersion);
  const [look, setLook] = useState<HeartLook>(heartLooks.find(value => value === params.get('look')) ?? 'realistic');
  const [mode, setMode] = useState<RenderMode>(params.get('mode') === 'performance' ? 'performance' : 'quality');
  const [open, setOpen] = useState(params.has('open'));
  const model = anatomyCatalog[organ];
  const heartReview = organ === 'heart' && version === 'Phase 4';

  function chooseOrgan(id: Organ) {
    if (id === organ) return;
    if (version === 'Phase 4') setVersion('Phase 3');
    setOrgan(id);
  }

  return (
    <main className="review">
      <header className="review-header">
        <p className="brand">GBK HealthCare</p>
        <h1>Anatomy material review</h1>
        <p>Educational prototype. Procedural surface appearance awaits GBK clinician review.</p>
      </header>
      <div className="choices">
        <nav aria-label="Organs">
          {organs.map(id => <button key={id} aria-pressed={organ === id} onClick={() => chooseOrgan(id)}>{anatomyCatalog[id].label}</button>)}
        </nav>
        <nav aria-label="Model versions">
          {versions.filter(value => value !== 'Phase 4' || organ === 'heart')
            .map(value => <button key={value} aria-pressed={version === value} onClick={() => setVersion(value)}>{value}</button>)}
        </nav>
      </div>
      <section className="organ-heading">
        <h2>{model.title}</h2>
        <p>{{ Existing: 'Current GBK geometry and source materials', 'Phase 1': 'Atlas geometry with the Phase 1 flat materials', 'Phase 2': 'Previous atlas materials with procedural surface relief', 'Phase 3': 'Refined tissue materials and an optimized interactive renderer', 'Phase 4': 'Complete atlas heart with a choice of surface treatments' }[version]}</p>
        {heartReview && <nav className="heart-looks" aria-label="Heart appearance">
          {heartLooks.map(value => <button key={value} aria-pressed={look === value} onClick={() => setLook(value)}>{looks[value]}</button>)}
        </nav>}
        {(version === 'Phase 3' || heartReview) && <label className="mode">Rendering
          <select value={mode} onChange={event => setMode(event.target.value === 'performance' ? 'performance' : 'quality')}>
            <option value="quality">High quality</option>
            <option value="performance">Performance</option>
          </select>
        </label>}
      </section>
      {open ? (
        <Suspense fallback={<p role="status">Opening the 3D viewer…</p>}>
          <Viewer key={`${organ}/${version}/${mode}`} organ={organ} version={version} mode={mode} look={look} />
        </Suspense>
      ) : (
        <div className="open-view">
          <button className="primary" onClick={() => setOpen(true)}>Open 3D comparison</button>
        </div>
      )}
      <footer>
        {version === 'Existing' ? (
          <a href={model.provenance} target="_blank" rel="noreferrer">Existing model source and attribution</a>
        ) : (
          <a href="https://hubmapconsortium.github.io/ccf/pages/ccf-3d-reference-library.html" target="_blank" rel="noreferrer">
            Human Reference Atlas · HuBMAP · CC BY 4.0
          </a>
        )}
        {organ === 'brain' && version !== 'Existing' && <span> · Allen Institute source anatomy</span>}
        <span> · </span><a href={attribution} download>Credits and modifications</a>
      </footer>
    </main>
  );
}


