import PQueue from 'p-queue';
import { eq } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import * as t from '../db/schema.js';
import { withTimeout, withRetry } from './resilience.js';

/**
 * JobRunner — async work (clone, PR import, indexing, polling) on a
 * concurrency-limited p-queue, mirrored into the `jobs` table with
 * timeouts + retry/backoff.
 *
 * Handlers are registered by kind. enqueue() inserts a `jobs` row, schedules
 * the handler on the queue, and updates status/attempts/error as it runs.
 */

export type JobHandler = (payload: unknown, ctx: { jobId: string }) => Promise<unknown>;

/**
 * Optional gate in front of a job. It waits, without a slot, for whatever the job
 * needs and then calls `run`, which takes a slot, starts the time limit and
 * settles with the handler's own result once that work has really ended, even if
 * the job timed out before. Settling without calling `run` settles the job with
 * the same outcome (another run did its work).
 */
export type JobTurn = (payload: unknown, run: () => Promise<unknown>) => Promise<unknown>;

export interface JobRunnerOptions {
  concurrency?: number;
  timeoutMs?: number;
  retries?: number;
}

export interface EnqueuedJob {
  id: string;
  /** Resolves when the job finishes (or rejects if it ultimately fails). */
  done: Promise<void>;
}

export class JobRunner {
  private queue: PQueue;
  private handlers = new Map<string, { handler: JobHandler; turn?: JobTurn }>();
  /** Jobs behind a gate, which the queue does not see yet. */
  private gated = new Set<Promise<void>>();
  private timeoutMs: number;
  private retries: number;

  constructor(
    private db: Db,
    opts: JobRunnerOptions = {},
  ) {
    this.queue = new PQueue({ concurrency: opts.concurrency ?? 3 });
    this.timeoutMs = opts.timeoutMs ?? 120_000;
    this.retries = opts.retries ?? 2;
  }

  register(kind: string, handler: JobHandler, opts: { turn?: JobTurn } = {}): void {
    this.handlers.set(kind, { handler, turn: opts.turn });
  }

  async enqueue(workspaceId: string, kind: string, payload: unknown): Promise<EnqueuedJob> {
    const registered = this.handlers.get(kind);
    if (!registered) throw new Error(`No job handler registered for kind '${kind}'`);

    const [row] = await this.db
      .insert(t.jobs)
      .values({ workspaceId, kind, payload: payload as object, status: 'queued' })
      .returning({ id: t.jobs.id });
    const jobId = row!.id;
    const { handler, turn } = registered;

    const done = turn
      ? this.runBehindGate(jobId, payload, handler, turn)
      : this.runInSlot(jobId, () => handler(payload, { jobId }));

    // Most callers fire-and-forget (they never touch `done`). Without a handler,
    // a failed job becomes an unhandled rejection and Node exits — taking the
    // whole API down. The failure is already persisted on the `jobs` row; this
    // no-op only marks the promise handled. Callers that await `done` still
    // receive the rejection.
    done.catch(() => {});

    return { id: jobId, done };
  }

  /** Take a slot and run `work` with the time limit and retries. */
  private runInSlot(jobId: string, work: () => Promise<unknown>): Promise<void> {
    return this.queue.add(async () => {
      await this.db
        .update(t.jobs)
        .set({ status: 'running', startedAt: new Date() })
        .where(eq(t.jobs.id, jobId));
      try {
        await withRetry(
          () =>
            withTimeout(work(), this.timeoutMs).then(async () => {
              await this.db
                .update(t.jobs)
                .set({ attempts: 1 })
                .where(eq(t.jobs.id, jobId));
            }),
          {
            retries: this.retries,
            onRetry: async (attempt) => {
              await this.db
                .update(t.jobs)
                .set({ attempts: attempt })
                .where(eq(t.jobs.id, jobId));
            },
          },
        );
        await this.markDone(jobId);
      } catch (err) {
        await this.markFailed(jobId, err);
        throw err;
      }
    }) as Promise<void>;
  }

  private runBehindGate(
    jobId: string,
    payload: unknown,
    handler: JobHandler,
    turn: JobTurn,
  ): Promise<void> {
    const done = new Promise<void>((resolve, reject) => {
      let ran = false;
      const run = async (): Promise<unknown> => {
        ran = true;
        let work: Promise<unknown> | undefined;
        const job = this.runInSlot(jobId, () => (work = handler(payload, { jobId })));
        job.then(resolve, reject);
        // A timeout ends the job, not the work: the gate waits for the work.
        await job.catch((err) => {
          if (!work) throw err;
        });
        return work;
      };
      turn(payload, run).then(
        () => {
          if (!ran) this.markDone(jobId).then(resolve, reject);
        },
        (err) => {
          if (!ran) this.markFailed(jobId, err).then(() => reject(err), reject);
        },
      );
    });
    this.gated.add(done);
    const forget = () => void this.gated.delete(done);
    done.then(forget, forget);
    return done;
  }

  private async markDone(jobId: string): Promise<void> {
    await this.db
      .update(t.jobs)
      .set({ status: 'done', finishedAt: new Date() })
      .where(eq(t.jobs.id, jobId));
  }

  private async markFailed(jobId: string, err: unknown): Promise<void> {
    await this.db
      .update(t.jobs)
      .set({ status: 'failed', finishedAt: new Date(), error: (err as Error).message })
      .where(eq(t.jobs.id, jobId));
  }

  /** Wait for the queue to drain (useful in tests). */
  async onIdle(): Promise<void> {
    do {
      await Promise.allSettled([...this.gated]);
      await this.queue.onIdle();
    } while (this.gated.size > 0);
  }
}
