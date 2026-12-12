import type { ReceptionQueueSummary } from "../../api/reception";

type QueueSnapshot =
  | { status: "loading" | "unavailable" | "error"; lastSuccessfulAt: string | null }
  | { status: "ready"; lastSuccessfulAt: string; counts: ReceptionQueueSummary };

function isQueueCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function createReceptionQueueRefresh(load: () => Promise<ReceptionQueueSummary | undefined>) {
  let snapshot: QueueSnapshot = { status: "loading", lastSuccessfulAt: null };
  let inFlight: Promise<void> | null = null;
  let refreshAfterCurrent = false;
  const listeners = new Set<() => void>();

  function publish(next: QueueSnapshot) {
    snapshot = next;
    listeners.forEach((listener) => listener());
  }

  async function readSummary(lastSuccessfulAt: string | null): Promise<QueueSnapshot> {
    try {
      const counts = await load();
      if (isQueueCount(counts?.waitingForNursing) && isQueueCount(counts?.emergencyWaiting)) {
        return { status: "ready", counts, lastSuccessfulAt: new Date().toISOString() };
      }
      return { status: "unavailable", lastSuccessfulAt };
    } catch {
      return { status: "error", lastSuccessfulAt };
    }
  }

  function refresh(afterCurrent = false): Promise<void> {
    if (inFlight) {
      refreshAfterCurrent ||= afterCurrent;
      return inFlight;
    }

    inFlight = Promise.resolve().then(async () => {
      try {
        const lastSuccessfulAt = snapshot.lastSuccessfulAt;
        publish({ status: "loading", lastSuccessfulAt });
        while (true) {
          refreshAfterCurrent = false;
          const result = await readSummary(lastSuccessfulAt);
          if (!refreshAfterCurrent || listeners.size === 0) {
            publish(result);
            return;
          }
        }
      } finally {
        inFlight = null;
      }
    });

    return inFlight;
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    refresh,
  };
}
