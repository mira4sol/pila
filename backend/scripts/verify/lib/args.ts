const readArgs = (): Map<string, string> => {
  const args = new Map<string, string>();
  for (const arg of process.argv.slice(2)) {
    const match = /^--([^=]+)(?:=(.*))?$/.exec(arg);
    if (match?.[1]) args.set(match[1], match[2] ?? 'true');
  }
  return args;
};

const ARGS = readArgs();

export const argValue = (name: string): string | undefined => ARGS.get(name);

export const hasFlag = (name: string): boolean => ARGS.has(name);

export const argList = (name: string): string[] =>
  (ARGS.get(name) ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
