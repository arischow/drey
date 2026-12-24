interface Job {
  run: () => Promise<void>;
  timer?: ReturnType<typeof setTimeout>;
  running?: Promise<boolean>;
  dirty: boolean;
}

export type SaveState = 'saved' | 'saving' | 'failing';

/**
 * Debounces saves per key, never runs two saves for the same key at once,
 * and keeps retrying until they succeed. `run` must read the latest state itself.
 */
export class Saver {
  private jobs = new Map<string, Job>();
  private failing = new Set<string>();
  private onState: (state: SaveState) => void;

  constructor(onState: (state: SaveState) => void) {
    this.onState = onState;
  }

  schedule(key: string, run: () => Promise<void>, delay = 400) {
    const job = this.jobs.get(key) ?? { run, dirty: true };
    job.run = run;
    job.dirty = true;
    clearTimeout(job.timer);
    job.timer = setTimeout(() => void this.attempt(key), delay);
    this.jobs.set(key, job);
    this.report();
  }

  isDirty(key: string) {
    return this.jobs.has(key);
  }

  isRunning(key: string) {
    return !!this.jobs.get(key)?.running;
  }

  get busy() {
    return this.jobs.size > 0;
  }

  cancel(key: string) {
    const job = this.jobs.get(key);
    if (!job) return;
    clearTimeout(job.timer);
    job.dirty = false;
    if (!job.running) this.jobs.delete(key);
    this.failing.delete(key);
    this.report();
  }

  /** Saves now everything whose key starts with `prefix`. Resolves to false if something could not be saved. */
  async flush(prefix = ''): Promise<boolean> {
    const keys = [...this.jobs.keys()].filter((k) => k.startsWith(prefix));
    return (await Promise.all(keys.map((k) => this.attempt(k)))).every(Boolean);
  }

  private async attempt(key: string): Promise<boolean> {
    const job = this.jobs.get(key);
    if (!job) return true;
    if (job.running) {
      const ok = await job.running;
      return ok && job.dirty ? this.attempt(key) : ok;
    }
    clearTimeout(job.timer);
    if (!job.dirty) return true;
    job.dirty = false;
    job.running = job.run().then(
      () => {
        this.failing.delete(key);
        return true;
      },
      (error) => {
        console.error('Save failed', key, error);
        this.failing.add(key);
        job.dirty = true;
        clearTimeout(job.timer);
        job.timer = setTimeout(() => void this.attempt(key), 2000);
        return false;
      },
    );
    const ok = await job.running;
    job.running = undefined;
    if (!job.dirty) this.jobs.delete(key);
    this.report();
    return ok;
  }

  private report() {
    this.onState(this.failing.size ? 'failing' : this.jobs.size ? 'saving' : 'saved');
  }
}
