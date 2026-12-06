import type { CheckInPayload, CheckInResult } from "./reception";

export class ReceptionRequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function isDefinitiveRejection(cause: unknown) {
  return cause instanceof ReceptionRequestError
    && cause.status >= 400 && cause.status < 500 && cause.status !== 408;
}

export function createReceptionCheckInAttempt(send: (payload: CheckInPayload) => Promise<CheckInResult>) {
  let pending: CheckInPayload | null = null;
  let sending = false;

  async function dispatch(payload: CheckInPayload, retry: boolean) {
    sending = true;
    try {
      const result = await send(payload);
      if (!Number.isSafeInteger(result?.visitId) || result.visitId <= 0) {
        throw new Error("The response did not confirm a visit.");
      }
      pending = null;
      return result;
    } catch (cause) {
      if (retry || !isDefinitiveRejection(cause)) pending = payload;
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
