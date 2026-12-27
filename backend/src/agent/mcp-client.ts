import { mcpToTool, type Tool } from '@google/genai';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

export interface McpToolBridge {
  getGeminiTools(): Promise<Tool[]>;
  callTool(name: string, args: Record<string, unknown>): Promise<CallToolResult>;
  getSessionId(): string | undefined;
  close(): Promise<void>;
}

export async function connectMcpHttpBridge(params: {
  mcpServerUrl: string;
  userToken: string;
}): Promise<McpToolBridge> {
  const endpoint = `${params.mcpServerUrl.replace(/\/+$/, '')}/mcp`;
  const transport = new StreamableHTTPClientTransport(new URL(endpoint), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${params.userToken}`,
      },
    },
  });

  const client = new Client({
    name: 'twiggy-genie-agent-client',
    version: '0.1.0',
  });

  await client.connect(transport);

  return {
    async getGeminiTools(): Promise<Tool[]> {
      const callable = mcpToTool(client);
      const toolDef = await callable.tool();
      return [toolDef];
    },

    async callTool(name: string, args: Record<string, unknown>): Promise<CallToolResult> {
      const result = await client.callTool({
        name,
        arguments: args,
      });
      return result as CallToolResult;
    },

    getSessionId(): string | undefined {
      return transport.sessionId;
    },

    async close(): Promise<void> {
      await client.close().catch(() => undefined);
    },
  };
}
