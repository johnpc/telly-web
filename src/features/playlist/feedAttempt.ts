// The measured facts of one feed request, and the two small machines that
// collect them: a mutable log frozen into a `FeedAttempt` at every exit, and
// a deadline that aborts the request on its own timeout (or when the caller
// aborts) and can say which of the two happened.

/** The measured facts of one feed request, reported verbatim by the diagnostics report. */
export interface FeedAttempt {
  proxyConfigured: boolean;
  /** True when the body came through the CORS proxy rather than directly. */
  proxied: boolean;
  status: number | null;
  contentType: string | null;
  finalUrl: string | null;
  bytes: number;
  elapsedMs: number;
}

/** Mutable bookkeeping of the request in flight; frozen into a `FeedAttempt` on every exit. */
export class AttemptLog {
  proxied = false;
  status: number | null = null;
  contentType: string | null = null;
  finalUrl: string | null = null;
  bytes = 0;

  constructor(
    readonly proxyConfigured: boolean,
    private readonly startedMs: number,
    private readonly clock: () => number,
  ) {}

  onResponse(response: Response): void {
    this.status = response.status;
    this.contentType = response.headers.get('content-type');
    this.finalUrl = response.url === '' ? null : response.url;
  }

  snapshot(): FeedAttempt {
    const { proxyConfigured, proxied: viaProxy, status, contentType, finalUrl, bytes } = this;
    const elapsedMs = Math.max(0, this.clock() - this.startedMs);
    return { proxyConfigured, proxied: viaProxy, status, contentType, finalUrl, bytes, elapsedMs };
  }
}

/** Aborts the request on its own deadline or on the caller's signal; `expired` tells the two apart. */
export class Deadline {
  private readonly controller = new AbortController();
  private readonly timer: ReturnType<typeof setTimeout>;
  expired = false;

  constructor(timeoutMs: number, callerSignal: AbortSignal | undefined) {
    this.timer = setTimeout(() => {
      this.expired = true;
      this.controller.abort();
    }, timeoutMs);
    callerSignal?.addEventListener('abort', () => this.controller.abort());
  }

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  release(): void {
    clearTimeout(this.timer);
  }
}
