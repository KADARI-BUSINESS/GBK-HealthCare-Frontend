import { useEffect } from "react";
import type { RefObject } from "react";

export type ClinicalLeaveGuard = RefObject<(() => boolean) | null>;

export function useClinicalDraftGuard(dirty: boolean, busy: boolean, guardRef?: ClinicalLeaveGuard) {
  useEffect(() => {
    if (guardRef) {
      guardRef.current = () => !busy && (!dirty || window.confirm("Leave without saving your clinical changes?"));
    }
    function beforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    if (dirty || busy) window.addEventListener("beforeunload", beforeUnload);
    return () => {
      if (guardRef) guardRef.current = null;
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, [busy, dirty, guardRef]);
}
