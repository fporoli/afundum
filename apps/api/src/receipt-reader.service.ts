import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { AiBudgetService, azureOpenAiAvailable, chatParams, targetChf, targetClient, targetEstimateChf } from './ai-budget.service';
import { chatErrorCode, retryStaleConnection } from './ai-client';
import { extractPdfText, isPdf } from './case-document-text';
import {
  RECEIPT_IMAGE_ESTIMATE_CHARS, RECEIPT_MAX_TOKENS, buildReceiptMessages, isHeic, parseReceiptAnswer, receiptImageMime, type ReceiptSuggestion,
} from './receipt-reader';

/**
 * Receipt reading (receipt-reader.ts) for the modules, whenever the instance has Azure OpenAI (Switzerland, "Standard"
 * deployment). Never another provider: receipts carry names, places and card details. Goes through AiBudgetService
 * (the instance budget and the organization's monthly AI limit; `userId` null for one nobody signed in sent, e.g. a
 * club member through their link: the caller limits those); nothing is stored here. Callers authorize first.
 */
@Injectable()
export class ReceiptReaderService {
  private readonly logger = new Logger('ReceiptReader');

  constructor(private readonly budget: AiBudgetService) {}

  available(): boolean {
    return azureOpenAiAvailable();
  }

  async scan(orgId: string, userId: string | null, file: Buffer, categories: Record<string, string>, today: string): Promise<ReceiptSuggestion> {
    if (!this.available()) throw new ServiceUnavailableException('ai-provider-not-configured');
    let receipt: { imageDataUrl?: string; text?: string };
    const mime = receiptImageMime(file);
    if (mime) receipt = { imageDataUrl: `data:${mime};base64,${file.toString('base64')}` };
    else if (isPdf(file)) {
      // A PDF's text layer is cheaper and more exact than an image; a scan without one can't be read here.
      const text = await extractPdfText(file);
      if (!text) throw new BadRequestException('receipt-pdf-no-text');
      receipt = { text };
    } else if (isHeic(file)) throw new BadRequestException('receipt-heic');
    else throw new BadRequestException('receipt-format');

    // The organization's own Azure resource when it has one, else the instance's standard level.
    const target = await this.budget.chatTarget(orgId, 'standard');
    const messages = buildReceiptMessages(receipt, categories);
    const inputChars = (receipt.text?.length ?? 0) + (receipt.imageDataUrl ? RECEIPT_IMAGE_ESTIMATE_CHARS : 0) + 2_000;
    const orgLimitChf = await this.budget.orgMonthlyLimitChf(orgId);
    const id = await this.budget.reserve({
      orgId, userId, kind: 'receipt', target,
      estimateChf: targetEstimateChf(target, inputChars, RECEIPT_MAX_TOKENS), orgLimitChf,
    });
    this.logger.log(`Receipt scan: org ${orgId}, ${userId ? `user ${userId}` : 'no user'}, ${receipt.imageDataUrl ? mime : 'pdf text'}, ${file.length} bytes`);
    const context = { orgId, orgLimitChf };
    let answer: string;
    try {
      const client = targetClient(target, target.reasoning ? 180_000 : 60_000);
      const completion = await retryStaleConnection(() => client.chat.completions.create({
        ...chatParams(target, RECEIPT_MAX_TOKENS), messages, response_format: { type: 'json_object' },
      }));
      const usage = completion.usage;
      await this.budget.finish(id, {
        ok: true, inputTokens: usage?.prompt_tokens, outputTokens: usage?.completion_tokens,
        actualChf: usage ? targetChf(target, usage.prompt_tokens, usage.completion_tokens) : null,
      }, context);
      answer = completion.choices[0]?.message?.content ?? '';
    } catch (error) {
      const status = (error as { status?: number }).status;
      const code = chatErrorCode(status, 'receipt-unreadable');
      this.logger.warn(`Receipt scan failed for org ${orgId}: ${error instanceof Error ? error.message : error}`);
      await this.budget.finish(id, { ok: false, error: code, actualChf: status === undefined ? null : 0 }, context);
      throw new ServiceUnavailableException(code);
    }
    try {
      return parseReceiptAnswer(answer, Object.keys(categories), today);
    } catch {
      throw new BadRequestException('receipt-unreadable');
    }
  }
}
