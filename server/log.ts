export type LogFields = Record<string, unknown>;

export function logEvent(event: string, fields: LogFields = {}): void {
  const line = {
    timestamp: new Date().toISOString(),
    event,
    ...fields,
  };
  process.stdout.write(`${JSON.stringify(line)}\n`);
}
