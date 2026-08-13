import { Injectable, Logger } from '@nestjs/common';
import { GoogleGenAI } from '@google/genai';

// Milestone 5: the one place "always Flash, never Pro" is enforced - every
// caller in this module goes through this service, never touches
// GoogleGenAI directly, so there's a single point of control over which
// model/cost tier is actually used.
const MODEL = 'gemini-2.5-flash';

@Injectable()
export class GeminiClientService {
  private readonly logger = new Logger(GeminiClientService.name);
  private readonly client: GoogleGenAI;

  constructor() {
    this.client = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  }

  /**
   * Classification/extraction step - asks the model to return one JSON
   * object matching the shape described in the prompt, nothing else.
   * Deliberately no responseSchema enforcement (which needs a Type-based
   * schema built up field by field) - the prompt itself specifies the exact
   * shape, and the caller must independently validate the parsed result
   * against the known category enum before trusting it. That validation is
   * the real safety net, not schema enforcement on the model's output.
   *
   * thinkingConfig.thinkingBudget: 0 disables extended reasoning - live-
   * verified (2026-08-13) that gemini-2.5-flash spends "thinking" tokens by
   * default even on trivial prompts (22 tokens for a 1-word reply), billed
   * at the output rate. Classification and one-sentence phrasing don't
   * benefit from reasoning, so this is a pure cost/latency win with no
   * quality tradeoff for this use case.
   */
  async generateJson(systemPrompt: string, userInput: string): Promise<string | undefined> {
    const response = await this.client.models.generateContent({
      model: MODEL,
      contents: userInput,
      config: {
        systemInstruction: systemPrompt,
        responseMimeType: 'application/json',
        thinkingConfig: { thinkingBudget: 0 },
      },
    });
    return response.text;
  }

  /** Phrasing step - a short plain-text sentence, not JSON. */
  async generateText(systemPrompt: string, userInput: string): Promise<string> {
    const response = await this.client.models.generateContent({
      model: MODEL,
      contents: userInput,
      config: {
        systemInstruction: systemPrompt,
        thinkingConfig: { thinkingBudget: 0 },
      },
    });
    return response.text?.trim() ?? '';
  }

  /** Non-fatal: callers decide the fallback (e.g. "not supported yet"), never crash the request. */
  logError(context: string, error: unknown) {
    this.logger.error(`Gemini call failed (${context})`, error instanceof Error ? error.stack : error);
  }
}
