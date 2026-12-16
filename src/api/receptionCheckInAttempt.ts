import type { CheckInPayload, CheckInResult } from "./reception";

export class ReceptionRequestError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function isDefinitiveRejection(cause: unknown) {
  return cause instanceof ReceptionRequestError
    && [400, 401, 403, 404, 422].includes(cause.status);
}

export function createReceptionCheckInAttempt(
  send: (payload: CheckInPayload) => Promise<CheckInResult>,
  receipt?: { remember: (key: string) => void; clear: (key: string) => void },
) {
  let pending: CheckInPayload | null = null;
  let sending = false;

  async function dispatch(payload: CheckInPayload, retry: boolean) {
    sending = true;
    try {
      receipt?.remember(payload.requestKey);
      const result = await send(payload);
      if (!Number.isSafeInteger(result?.visitId) || result.visitId <= 0) {
        throw new Error("The response did not confirm a visit.");
      }
      pending = null;
      receipt?.clear(payload.requestKey);
      return result;
    } catch (cause) {
      if (retry || !isDefinitiveRejection(cause)) pending = payload;
      else receipt?.clear(payload.requestKey);
      throw cause;
    } finally {
      sending = false;
    }
  }

  return {
    hasUnconfirmedAttempt: () => pending !== null,
    submit(payload: CheckInPayload) {
      if (sending || pending) throw new Error("Resolve the previous check-in before submitting another.");
      return dispatch(structuredClone(payload), false);
    },
    retry() {
      if (sending || !pending) throw new Error("No check-in is available to retry.");
      return dispatch(pending, true);
    },
  };
}

const receiptUuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function checkInReceiptSlot(staffId: number, storage?: Storage) {
  const slot = `gbk.reception.pending.${staffId}`;
  function read() {
    try {
      const value = (storage ?? window.sessionStorage).getItem(slot);
      return value && receiptUuid.test(value) ? value : null;
    } catch {
      return null;
    }
  }

  return {
    read,
    remember(key: string) {
      if (!receiptUuid.test(key)) return;
      try {
        (storage ?? window.sessionStorage).setItem(slot, key);
      } catch {
        // Same-page replay remains available when session storage is blocked.
      }
    },
    clear(key: string) {
      try {
        if (read() === key) (storage ?? window.sessionStorage).removeItem(slot);
      } catch {
        // A remaining key will be reconciled through the same read-only lookup.
      }
    },
  };
}
