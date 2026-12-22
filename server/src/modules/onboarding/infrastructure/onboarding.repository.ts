import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { OnboardingState, OnboardingTour } from '@devdigest/shared';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import { isReadableDir } from '../../../platform/contained-read.js';
import type { RepoRepository } from '../../repos/index.js';
import type {
  OnboardingRepoRef,
  OnboardingStore,
  StoredOnboarding,
} from '../application/ports.js';

const STORED_VERSION = 1;

/** The shape of `onboarding.json`. Parsed on read: an unknown shape counts as no tour. */
const StoredJson = z.object({
  version: z.literal(STORED_VERSION),
  tour: OnboardingTour,
  last_failure: OnboardingState.shape.last_failure,
});

export class OnboardingRepository implements OnboardingStore {
  constructor(
    private db: Db,
    private repos: Pick<RepoRepository, 'getById'>,
  ) {}

  async findRepo(workspaceId: string, repoId: string): Promise<OnboardingRepoRef | undefined> {
    const repo = await this.repos.getById(workspaceId, repoId);
    if (!repo) return undefined;
    // A folder that is gone or unreadable is no working copy (SPEC-06 AC-13).
    const present = repo.clonePath !== null && (await isReadableDir(repo.clonePath));
    return { id: repo.id, clonePath: present ? repo.clonePath : null };
  }

  /** Callers check the repo's workspace with `findRepo` first. */
  async load(repoId: string): Promise<StoredOnboarding | null> {
    const [row] = await this.db
      .select({ json: t.onboarding.json })
      .from(t.onboarding)
      .where(eq(t.onboarding.repoId, repoId));
    const parsed = StoredJson.safeParse(row?.json);
    if (!parsed.success) return null;
    return { tour: parsed.data.tour, lastFailure: parsed.data.last_failure };
  }

  async save(repoId: string, stored: StoredOnboarding): Promise<void> {
    const json = {
      version: STORED_VERSION,
      tour: stored.tour,
      last_failure: stored.lastFailure,
    };
    const generatedAt = new Date(stored.tour.generated_at);
    await this.db
      .insert(t.onboarding)
      .values({ repoId, json, generatedAt })
      .onConflictDoUpdate({ target: t.onboarding.repoId, set: { json, generatedAt } });
  }
}
