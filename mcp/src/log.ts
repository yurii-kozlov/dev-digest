/** Logger writing to stderr only: stdout is reserved for JSON-RPC (stdio transport). */
export interface Logger {
  info(msg: string): void;
  warn(msg: string): void;
  error(msg: string): void;
}

export const stderrLogger: Logger = {
  info: (msg) => console.error(`[devdigest-mcp] ${msg}`),
  warn: (msg) => console.warn(`[devdigest-mcp] ${msg}`),
  error: (msg) => console.error(`[devdigest-mcp] ${msg}`),
};

export const silentLogger: Logger = { info: () => {}, warn: () => {}, error: () => {} };
