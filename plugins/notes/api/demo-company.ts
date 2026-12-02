import type { DemoCompanyContext, DemoCompanyPart } from '@worktime3/api/plugin';
import { NotesController } from './notes.controller';

/** Notes in the demo company (ApiPlugin.demoCompany): a few people's own notes in the last weeks. */
export function notesDemoCompany(ctx: DemoCompanyContext): DemoCompanyPart {
  const note = async (key: string, title: string, text: string) => {
    const p = ctx.hired(key);
    if (p) await ctx.call('notes.create', () => ctx.get(NotesController).create(ctx.orgId, { text: `${title}\n\n${text}` }, ctx.as(p.userId)));
  };
  return {
    story(at) {
      at(70, () => note('alice', 'Ziele 2026', 'Umsatz mit den zwei Kunden halten, ein drittes Mandat gewinnen, Onboarding vereinfachen.'));
      at(20, () => note('marta', 'Ideen Kundenanlass', 'Apéro im Frühling mit unseren Kunden; Einladung im Januar verschicken.'));
      at(12, () => note('ulla', 'Feedback Onboarding Ueli', 'Badge kam spät, sonst alles gut. Checkliste anpassen.'));
    },
  };
}
