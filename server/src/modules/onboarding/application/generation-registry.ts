/**
 * Which repos are generating, held in memory: a restart clears it. Each run has a
 * token; a run that expired or was replaced must not write.
 */
const EXPIRY_MS = 110_000;

interface Run {
  token: string;
  startedAt: number;
}

export class GenerationRegistry {
  private runs = new Map<string, Run>();

  constructor(
    private now: () => number,
    private newToken: () => string,
  ) {}

  private current(repoId: string): Run | undefined {
    const run = this.runs.get(repoId);
    if (run && this.now() - run.startedAt >= EXPIRY_MS) {
      this.runs.delete(repoId);
      return undefined;
    }
    return run;
  }

  /** A token for a new run, or null while one is running. */
  begin(repoId: string): string | null {
    if (this.current(repoId)) return null;
    const token = this.newToken();
    this.runs.set(repoId, { token, startedAt: this.now() });
    return token;
  }

  isRunning(repoId: string): boolean {
    return this.current(repoId) !== undefined;
  }

  isCurrent(repoId: string, token: string): boolean {
    return this.current(repoId)?.token === token;
  }

  finish(repoId: string, token: string): void {
    if (this.runs.get(repoId)?.token === token) this.runs.delete(repoId);
  }
}
