import type { FastifyInstance } from 'fastify';

/**
 * Capture every pino line of an app (request child loggers included) by wrapping
 * the destination stream they share. Build the app with `logLevel: 'info'`.
 */
export function captureLogs(app: FastifyInstance): { text: () => string } {
  let holder: object | null = app.log;
  let sym: symbol | undefined;
  while (holder && !sym) {
    sym = Object.getOwnPropertySymbols(holder).find((s) => s.description === 'pino.stream');
    holder = Object.getPrototypeOf(holder) as object | null;
  }
  if (!sym) throw new Error('captureLogs: the app has no pino logger (logLevel silent?)');
  const stream = (app.log as unknown as Record<symbol, { write: (chunk: string) => boolean }>)[sym]!;
  const lines: string[] = [];
  stream.write = (chunk: string) => {
    lines.push(chunk);
    return true;
  };
  return { text: () => lines.join('') };
}
