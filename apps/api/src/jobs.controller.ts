import { Controller, Get, Logger, Param, Post, Req } from '@nestjs/common';
import { callerUserId, isOperator } from './access';
import { DbService } from './db.service';
import { JobsService } from './jobs.service';
import type { AuthenticatedRequest } from './jwt.guard';

/** The background jobs of this instance for operators (Super Admin -> Instance): their last runs, and a start now. */
@Controller('operator/jobs')
export class JobsController {
  private readonly log = new Logger('Jobs');

  constructor(private readonly dbService: DbService, private readonly jobs: JobsService) {}

  private async operator(req: AuthenticatedRequest): Promise<string | null> {
    const db = this.dbService.getDb();
    if (!db) return null;
    const id = req.user ? await callerUserId(db, req.user) : null;
    return id && (await isOperator(db, id)) ? id : null;
  }

  @Get()
  async list(@Req() req: AuthenticatedRequest) {
    if (!(await this.operator(req))) return { ok: false, error: 'forbidden' };
    return { ok: true, jobs: this.jobs.list() };
  }

  /** Runs a job now (on one instance at a time, as on its own); `busy` while it runs here or elsewhere. */
  @Post(':name/run')
  async run(@Param('name') name: string, @Req() req: AuthenticatedRequest) {
    const operatorId = await this.operator(req);
    if (!operatorId) return { ok: false, error: 'forbidden' };
    if (!this.jobs.has(name)) return { ok: false, error: 'not-found' };
    this.log.log(`${name} started by an operator`);
    const outcome = await this.jobs.runNow(name);
    if (outcome === 'busy') return { ok: false, error: 'job-busy' };
    return { ok: true, outcome, job: this.jobs.list().find((j) => j.name === name) };
  }
}
