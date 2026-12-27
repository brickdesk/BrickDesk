import { createSyncApp, type AppRuntimeEnv } from './app.js';
import { D1SyncStore, type D1DatabaseLike } from './stores/d1-store.js';

export interface WorkerEnv extends AppRuntimeEnv {
  DB: D1DatabaseLike;
}

interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
}

export default {
  async fetch(
    request: Request,
    env: WorkerEnv,
    ctx: ExecutionContextLike,
  ): Promise<Response> {
    const store = new D1SyncStore(env.DB);
    const app = createSyncApp(store, {
      env,
      waitUntil: (promise) => ctx.waitUntil(promise),
    });
    return app.fetch(request);
  },
};
