import { useEffect, useId, useRef, useState } from "react";
import AnatomyModelViewer from "./AnatomyModelViewer";
import { anatomyCatalog, anatomyModels, type AnatomyId } from "./anatomyCatalog";

export default function AnatomyViewerModal({ initialSelection, onDismiss }: {
  initialSelection: AnatomyId | "library";
  onDismiss: () => void;
}) {
  const [selection, setSelection] = useState(initialSelection);
  const model = selection === "library" ? null : anatomyCatalog[selection];
  const dialog = useRef<HTMLDialogElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const title = useId();
  const disclaimer = useId();
  const [presenting, setPresenting] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    const presentation = surface.current;
    if (!element || !presentation) return;
    element.showModal();
    closeButton.current?.focus();
    const syncFullscreen = () => {
      if (document.fullscreenElement !== presentation) setPresenting(false);
    };
    document.addEventListener("fullscreenchange", syncFullscreen);
    return () => {
      document.removeEventListener("fullscreenchange", syncFullscreen);
      if (document.fullscreenElement === presentation) void document.exitFullscreen().catch(() => undefined);
      element.close();
    };
  }, []);

  function switchFromGrid(next: AnatomyId | "library") {
    setSelection(next);
    heading.current?.focus({ preventScroll: true });
  }

  async function togglePresentation() {
    const element = surface.current;
    if (!element) return;
    if (presenting) {
      setPresenting(false);
      if (document.fullscreenElement === element) await document.exitFullscreen().catch(() => undefined);
    } else {
      setPresenting(true);
      await element.requestFullscreen?.().catch(() => undefined);
    }
  }

  return <dialog ref={dialog} className="anatomy-dialog" data-presenting={presenting}
    aria-labelledby={title} aria-describedby={disclaimer} onCancel={(event) => {
      event.preventDefault();
      onDismiss();
    }}>
    <div ref={surface} className="anatomy-dialog-content">
      <header className="anatomy-header">
        <div><h2 id={title} ref={heading} tabIndex={-1}>{model?.title ?? "Anatomy library"}</h2>
          <p id={disclaimer}>Educational reference anatomy. For teaching only. Patient imaging and diagnosis require separate clinical tools.</p>
        </div>
        <div className="anatomy-header-actions">
          {model && <>
            <label className="anatomy-switch">Organ
              <select value={selection} onChange={(event) => setSelection(event.target.value as AnatomyId)}>
                {anatomyModels.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
              </select>
            </label>
            <button type="button" onClick={() => switchFromGrid("library")}>All organs</button>
          </>}
          <button ref={closeButton} type="button" onClick={onDismiss}>Close</button>
        </div>
      </header>
      {model ? <AnatomyModelViewer key={model.id} model={model} /> :
        <div className="anatomy-library-grid" aria-label="Choose an organ">
          {anatomyModels.map((option) => <button key={option.id} type="button"
            onClick={() => switchFromGrid(option.id)}>
            <img src={option.illustration} alt="" />
            <span><strong>{option.label}</strong><small>{option.specialty}</small></span>
          </button>)}
        </div>}
      <footer className="anatomy-footer">
        <div>
          {model && <small>{model.credit} <a href={model.provenance} target="_blank" rel="noreferrer">Model provenance</a></small>}
        </div>
        <div className="anatomy-footer-actions">
          {(model || presenting) && <button type="button" onClick={() => void togglePresentation()}>{presenting ? "Exit fullscreen" : "Fullscreen"}</button>}
          <button type="button" className="anatomy-return" onClick={onDismiss}>Return to consultation</button>
        </div>
      </footer>
    </div>
  </dialog>;
}
