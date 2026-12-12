import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { clinicCalendarDate } from "./clinicCalendarDate";
import "./DatePicker.css";

type DatePickerProps = {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder?: string;
  name?: string;
  required?: boolean;
  disabled?: boolean;
  minDate?: string;
  maxDate?: string;
  clearable?: boolean;
};

function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function dateFromKey(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day, 12);
}

const fullDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" });
const compactDate = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" });
const monthNames = Array.from({ length: 12 }, (_, month) => new Date(2020, month, 1).toLocaleDateString("en-GB", { month: "long" }));

export default function DatePicker({ id, value, onChange, label, placeholder = "Choose date", name, required = false, disabled = false, minDate, maxDate, clearable = false }: DatePickerProps) {
  const [open, setOpen] = useState(false);
  const [inlineFallback, setInlineFallback] = useState(false);
  const popupId = useId();
  const [month, setMonth] = useState(() => {
    const initial = value ? dateFromKey(value) : new Date();
    return new Date(initial.getFullYear(), initial.getMonth(), 1);
  });
  const [focusDate, setFocusDate] = useState(value || dateKey(new Date()));
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const focusedDay = useRef<HTMLButtonElement>(null);
  const focusDay = useRef(false);
  const today = clinicCalendarDate();
  const supportsPopover = typeof HTMLElement !== "undefined" && "showPopover" in HTMLElement.prototype;
  const calendarOpen = open && !disabled;
  const start = new Date(month.getFullYear(), month.getMonth(), 1);
  start.setDate(1 - start.getDay());
  const days = Array.from({ length: 42 }, (_, i) => {
    const date = new Date(start);
    date.setDate(start.getDate() + i);
    return { date, key: dateKey(date) };
  });
  const firstYear = Math.min(new Date().getFullYear() - 100, month.getFullYear());
  const lastYear = Math.max(new Date().getFullYear() + 50, month.getFullYear());

  useEffect(() => {
    if (!calendarOpen) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target) && !popup.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [calendarOpen]);

  useLayoutEffect(() => {
    const anchor = trigger.current;
    const panel = popup.current;
    if (!calendarOpen || !panel || !anchor || inlineFallback) return;
    if (supportsPopover) panel.showPopover();
    function reposition() {
      if (!panel || !anchor) return;
      const viewport = window.visualViewport;
      const left = viewport?.offsetLeft ?? 0;
      const top = viewport?.offsetTop ?? 0;
      const width = viewport?.width ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      const gap = 8;
      const margin = 12;
      panel.style.width = `${Math.min(352, width - 2 * margin)}px`;
      panel.style.maxHeight = `${height - 2 * margin}px`;
      const rect = anchor.getBoundingClientRect();
      const panelHeight = panel.offsetHeight;
      const below = rect.bottom + gap;
      const above = rect.top - panelHeight - gap;
      const y = below + panelHeight <= top + height - margin ? below
        : above >= top + margin ? above : top + (height - panelHeight) / 2;
      panel.style.left = `${Math.max(left + margin, Math.min(rect.left, left + width - panel.offsetWidth - margin))}px`;
      panel.style.top = `${Math.max(top + margin, y)}px`;
    }
    reposition();
    const frame = window.requestAnimationFrame(reposition);
    window.addEventListener("scroll", reposition, true);
    window.addEventListener("resize", reposition);
    window.visualViewport?.addEventListener("resize", reposition);
    window.visualViewport?.addEventListener("scroll", reposition);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", reposition, true);
      window.removeEventListener("resize", reposition);
      window.visualViewport?.removeEventListener("resize", reposition);
      window.visualViewport?.removeEventListener("scroll", reposition);
      if (supportsPopover && panel.matches(":popover-open")) panel.hidePopover();
    };
  }, [calendarOpen, inlineFallback, supportsPopover]);

  useLayoutEffect(() => {
    if (calendarOpen && focusDay.current) {
      focusDay.current = false;
      focusedDay.current?.focus({ preventScroll: true });
    }
  }, [calendarOpen, month, focusDate]);

  const isAllowed = (key: string) => (!minDate || key >= minDate) && (!maxDate || key <= maxDate);
  function toggleCalendar() {
    if (!open) {
      setInlineFallback(!supportsPopover && Boolean(trigger.current?.closest('[aria-modal="true"]')));
      const selected = value || today;
      const focus = minDate && selected < minDate ? minDate : maxDate && selected > maxDate ? maxDate : selected;
      const date = dateFromKey(focus);
      setMonth(new Date(date.getFullYear(), date.getMonth(), 1));
      setFocusDate(focus);
      focusDay.current = true;
    }
    setOpen(!open);
  }
  const choose = (key: string) => {
    if (!isAllowed(key)) return;
    onChange(key);
    setFocusDate(key);
    setOpen(false);
    trigger.current?.focus();
  };

  function moveFocus(next: Date) {
    const nextKey = dateKey(next);
    if (!isAllowed(nextKey)) return;
    focusDay.current = true;
    setFocusDate(nextKey);
    setMonth(new Date(next.getFullYear(), next.getMonth(), 1));
  }

  function jumpToMonth(year: number, monthIndex: number) {
    const firstOfMonth = new Date(year, monthIndex, 1);
    setMonth(firstOfMonth);
    const monthLength = new Date(year, monthIndex + 1, 0).getDate();
    const firstAllowed = Array.from({ length: monthLength }, (_, i) => dateKey(new Date(year, monthIndex, i + 1))).find(isAllowed);
    setFocusDate(firstAllowed || dateKey(firstOfMonth));
  }

  const dateLabel = value ? compactDate.format(dateFromKey(value)) : placeholder;
  const calendar = calendarOpen && <div ref={popup} id={popupId}
    className={`follow-up-calendar-popover${inlineFallback ? " is-inline" : ""}`}
    popover={supportsPopover ? "manual" : undefined}
    role="dialog" aria-label={`Choose ${label}`}>
      <div className="follow-up-calendar-header">
        <button type="button" className="calendar-nav-button" aria-label="Previous month" onClick={() => jumpToMonth(month.getFullYear(), month.getMonth() - 1)}>‹</button>
        <div className="follow-up-calendar-month-selects">
          <select aria-label="Calendar month" value={month.getMonth()} onChange={(event) => jumpToMonth(month.getFullYear(), Number(event.target.value))}>{monthNames.map((monthName, i) => <option key={monthName} value={i}>{monthName}</option>)}</select>
          <select aria-label="Calendar year" value={month.getFullYear()} onChange={(event) => jumpToMonth(Number(event.target.value), month.getMonth())}>{Array.from({ length: lastYear - firstYear + 1 }, (_, i) => firstYear + i).map((year) => <option key={year}>{year}</option>)}</select>
        </div>
        <button type="button" className="calendar-nav-button" aria-label="Next month" onClick={() => jumpToMonth(month.getFullYear(), month.getMonth() + 1)}>›</button>
      </div>
      <div className="follow-up-calendar-weekdays" aria-hidden="true">{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => <span key={day}>{day}</span>)}</div>
      <div className="follow-up-calendar-grid" role="group" aria-label={`${monthNames[month.getMonth()]} ${month.getFullYear()}`}>
        {days.map(({ date, key }) => {
          const selected = key === value;
          const disabledDay = !isAllowed(key);
          const target = key === focusDate;
          return <button ref={target ? focusedDay : undefined} type="button" key={key} className={["follow-up-calendar-day", date.getMonth() !== month.getMonth() ? "is-outside-month" : "", selected ? "is-selected" : "", key === today ? "is-today" : ""].filter(Boolean).join(" ")} aria-label={fullDate.format(date)} aria-pressed={selected} aria-current={key === today ? "date" : undefined} disabled={disabledDay} tabIndex={target ? 0 : -1} onKeyDown={(event) => {
            const keyMoves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -date.getDay(), End: 6 - date.getDay() };
            if (event.key === "PageUp" || event.key === "PageDown") {
              const months = (event.key === "PageUp" ? -1 : 1) * (event.shiftKey ? 12 : 1);
              const targetMonth = date.getMonth() + months;
              const lastDay = new Date(date.getFullYear(), targetMonth + 1, 0).getDate();
              event.preventDefault();
              moveFocus(new Date(date.getFullYear(), targetMonth, Math.min(date.getDate(), lastDay), 12));
            } else if (event.key in keyMoves) {
              event.preventDefault();
              const next = dateFromKey(key);
              next.setDate(next.getDate() + keyMoves[event.key]);
              moveFocus(next);
            }
          }} onClick={() => choose(key)}>{date.getDate()}</button>;
        })}
      </div>
      <div className="follow-up-calendar-footer"><span>{value ? `Selected: ${dateLabel}` : "No date selected"}</span>
        {clearable && value && <button type="button" onClick={() => { onChange(""); setOpen(false); trigger.current?.focus(); }}>Clear</button>}
        <button type="button" disabled={!isAllowed(today)} onClick={() => choose(today)}>Today</button>
      </div>
    </div>;

  return <div className="gbk-date-picker" ref={root} onBlur={(event) => {
    if (calendarOpen && event.relatedTarget instanceof Node &&
      !root.current?.contains(event.relatedTarget) && !popup.current?.contains(event.relatedTarget)) setOpen(false);
  }} onKeyDown={(event) => {
    if (!calendarOpen || event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    setOpen(false);
    trigger.current?.focus();
  }}>
    {name && <input type="hidden" name={name} value={value} />}
    <button ref={trigger} id={id} type="button" className={`follow-up-date-trigger${calendarOpen ? " is-open" : ""}`} aria-haspopup="dialog" aria-expanded={calendarOpen} aria-controls={calendarOpen ? popupId : undefined} aria-label={`${label}${required ? ", required" : ""}: ${dateLabel}`} disabled={disabled} onClick={toggleCalendar}>
      <span className="follow-up-date-trigger-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="4" y="6" width="16" height="14" rx="2" /><path d="M4 10h16M8 4v4m8-4v4" /></svg></span>
      <span className={`gbk-date-trigger-value ${value ? "has-date" : "placeholder-date"}`}>{dateLabel}</span>
      <svg className="gbk-date-chevron" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m5 8 5 5 5-5" /></svg>
    </button>
    {required && !value && <span className="gbk-date-required">Required</span>}
    {calendar && (supportsPopover || inlineFallback ? calendar : createPortal(calendar, document.body))}
  </div>;
}
