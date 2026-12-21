const formatPattern = /^(?:[^{}]|\{year\})*\{sequence(?::6)?\}(?:[^{}]|\{year\})*$/;

export function isJournalNumberFormat(format: string): boolean {
  return formatPattern.test(format);
}

export function formatJournalNumber(format: string, year: string, sequence: bigint): string {
  const digits = sequence.toString();
  return format.replace(/\{year\}/g, year).replace('{sequence:6}', digits.padStart(6, '0')).replace('{sequence}', digits);
}
