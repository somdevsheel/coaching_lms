import Anthropic from '@anthropic-ai/sdk';
import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { AppConfig } from '../config/app-config.service';
import type { TokenUsage } from './text';

export interface LlmTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface LlmRequest {
  system: string;
  messages: LlmTurn[];
  effort?: 'low' | 'medium' | 'high';
}

export interface LlmResult {
  text: string;
  /** Model that produced the answer (may be a fallback model). */
  model: string;
  stopReason: string | null;
  refused: boolean;
  usage: TokenUsage;
}

/**
 * Provider seam for the assistant. Only text in, text out: the model gets no tools, so it cannot
 * read or change marks, fees, records or permissions however it is prompted.
 */
export abstract class LlmProvider {
  abstract get enabled(): boolean;
  abstract complete(req: LlmRequest): Promise<LlmResult>;
}

@Injectable()
export class AnthropicProvider extends LlmProvider {
  private readonly logger = new Logger('AI');
  private readonly client: Anthropic | null;
  private readonly model: string;
  private readonly maxTokens: number;

  constructor(config: AppConfig) {
    super();
    const apiKey = config.get('ANTHROPIC_API_KEY');
    this.model = config.get('AI_MODEL');
    this.maxTokens = config.get('AI_MAX_OUTPUT_TOKENS');
    this.client = apiKey
      ? new Anthropic({
          apiKey,
          baseURL: config.get('ANTHROPIC_BASE_URL') ?? undefined,
          timeout: 120_000,
          maxRetries: 2,
        })
      : null;
  }

  get enabled(): boolean {
    return this.client !== null;
  }

  async complete(req: LlmRequest): Promise<LlmResult> {
    if (!this.client) throw new ServiceUnavailableException('The AI assistant is not configured');
    let res: Anthropic.Beta.BetaMessage;
    try {
      res = await this.client.beta.messages.create({
        model: this.model,
        max_tokens: this.maxTokens,
        system: req.system,
        messages: req.messages,
        output_config: { effort: req.effort ?? 'medium' },
        // A safety-classifier decline is retried on a suitable model inside the same call.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      });
    } catch (err) {
      if (err instanceof Anthropic.RateLimitError) {
        throw new ServiceUnavailableException('The AI assistant is busy; try again in a minute');
      }
      if (
        err instanceof Anthropic.AuthenticationError ||
        err instanceof Anthropic.PermissionDeniedError
      ) {
        this.logger.error({ status: err.status }, 'Anthropic credentials rejected');
        throw new ServiceUnavailableException('The AI assistant is not available right now');
      }
      if (err instanceof Anthropic.APIError) {
        this.logger.error({ status: err.status, message: err.message }, 'Anthropic API error');
        throw new ServiceUnavailableException('The AI assistant is not available right now');
      }
      throw err;
    }
    const text = res.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('')
      .trim();
    const refused = res.stop_reason === 'refusal';
    return {
      text: refused || !text ? "Sorry, I can't help with that request." : text,
      model: res.model,
      stopReason: res.stop_reason,
      refused,
      usage: {
        inputTokens: res.usage.input_tokens,
        outputTokens: res.usage.output_tokens,
        cacheReadTokens: res.usage.cache_read_input_tokens ?? 0,
        cacheWriteTokens: res.usage.cache_creation_input_tokens ?? 0,
      },
    };
  }
}
