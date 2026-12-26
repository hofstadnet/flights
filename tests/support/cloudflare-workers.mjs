// Erstatning for «cloudflare:workers» når enhetstestene importerer Workeren i Node. Bare det src/ bruker.
export class WorkerEntrypoint {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; }
}
