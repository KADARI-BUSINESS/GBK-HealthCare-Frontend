// Let a committed view start its read after React has had a chance to tear down
// a superseded effect. Cleanup also exposes a signal for its in-flight request.
export function scheduleEffect(work: (signal: AbortSignal) => void) {
  const controller = new AbortController();
  queueMicrotask(() => {
    if (!controller.signal.aborted) work(controller.signal);
  });
  return () => controller.abort();
}
