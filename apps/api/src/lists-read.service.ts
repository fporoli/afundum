import { Injectable } from '@nestjs/common';
import type { Db } from './db.service';
import { inventoryLang } from './list-inventory-pdf';
import { listInventoryPdf, listSeenBy } from './lists.controller';

/**
 * Lists for modules (docs/PLUGINS.md "Lists"): what a member may see of the core's lists, checked as the Lists page
 * checks it, e.g. a club attaching its inventory to the general assembly's invitation.
 */
@Injectable()
export class ListsReadService {
  /**
   * A list's inventory as PDF (totals by category, every entry; never who keeps a thing) in `locale`'s language, when
   * `callerId` sees the list and it has stock; else null.
   */
  async inventoryPdf(db: Db, orgId: string, callerId: string, listId: string, locale: string): Promise<{ buffer: Buffer; fileName: string } | null> {
    const s = await listSeenBy(db, orgId, callerId, listId);
    return s ? listInventoryPdf(db, orgId, s, inventoryLang(locale)) : null;
  }
}
