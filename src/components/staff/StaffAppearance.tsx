import { useEffect, useRef, useState } from "react";
import AppearanceSettings from "../AppearanceSettings";
import { ACCENT_THEME_STORAGE_KEY, DEFAULT_ACCENT_THEME, isAccentThemeId, type AccentThemeId } from "../../theme";
import "./StaffAppearance.css";

export default function StaffAppearance({ name, initials, disabled }: { name: string; initials: string; disabled: boolean }) {
  const [theme, setTheme] = useState<AccentThemeId>(() => {
    try {
      const stored = localStorage.getItem(ACCENT_THEME_STORAGE_KEY);
      return isAccentThemeId(stored) ? stored : DEFAULT_ACCENT_THEME;
    } catch { return DEFAULT_ACCENT_THEME; }
  });
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem(ACCENT_THEME_STORAGE_KEY, theme); } catch { /* Session-only preference. */ }
  }, [theme]);
  function showAppearance() {
    if (!dialog.current || dialog.current.open) return;
    dialog.current.showModal();
    setOpen(true);
  }
  return <>
    <button ref={trigger} type="button" className="staff-appearance-trigger" disabled={disabled} aria-label="Appearance settings" aria-haspopup="dialog" onClick={showAppearance}>
      <strong>{name}</strong><span className="staff-task-avatar" aria-hidden="true">{initials}</span>
    </button>
    <dialog ref={dialog} className="staff-appearance-dialog" aria-label="Staff appearance settings" onClose={() => { setOpen(false); trigger.current?.focus(); }}>
      <div className="staff-appearance-toolbar"><span>Workspace settings</span><button type="button" onClick={() => dialog.current?.close()} aria-label="Close appearance settings">Close</button></div>
      {open && <AppearanceSettings selectedTheme={theme} onSelectTheme={(next) => { setTheme(next); dialog.current?.close(); }} onClose={() => dialog.current?.close()} />}
    </dialog>
  </>;
}
