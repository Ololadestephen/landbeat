import type { Cue } from './types';

const ABBREVIATIONS = new Set([
  'mr',
  'mrs',
  'ms',
  'dr',
  'prof',
  'sr',
  'jr',
  'vs',
  'etc',
  'e.g',
  'i.e',
  'u.s',
  'a.m',
  'p.m',
  'ph.d',
  'fig',
  'no',
  'st',
  'mt',
]);

const CLOSERS = new Set(['"', "'", '”', '’', ')', ']', '}']);
const NEXT_SENTENCE_START = /[\p{Lu}\p{N}"'“‘(\[]/u;
const MAX_CUE_CHARS = 560;

function isAbbreviationBeforePeriod(text: string, periodIndex: number): boolean {
  let cursor = periodIndex - 1;
  while (cursor >= 0 && /[A-Za-z.]/.test(text[cursor] ?? '')) {
    cursor -= 1;
  }
  const word = text.slice(cursor + 1, periodIndex).toLowerCase();
  return ABBREVIATIONS.has(word) || /^[a-z]$/u.test(word);
}

function isSentenceBoundary(text: string, index: number): boolean {
  const character = text[index];
  if (!character || !'.!?…'.includes(character)) {
    return false;
  }

  if (
    character === '.' &&
    /\d/u.test(text[index - 1] ?? '') &&
    /\d/u.test(text[index + 1] ?? '')
  ) {
    return false;
  }

  if (character === '.' && isAbbreviationBeforePeriod(text, index)) {
    return false;
  }

  let cursor = index + 1;
  while (cursor < text.length && CLOSERS.has(text[cursor] ?? '')) {
    cursor += 1;
  }

  if (cursor >= text.length) {
    return true;
  }
  if (!/\s/u.test(text[cursor] ?? '')) {
    return false;
  }
  while (cursor < text.length && /\s/u.test(text[cursor] ?? '')) {
    cursor += 1;
  }
  if (cursor >= text.length) {
    return true;
  }
  return NEXT_SENTENCE_START.test(text[cursor] ?? '');
}

function splitLongChunk(text: string, maxChars: number): string[] {
  if (text.length <= maxChars) {
    return [text];
  }
  const chunks: string[] = [];
  let current = '';
  for (const word of text.split(/\s+/u).filter(Boolean)) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      chunks.push(current);
      current = word;
    }
  }
  if (current) {
    chunks.push(current);
  }
  return chunks;
}

function splitBlockIntoSentences(block: string): string[] {
  const sentences: string[] = [];
  let start = 0;

  for (let index = 0; index < block.length; index += 1) {
    if (!isSentenceBoundary(block, index)) {
      continue;
    }
    let end = index + 1;
    while (end < block.length && CLOSERS.has(block[end] ?? '')) {
      end += 1;
    }
    const sentence = block.slice(start, end).trim();
    if (sentence) {
      sentences.push(...splitLongChunk(sentence, MAX_CUE_CHARS));
    }
    start = end;
  }

  const remainder = block.slice(start).trim();
  if (remainder) {
    sentences.push(...splitLongChunk(remainder, MAX_CUE_CHARS));
  }
  return sentences;
}

export function breakScriptIntoCues(script: string): Cue[] {
  const normalized = script.replace(/\r\n?/gu, '\n').trim();
  if (!normalized) {
    return [];
  }

  const blocks = normalized
    .split(/\n+/u)
    .map((block) => block.trim().replace(/^[-*•]\s+/u, ''))
    .filter(Boolean);

  const sentences = blocks.flatMap(splitBlockIntoSentences);
  return sentences.map((text, index) => ({
    id: `cue-${index + 1}`,
    text,
  }));
}
