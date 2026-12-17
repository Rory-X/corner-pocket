import SimulationWorker from './match.worker.ts?worker';
import type { Commands, Reply } from './types.ts';

export class MatchClient {
  private worker = new SimulationWorker();
  private id = 0;
  private pending = new Map<
    number,
    { accept: (value: unknown) => void; reject: (e: Error) => void; timer: number }
  >();
  constructor() {
    this.worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      const job = this.pending.get(data.id);
      if (!job) return;
      clearTimeout(job.timer);
      this.pending.delete(data.id);
      if ('error' in data) job.reject(new Error(data.error));
      else job.accept(data.result);
    };
    this.worker.onerror = (error) => {
      console.error(error.message, error.lineno, error.colno);
      for (const job of this.pending.values()) {
        clearTimeout(job.timer);
        job.reject(new Error('物理线程异常，请刷新重试'));
      }
      this.pending.clear();
    };
  }
  request<K extends keyof Commands>(
    task: K,
    data: Commands[K]['input'],
  ): Promise<Commands[K]['output']> {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('物理响应超时，请刷新重试'));
      }, 15000);
      this.pending.set(id, {
        timer,
        accept: (value) => resolve(value as Commands[K]['output']),
        reject,
      });
      this.worker.postMessage({ id, task, data });
    });
  }
}
