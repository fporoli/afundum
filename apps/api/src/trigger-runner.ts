import type { Db } from './db.service';

/**
 * The Auslöser as a module reaches them (PluginCore.triggers, `triggerRunner()` in the plugin contract): whether one is
 * enabled for an event, and running an organization's now. TriggersService registers itself here when Nest makes it;
 * a plain module (no decorators), so plugins and their tests load it without the service's dependencies.
 */
export interface TriggerRunner {
  enabledFor(db: Db, orgId: string, event: string): Promise<boolean>;
  run(db: Db, orgId: string, by?: string | null): Promise<unknown>;
}

let runner: TriggerRunner | null = null;

export function setTriggerRunner(r: TriggerRunner | null): void {
  runner = r;
}

/** The running API's Auslöser, or null (no API process, e.g. a test or a script). */
export function triggerRunner(): TriggerRunner | null {
  return runner;
}
