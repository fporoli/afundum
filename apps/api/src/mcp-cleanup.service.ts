import { Injectable, OnModuleInit, Optional } from '@nestjs/common';
import { DbService } from './db.service';
import { JobsService } from './jobs.service';
import { cleanupMcp } from './mcp-grants';

/** KI-Clients (MCP): hourly, what has expired goes (requests, codes, tokens, registrations nobody connected). */
@Injectable()
export class McpCleanupService implements OnModuleInit {
  constructor(private readonly db: DbService, @Optional() private readonly jobs?: JobsService) {}

  onModuleInit(): void {
    this.jobs?.register({ name: 'core.mcpCleanup', everyMs: 60 * 60_000, firstAfterMs: 10 * 60_000, run: () => this.run() });
  }

  async run(): Promise<number> {
    const db = this.db.getDb();
    return db ? cleanupMcp(db) : 0;
  }
}
