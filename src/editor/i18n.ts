export function t(text: string, ...args: unknown[]) {
  return text.replace(/\{(\d+)\}/g, (_, key) => String(args[+key]))
}
