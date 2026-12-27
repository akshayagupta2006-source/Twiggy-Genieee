import { GoogleGenAI, type Content, type FunctionCall, type Tool } from '@google/genai';

export interface GenieModelGenerateParams {
  systemInstruction: string;
  contents: Content[];
  tools: Tool[];
  abortSignal?: AbortSignal;
}

export interface GenieModelChunk {
  textDelta?: string;
  functionCalls?: FunctionCall[];
  modelContent?: Content;
}

export interface GenieModelClient {
  streamTurn(params: GenieModelGenerateParams): AsyncIterable<GenieModelChunk>;
}

export function createGoogleGenAiClient(options: {
  apiKey: string;
  model: string;
}): GenieModelClient {
  if (!options.apiKey) {
    throw new Error('GEMINI_API_KEY is not configured');
  }

  const ai = new GoogleGenAI({ apiKey: options.apiKey });

  return {
    async *streamTurn(params: GenieModelGenerateParams): AsyncIterable<GenieModelChunk> {
      const responseStream = await ai.models.generateContentStream({
        model: options.model,
        contents: params.contents,
        config: {
          systemInstruction: params.systemInstruction,
          tools: params.tools,
          temperature: 0.2,
          automaticFunctionCalling: { disable: true },
          ...(params.abortSignal ? { abortSignal: params.abortSignal } : {}),
        },
      });

      for await (const chunk of responseStream) {
        const candidate = chunk.candidates?.[0];
        const parts = candidate?.content?.parts ?? [];
        const textParts: string[] = [];
        const functionCalls: FunctionCall[] = [];

        for (const part of parts) {
          if (typeof part.text === 'string' && !part.thought && part.text.length > 0) {
            textParts.push(part.text);
          }
          if (part.functionCall) {
            functionCalls.push(part.functionCall);
          }
        }

        yield {
          ...(textParts.length > 0 ? { textDelta: textParts.join('') } : {}),
          ...(functionCalls.length > 0 ? { functionCalls } : {}),
          ...(candidate?.content ? { modelContent: candidate.content } : {}),
        };
      }
    },
  };
}
