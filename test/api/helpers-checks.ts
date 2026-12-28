import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const files = [['apps/web/src/dictionaries.ts', 'workTime.act.'], ['packages/shared/src/reportTexts.ts', 'reports.check.']] as const;

/** Where a working-time check has no text in all four languages. */
export function LABELS_OF_CHECKS(check: string): string[] {
  return files.filter(([file, prefix]) => readFileSync(join(__dirname, '../..', file), 'utf8').split(`'${prefix}${check}':`).length !== 5).map(([file]) => file);
}
