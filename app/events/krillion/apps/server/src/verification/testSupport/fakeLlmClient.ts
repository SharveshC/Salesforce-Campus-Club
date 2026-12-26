/**
 * A fake LlmClient for tests — no API key or network call needed, per the
 * setup instructions.
 */
import { AiOutcome } from '../decide.js';
import { LlmClient, VerifyInput } from '../llmClient.js';

export function createFakeLlmClient(
  respond: AiOutcome | ((input: VerifyInput) => AiOutcome | Promise<AiOutcome>),
): LlmClient {
  return {
    async verify(input) {
      return typeof respond === 'function' ? respond(input) : respond;
    },
  };
}
