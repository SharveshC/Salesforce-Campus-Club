/**
 * Talks to the AI. Everything outside this file only knows about
 * `LlmClient` (one method: `verify`) and `AiOutcome` (from decide.ts) —
 * swapping providers later means writing a new function with this same
 * shape, nothing else changes.
 *
 * Provider: OpenAI, using Structured Outputs so the response is always
 * shaped like `AiResponseSchema` below (validated with Zod either way,
 * since a schema-valid response can still be logically wrong — see
 * decide.ts for how an unknown matchedAnswerId is handled).
 */
import OpenAI from 'openai';
import { zodResponseFormat } from 'openai/helpers/zod';
import { z } from 'zod';
import { AiOutcome } from './decide.js';
import { LLM_TIMEOUT_MS, Question } from '@krillion/shared';
import { ApprovedAnswerForPrompt, buildPlayerAnswerMessage, buildSystemPrompt } from './prompt.js';

export const AiResponseSchema = z.object({
  decision: z.enum(['VALID', 'INVALID', 'UNCERTAIN']),
  matchedAnswerId: z.string().nullable(),
  suggestedCanonical: z.string().nullable(),
  confidence: z.number().min(0).max(1),
});
export type AiResponse = z.infer<typeof AiResponseSchema>;

export interface VerifyInput {
  question: Question;
  approvedAnswers: ApprovedAnswerForPrompt[];
  rawAnswer: string; // untrusted, bounded to MAX_ANSWER_LEN inside buildPlayerAnswerMessage
}

export interface LlmClient {
  verify(input: VerifyInput): Promise<AiOutcome>;
}

/** The slice of the OpenAI SDK this client actually calls — lets tests
 * pass a fake instead of a real `OpenAI` client. */
export interface OpenAiChatParser {
  beta: {
    chat: {
      completions: {
        parse(
          body: {
            model: string;
            messages: { role: 'system' | 'user'; content: string }[];
            response_format: ReturnType<typeof zodResponseFormat<typeof AiResponseSchema>>;
          },
          options: { signal: AbortSignal },
        ): Promise<{
          choices: { message: { refusal?: string | null; parsed?: unknown } }[];
        }>;
      };
    };
  };
}

export function createOpenAiLlmClient(opts: {
  apiKey: string;
  model: string;
  timeoutMs?: number;
  client?: OpenAiChatParser;
}): LlmClient {
  const client: OpenAiChatParser = opts.client ?? (new OpenAI({ apiKey: opts.apiKey }) as unknown as OpenAiChatParser);
  const timeoutMs = opts.timeoutMs ?? LLM_TIMEOUT_MS;

  return {
    async verify(input): Promise<AiOutcome> {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const completion = await client.beta.chat.completions.parse(
          {
            model: opts.model,
            messages: [
              { role: 'system', content: buildSystemPrompt(input.question, input.approvedAnswers) },
              { role: 'user', content: buildPlayerAnswerMessage(input.rawAnswer) },
            ],
            response_format: zodResponseFormat(AiResponseSchema, 'verification_decision'),
          },
          { signal: controller.signal },
        );

        const choice = completion.choices[0];
        if (!choice) return { kind: 'malformed' };
        if (choice.message.refusal) return { kind: 'refusal' };

        const parsedResult = AiResponseSchema.safeParse(choice.message.parsed);
        if (!parsedResult.success) return { kind: 'malformed' };

        return { kind: 'response', ...parsedResult.data };
      } catch (err) {
        if (controller.signal.aborted) return { kind: 'timeout' };
        return { kind: 'error' };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
