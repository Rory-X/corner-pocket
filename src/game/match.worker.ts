import { planShot } from './npc.ts';
import init from '../../vendor/openbilliards/pool_wasm.js';
import { createEngine } from './physicsClient.ts';
import type { Request, Reply } from './types.ts';

const loaded = init().then(createEngine);
const channel = self as unknown as { postMessage(data: Reply, transfers: ArrayBuffer[]): void };
self.onmessage = async ({ data: { id, task, data } }: MessageEvent<Request>) => {
  try {
    const engine = await loaded;
    const result =
      task === 'setup'
        ? engine.setup()
        : task === 'npc'
          ? planShot(data, engine)
          : task === 'lag'
            ? engine.lag(data.shot, data.mark)
            : engine[task](data.balls, data.shot);
    channel.postMessage({ id, result }, 'frames' in result ? [result.frames.buffer as ArrayBuffer] : []);
  } catch (error) {
    channel.postMessage({ id, error: String(error instanceof Error ? error.message : error) }, []);
  }
};
