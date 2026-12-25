import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import type { Program } from '../shared/types.ts';

/** Uses drey the way the app of an AI assistant does. */
export async function startAssistant(program: Program) {
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StdioClientTransport({ ...program, stderr: 'inherit' }));
  return {
    /** Returns what the assistant gets to read, or fails with it if it's about something that went wrong. */
    async use(tool: string, input: Record<string, unknown> = {}): Promise<string> {
      const { content, isError } = await client.callTool({ name: tool, arguments: input });
      const said = content.map((part) => (part.type === 'text' ? part.text : '')).join('\n');
      if (isError) throw new Error(said);
      return said;
    },
    close: () => client.close(),
  };
}
/** The ID in what a tool answers after it made a card or a board. */
export const madeId = (said: string) => said.match(/(?:card:|board ID )([\w-]+)/)![1];
