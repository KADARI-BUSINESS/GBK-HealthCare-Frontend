import { useState, type CSSProperties } from "react";
import { ACCENT_THEMES, DEFAULT_ACCENT_THEME, type AccentThemeId } from "../theme";
import "./AppearanceSettings.css";

type AppearanceSettingsProps = {
  selectedTheme: AccentThemeId;
  onSelectTheme: (theme: AccentThemeId) => void;
  onClose: () => void;
};
const featured = ["royal-violet", "ocean-blue", "emerald-green", "graphite-black", "sapphire-gold", "teal-copper", "imperial-ruby"] as const;
const palette = {
  "royal-violet": ["#201a38", "#6941c6", "#ede9fe"],
  "ocean-blue": ["#0d1b2a", "#2563eb", "#dbeafe"],
  "emerald-green": ["#10241d", "#047857", "#d1fae5"],
  "graphite-black": ["#17191e", "#475569", "#e2e8f0"],
  "sapphire-gold": ["#14243D", "#C5A46D", "#F3EBDD"],
  "teal-copper": ["#123B40", "#123B40", "#F4E5DE"],
  "imperial-ruby": ["#381925", "#8B304B", "#F4E3E8"],
} as const;
function colors(id: AccentThemeId) {
  const theme = ACCENT_THEMES.find(t => t.id === id)!;
  return featured.includes(id as typeof featured[number]) ? palette[id as typeof featured[number]] : ["#20202c", theme.primary, "#f1f1f5"];
}
function name(id: AccentThemeId) { return ACCENT_THEMES.find(t => t.id === id)!.name; }
export default function AppearanceSettings({ selectedTheme, onSelectTheme, onClose }: AppearanceSettingsProps) {
  const [preview, setPreview] = useState(selectedTheme);
  const [previousTheme, setPreviousTheme] = useState(selectedTheme);
  if (previousTheme !== selectedTheme) {
    setPreviousTheme(selectedTheme);
    setPreview(selectedTheme);
  }
  const [dark, accent, tint] = colors(preview);
  const options: AccentThemeId[] = [...featured];
  if (!options.includes(selectedTheme)) options.push(selectedTheme);
  const previewStyle = { "--preview-dark": dark, "--preview-accent": accent, "--preview-tint": tint, "--preview-decoration": preview === "teal-copper" ? "#B97860" : preview === "imperial-ruby" ? "#D6A28F" : accent, "--preview-text": ACCENT_THEMES.find(t => t.id === preview)!.text } as CSSProperties;
  return (
    <section className="appearance-settings" aria-labelledby="appearance-title">
      <header className="appearance-heading">
        <span className="appearance-symbol" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3a9 9 0 1 0 0 18h1.5a2 2 0 0 0 1.4-3.4 1.5 1.5 0 0 1 1.1-2.6H18a3 3 0 0 0 3-3c0-5-4-9-9-9Z"/><path d="M7.5 10h.01M10 6.5h.01M15 7h.01M17.5 11h.01" strokeWidth="3"/></svg></span>
        <div><h2 id="appearance-title">Appearance</h2><p>Choose the accent theme for your clinical workspace.</p></div>
      </header>
      <div className="appearance-body">
        <div className="appearance-preview" style={previewStyle} aria-label={`Preview of ${name(preview)}`}>
          <div className="appearance-preview-top"><i/><i/><i/><span>Live preview</span></div>
          <div className="appearance-preview-window" aria-hidden="true">
            <div className="appearance-preview-sidebar"><b>+</b><span>▦</span><span>▤</span><span>▱</span><span>▣</span></div>
            <div className="appearance-preview-content">
              <div className="appearance-preview-title"><strong>Consultation</strong><span>● Active</span></div>
              <div className="appearance-preview-patient"><span className="appearance-preview-avatar">P</span><div><strong>Patient overview</strong><i/><i/></div></div>
              <div className="appearance-preview-actions"><span>New consultation</span><span>View records</span></div>
            </div>
          </div>
          <p>{name(preview)} · Preview only</p>
        </div>
        <section className="appearance-theme-section" aria-labelledby="theme-choice-heading">
          <h3 id="theme-choice-heading">Choose a theme</h3>
          <div className="appearance-theme-grid" role="group" aria-label="Choose an accent colour theme">
            {options.map(id => <button type="button" key={id} className={`appearance-theme-option${preview === id ? " is-selected" : ""}`} aria-pressed={preview === id} onClick={() => setPreview(id)}>
              <span className="appearance-swatches" aria-hidden="true">{colors(id).map((color,i) => <i key={i} style={{backgroundColor:color}}/>)}</span>
              <span className="appearance-theme-name">{name(id)}{id === DEFAULT_ACCENT_THEME && <small>Recommended</small>}{!featured.includes(id as typeof featured[number]) && <small>Previous theme</small>}</span>
              <span className="appearance-theme-check" aria-hidden="true">{preview === id ? "✓" : ""}</span>
            </button>)}
          </div>
        </section>
      </div>
      <footer className="appearance-footer">
        <p className="appearance-storage-note" role="status">{preview !== selectedTheme ? "Preview selected. Apply to save." : `Current theme: ${name(selectedTheme)} · Saved in this browser when storage is available.`}</p>
        <div className="appearance-actions"><button type="button" className="appearance-reset" onClick={onClose}>Close</button><button type="button" className="appearance-reset" onClick={() => setPreview(DEFAULT_ACCENT_THEME)}>Reset to default</button><button type="button" className="appearance-apply" disabled={preview === selectedTheme} onClick={() => onSelectTheme(preview)}>✓ Apply theme</button></div>
      </footer>
    </section>
  );
}
