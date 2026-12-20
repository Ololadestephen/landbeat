const WORD_PATTERN = /[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu;

export function tokenizeWords(text: string): string[] {
  return text.match(WORD_PATTERN) ?? [];
}

export function countWords(text: string): number {
  return tokenizeWords(text).length;
}

export function normalizeWord(word: string): string {
  return word.toLowerCase().replaceAll('’', "'").replace(/'s$/u, '');
}
