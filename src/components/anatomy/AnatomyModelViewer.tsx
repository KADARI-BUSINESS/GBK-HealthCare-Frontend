import { useEffect, useId, useRef, useState, type PointerEvent } from "react";
import type { ModelViewerElement } from "@google/model-viewer";
import type { AnatomyModel, AnatomyStructure } from "./anatomyCatalog";

type Point = { x: number; y: number };

function annotationPoint(event: PointerEvent<SVGSVGElement>): Point {
  const bounds = event.currentTarget.getBoundingClientRect();
  return {
    x: (event.clientX - bounds.left) / bounds.width * 1000,
    y: (event.clientY - bounds.top) / bounds.height * 1000,
  };
}

export default function AnatomyModelViewer({ model }: { model: AnatomyModel }) {
  const homeOrbit = model.cameraOrbit ?? "0deg 83deg auto";
  const homeTarget = model.cameraTarget ?? "auto auto auto";
  const homeFov = model.fieldOfView ?? "30deg";
  const viewer = useRef<ModelViewerElement>(null);
  const viewerId = useId();
  const [renderer, setRenderer] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [labels, setLabels] = useState(true);
  const [view, setView] = useState<AnatomyStructure["view"]>("exterior");
  const [selected, setSelected] = useState<AnatomyStructure | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [strokes, setStrokes] = useState<Point[][]>([]);
  const activePointer = useRef<number | null>(null);

  useEffect(() => {
    let current = true;
    void import("@google/model-viewer").then(({ ModelViewerElement }) => {
      // Each selection has one mounted viewer. Release cached geometry after it detaches.
      ModelViewerElement.modelCacheSize = 0;
      if (current) setRenderer(true);
    }).catch(() => {
      if (current) setStatus("error");
    });
    return () => { current = false; };
  }, [attempt]);

  useEffect(() => {
    const element = viewer.current;
    if (!element) return;
    const timeout = window.setTimeout(failed, 25000);
    function loaded() {
      window.clearTimeout(timeout);
      setStatus(element?.model?.materials.length ? "ready" : "error");
    }
    function failed() {
      window.clearTimeout(timeout);
      setStatus("error");
    }
    element.addEventListener("load", loaded);
    element.addEventListener("error", failed);
    // Model Viewer caches failures by URL as well as successful loads.
    const source = new URL(model.model, window.location.href);
    if (attempt) source.searchParams.set("retry", `${viewerId}-${attempt}`);
    element.src = source.href;
    return () => {
      window.clearTimeout(timeout);
      element.removeEventListener("load", loaded);
      element.removeEventListener("error", failed);
    };
  }, [renderer, attempt, model.model, viewerId]);

  useEffect(() => {
    if (status !== "ready" || !model.cavityMaterials) return;
    for (const material of viewer.current?.model?.materials ?? []) {
      const cavity = model.cavityMaterials.includes(material.name);
      // A zero mask discards the surface, including its depth. Restore the GLB's opaque materials on return.
      const visible = view === "cavities" ? cavity : !cavity;
      const [r, g, b] = material.pbrMetallicRoughness.baseColorFactor;
      material.pbrMetallicRoughness.setBaseColorFactor([r, g, b, visible ? 1 : 0]);
      material.setAlphaCutoff(0.5);
      material.setAlphaMode(visible ? "OPAQUE" : "MASK");
    }
  }, [model.cavityMaterials, status, view]);

  function clearAnnotations() {
    activePointer.current = null;
    setStrokes([]);
  }

  function zoomBy(degrees: number) {
    const element = viewer.current;
    if (!element) return;
    const next = Math.max(12, Math.min(48, element.getFieldOfView() + degrees));
    element.fieldOfView = `${next}deg`;
    element.jumpCameraToGoal();
  }

  function resetCamera() {
    if (!viewer.current) return;
    viewer.current.cameraOrbit = homeOrbit;
    viewer.current.cameraTarget = homeTarget;
    viewer.current.fieldOfView = homeFov;
    viewer.current.jumpCameraToGoal();
  }

  function changeView(next: AnatomyStructure["view"]) {
    setView(next);
    setSelected(null);
    clearAnnotations();
    resetCamera();
  }

  function selectStructure(structure: AnatomyStructure) {
    if (view !== structure.view) changeView(structure.view);
    setSelected(structure);
  }

  function drawStart(event: PointerEvent<SVGSVGElement>) {
    if (activePointer.current !== null || event.button !== 0) return;
    activePointer.current = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = annotationPoint(event);
    setStrokes((previous) => [...previous, [point]]);
  }

  function drawMove(event: PointerEvent<SVGSVGElement>) {
    if (activePointer.current !== event.pointerId) return;
    const point = annotationPoint(event);
    setStrokes((previous) => previous.map((stroke, index) =>
      index === previous.length - 1 ? [...stroke, point] : stroke));
  }

  const ready = status === "ready";
  const hotspots = labels && ready
    ? model.structures.filter((structure) => structure.view === view)
    : [];

  return <div className="anatomy-workspace">
    <div className="anatomy-stage" aria-label="Anatomy model">
      {status !== "error" && renderer && <model-viewer
        key={attempt} ref={viewer} alt={`Interactive anatomical model of the ${model.title.toLowerCase()}`}
        loading="eager" camera-controls={!drawing} disable-pan touch-action="none"
        camera-orbit={homeOrbit} camera-target={homeTarget} field-of-view={homeFov}
        min-field-of-view="12deg" max-field-of-view="48deg"
        interaction-prompt="none" environment-image="neutral">
        {hotspots.map((structure) => <button type="button" key={structure.id}
          className="anatomy-hotspot" slot={`hotspot-${structure.id}`} data-position={structure.position}
          data-normal={structure.normal} data-visibility-attribute="visible"
          aria-pressed={selected?.id === structure.id} onClick={() => selectStructure(structure)}>
          {structure.title}
        </button>)}
      </model-viewer>}
      {!ready && <div className="anatomy-static">
        <img src={model.illustration} alt={`Static illustration of the ${model.title.toLowerCase()}`} />
        <p role={status === "error" ? "alert" : "status"}>{status === "error"
          ? "3D is unavailable. Showing a static reference."
          : "Loading 3D model..."}</p>
        {status === "error" && <button type="button" onClick={() => {
          setView("exterior");
          setSelected(null);
          setDrawing(false);
          clearAnnotations();
          setStatus("loading");
          setAttempt((value) => value + 1);
        }}>Retry 3D</button>}
      </div>}
      {ready && drawing && <svg className="anatomy-annotations" viewBox="0 0 1000 1000" preserveAspectRatio="none"
        aria-label="Temporary drawing surface" onPointerDown={drawStart} onPointerMove={drawMove}
        onLostPointerCapture={() => { activePointer.current = null; }}>
        {strokes.map((stroke, index) => stroke.length === 1
          ? <circle key={index} cx={stroke[0].x} cy={stroke[0].y} r="3" />
          : <polyline key={index} points={stroke.map(({ x, y }) => `${x},${y}`).join(" ")} vectorEffect="non-scaling-stroke" />)}
      </svg>}
      {ready && <div className="anatomy-view-hint">{drawing ? "Temporary drawing mode" : "Drag to rotate. Scroll or pinch to zoom."}</div>}
    </div>
    <aside className="anatomy-controls" aria-label="Model controls and anatomy">
      <div className="anatomy-tools" role="group" aria-label="View controls">
        <button type="button" aria-label="Zoom in" disabled={!ready || drawing} onClick={() => zoomBy(-5)}>+</button>
        <button type="button" aria-label="Zoom out" disabled={!ready || drawing} onClick={() => zoomBy(5)}>&minus;</button>
        <button type="button" disabled={!ready} onClick={() => changeView("exterior")}>Reset view</button>
      </div>
      <div className="anatomy-tools" role="group" aria-label="Labels and annotations">
        <button type="button" disabled={!ready} onClick={() => setLabels((value) => !value)}>{labels ? "Hide labels" : "Show labels"}</button>
        <button type="button" disabled={!ready} aria-pressed={drawing} onClick={() => {
          clearAnnotations();
          setDrawing(!drawing);
        }}>Draw</button>
        {drawing && <button type="button" disabled={!strokes.length} onClick={clearAnnotations}>Clear annotations</button>}
      </div>
      <div className="anatomy-structures">
        <h3>Anatomical structures</h3>
        {model.cavityMaterials && <div className="anatomy-tools" role="group" aria-label="Model layers">
          <button type="button" disabled={!ready} aria-pressed={view === "exterior"} onClick={() => changeView("exterior")}>Exterior</button>
          <button type="button" disabled={!ready} aria-pressed={view === "cavities"} onClick={() => changeView("cavities")}>Ventricular cavities</button>
        </div>}
        <ul>{model.structures.map((structure) => <li key={structure.id}>
          <button type="button" aria-pressed={selected?.id === structure.id} onClick={() => selectStructure(structure)}>{structure.title}</button>
        </li>)}</ul>
        <div className="anatomy-description" aria-live="polite">
          {selected ? <><strong>{selected.title}</strong><p>{selected.description}</p></>
            : <p>Select a structure to explore its function.</p>}
        </div>
        {model.coverage && <small className="anatomy-review">{model.coverage}</small>}
        <a href={model.reference} target="_blank" rel="noreferrer">Anatomy reference</a>
        <small className="anatomy-review">GBK clinical review pending.</small>
      </div>
    </aside>
  </div>;
}
