import type { Commands, Reply, Request } from './types.ts';

/** A transport failure is not the same thing as a rejected pose or an invalid shot. */
export class WorkerFault extends Error {}

type Job = {
  request: Request;
  retried: boolean;
  accept: (value: unknown) => void;
  reject: (e: Error) => void;
  timer?: ReturnType<typeof setTimeout>;
};

// The worker has no authoritative match state. Only unfinished, read-only
// computations can be replayed. Never reconstruct the controller or re-plan a shot.
export class MatchClient {
  private make: () => Worker;
  private worker?: Worker;
  private id = 0;
  private pending = new Map<number, Job>();
  constructor(factory: () => Worker) {
    this.make = factory;
  }
  private connect() {
    const worker = this.make();
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      if (worker !== this.worker) return;
      const job = this.pending.get(data.id);
      if (!job) return;
      if ('fault' in data) return this.interrupt(worker, data.fault);
      clearTimeout(job.timer);
      this.pending.delete(data.id);
      if ('error' in data) job.reject(new Error(data.error));
      else job.accept(data.result);
    };
    worker.onerror = (event) => {
      event.preventDefault();
      this.interrupt(worker, '物理线程中断');
    };
    worker.onmessageerror = () => this.interrupt(worker, '无法读取物理结果');
    return worker;
  }
  private interrupt(worker: Worker, reason: string) {
    if (this.worker !== worker) return;
    this.worker = undefined;
    worker.terminate();
    for (const [id, job] of this.pending) {
      clearTimeout(job.timer);
      if (job.retried) {
        this.pending.delete(id);
        job.reject(new WorkerFault(`${reason}，请重试`));
      } else {
        job.retried = true;
        this.send(job);
      }
    }
  }
  private send(job: Job) {
    try {
      const worker = (this.worker ??= this.connect());
      job.timer = setTimeout(() => this.interrupt(worker, '物理响应超时'), 15000);
      worker.postMessage(job.request);
    } catch {
      clearTimeout(job.timer);
      this.pending.delete(job.request.id);
      job.reject(new WorkerFault('无法启动物理计算，请重试'));
    }
  }
  request<K extends keyof Commands>(
    task: K,
    data: Commands[K]['input'],
  ): Promise<Commands[K]['output']> {
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      const job: Job = {
        request: { id, task, data: structuredClone(data) } as Request,
        retried: false,
        accept: (value) => resolve(value as Commands[K]['output']),
        reject,
      };
      this.pending.set(id, job);
      this.send(job);
    });
  }
}
