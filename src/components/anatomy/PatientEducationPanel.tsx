import { useRef, useState, type MouseEvent } from "react";
import AnatomyViewerModal from "./AnatomyViewerModal";
import { anatomyModels, type AnatomyId } from "./anatomyCatalog";
import "./AnatomyViewer.css";

export default function PatientEducationPanel({ compact = false }: { compact?: boolean } = {}) {
  const [selection, setSelection] = useState<AnatomyId | "library" | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  function open(event: MouseEvent<HTMLButtonElement>, target: AnatomyId | "library") {
    trigger.current = event.currentTarget;
    setSelection(target);
  }

  return <div className="anatomy-education">
    {!compact && <h3>Patient Education</h3>}
    {!compact && <div className="anatomy-thumbnails" aria-label="Anatomy models">
      {anatomyModels.map((model) => <button key={model.id} type="button" className="anatomy-thumbnail"
        aria-haspopup="dialog" aria-label={`Open ${model.label} in 3D`} onClick={(event) => open(event, model.id)}>
        <img src={model.illustration} width={40} height={40} alt="" />
        <span>{model.label}</span>
      </button>)}
    </div>}
    <button type="button" className="anatomy-open" aria-haspopup="dialog"
      onClick={(event) => open(event, "library")}>
      {compact ? "Anatomy library" : "Open anatomy library"} <span aria-hidden="true">&rarr;</span>
    </button>
    {selection && <AnatomyViewerModal initialSelection={selection} onDismiss={() => {
      setSelection(null);
      requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
    }} />}
  </div>;
}
