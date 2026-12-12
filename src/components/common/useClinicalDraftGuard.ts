import { useEffect } from "react";
import type { RefObject } from "react";
import { useAppDialogs } from "./AppDialogContext";

export type ClinicalLeaveGuard = RefObject<((leavingPage?: boolean) => Promise<boolean>) | null>;

export function useClinicalDraftGuard(dirty: boolean, busy: boolean, guardRef?: ClinicalLeaveGuard) {
  const { confirm } = useAppDialogs();
  useEffect(() => {
    let skipBeforeUnload = false;
    if (guardRef) {
      guardRef.current = async (leavingPage = false) => {
        if (busy) return false;
        const approved = !dirty || await confirm({
          title: "Discard unsaved clinical changes?",
          description: "Your current consultation or clinical order changes have not been saved.",
          variant: "warning",
          confirmLabel: "Leave without saving",
          cancelLabel: "Keep editing",
        });
        if (approved && dirty && leavingPage) skipBeforeUnload = true;
        return approved;
      };
    }
    function beforeUnload(event: BeforeUnloadEvent) {
      if (skipBeforeUnload) {
        skipBeforeUnload = false;
        return;
      }
      event.preventDefault();
      event.returnValue = true;
    }
    if (dirty || busy) window.addEventListener("beforeunload", beforeUnload);
    return () => {
      if (guardRef) guardRef.current = null;
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, [busy, confirm, dirty, guardRef]);
}
