/**
 * Runs async tasks in the order they were added, at most `limit` at a time.
 *
 * Used so that dropping ten files does not fire ten AI requests at once,
 * which would quickly hit the AI provider's per-minute limit.
 */
export class TaskQueue {
  private readonly waiting: Array<() => Promise<void>> = [];
  private running = 0;

  constructor(private readonly limit: number) {}

  /** Tasks report their own errors; a rejected task never blocks the queue. */
  add(task: () => Promise<void>): void {
    this.waiting.push(task);
    this.startNext();
  }

  private startNext(): void {
    while (this.running < this.limit && this.waiting.length > 0) {
      const task = this.waiting.shift()!;
      this.running += 1;
      task()
        .catch(() => {})
        .finally(() => {
          this.running -= 1;
          this.startNext();
        });
    }
  }
}
