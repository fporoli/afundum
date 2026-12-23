import { Controller, Delete, Get, Logger, Post, Req, Res } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import type { Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { PRODUCT } from '@apensum/shared/product';
import { DbService, orgScope } from './db.service';
import { can } from './access';
import { Public } from './jwt.guard';
import { AuditService } from './audit.service';
import { organizations } from './db/schema';
import { assistantTools } from './assistant-tools';
import { registerCoreAssistantTools } from './assistant-core-tools';
import { assistantToolContext, offeredTools } from './assistant.service';
import { mcpPrincipal } from './mcp-grants';
import { apiAddress } from './mcp-oauth';
import { McpCallLimiter, mcpInstructions, mcpToolEntry, mcpToolResult, mcpTools } from './mcp-tools';

/**
 * The MCP server for an AI client a person connected (OAuth: mcp-oauth.controller.ts; docs/dev/AI.md "KI-Clients
 * (MCP)"). Stateless Streamable HTTP with JSON answers: every POST carries the access token and is checked anew
 * (mcpPrincipal: the token, the person's password stamp, the grant, the organization's MCP setting), then runs in the
 * organization's scope. The tools are the assistant's (assistant-tools.ts), calling the controllers as the person;
 * those that change data only for a connection that may (mcp-tools.ts). The audit log says which tool was called, never with what.
 */
@Controller('mcp')
export class McpServerController {
  private readonly logger = new Logger('Mcp');
  private readonly limiter = new McpCallLimiter();

  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly moduleRef: ModuleRef,
  ) {
    registerCoreAssistantTools();
  }

  @Public()
  @Post()
  async post(@Req() req: Request, @Res() res: Response): Promise<void> {
    const base = this.db.getDb();
    if (!base) {
      res.status(503).json(rpcError(-32603, 'offline'));
      return;
    }
    const auth = String(req.headers.authorization ?? '');
    const token = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
    const principal = token ? await mcpPrincipal(base, token) : null;
    if (!principal) {
      const { origin } = apiAddress(req.headers);
      res.setHeader('WWW-Authenticate', `Bearer error="invalid_token", resource_metadata="${origin}/.well-known/oauth-protected-resource/api/v1/mcp"`);
      res.status(401).json(rpcError(-32001, 'invalid_token'));
      return;
    }
    const limit = this.limiter.allow(principal.userId, Date.now()); // real time: rate limits
    if (limit !== 'ok') {
      res.setHeader('Retry-After', limit === 'minute' ? '60' : '3600');
      res.status(429).json(rpcError(-32002, limit === 'minute' ? 'Too many calls this minute' : 'Too many calls today'));
      return;
    }

    const { userId, orgId, grantId } = principal;
    // Tools that change data only where the person connected it with changes and the organization allows them (grantState).
    const allowWrite = principal.write;
    await orgScope.run({ orgId }, async () => {
      const db = this.db.getDb()!;
      const { ctx, name } = await assistantToolContext(db, orgId, userId, (type) => this.moduleRef.get(type, { strict: false }));
      const seen = await offeredTools(assistantTools(), (object) => can(db, orgId, userId, object, 'see'));
      const tools = mcpTools(seen, allowWrite);
      const byName = new Map(tools.map((t) => [t.name, t]));
      const [org] = await db.select({ name: organizations.name }).from(organizations).where(eq(organizations.id, orgId));

      const server = new Server(
        { name: PRODUCT.name, version: '1' },
        {
          capabilities: { tools: {} },
          instructions: mcpInstructions({
            name, organization: org?.name ?? '', today: ctx.today, timeZone: ctx.timeZone, tools: tools.map((t) => t.name), write: allowWrite,
          }),
        },
      );
      server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: tools.map(mcpToolEntry) }));
      server.setRequestHandler(CallToolRequestSchema, async (request) => {
        const tool = byName.get(request.params.name);
        if (!tool) return mcpToolResult({ ok: false, error: 'unknown-tool' });
        const args = request.params.arguments && typeof request.params.arguments === 'object' ? request.params.arguments : {};
        this.audit.record(orgId, userId, 'mcp.tool', 'mcp_grant', grantId, { tool: tool.name }).catch(() => {});
        try {
          const { data } = await tool.run(args as Record<string, unknown>, ctx);
          return mcpToolResult(data);
        } catch (e) {
          this.logger.error(`MCP tool ${tool.name} failed: ${(e as Error).message}`);
          return mcpToolResult({ ok: false, error: 'server-error' });
        }
      });

      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on('close', () => {
        void transport.close();
        void server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    });
  }

  /** No sessions and no stream from the server: what the stateless transport answers to GET and DELETE. */
  @Public()
  @Get()
  get(@Res() res: Response): void {
    res.status(405).setHeader('Allow', 'POST').json(rpcError(-32000, 'Method not allowed'));
  }

  @Public()
  @Delete()
  remove(@Res() res: Response): void {
    res.status(405).setHeader('Allow', 'POST').json(rpcError(-32000, 'Method not allowed'));
  }
}

function rpcError(code: number, message: string) {
  return { jsonrpc: '2.0', error: { code, message }, id: null };
}
