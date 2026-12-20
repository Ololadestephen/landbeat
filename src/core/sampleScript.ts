export const SAMPLE_SCRIPT = [
  'This rehearsal script introduces Meter without inventing metrics or customer results.',
  'It names only three anchors from the brief, starting with the product model.',
  'The product model is the first anchor, and this sample makes no further product claim.',
  'The second anchor is streaming, which the script mentions without a speed or quality promise.',
  'Streaming is a topic label here, not a measured feature or a performance result.',
  'The third anchor is the testnet, kept separate from any claim about live use.',
  'The testnet appears only as a named topic, with no usage or reliability figure attached.',
  'Those three anchors are the whole sample, so every sentence can be checked against the brief.',
  'Meter stays honest: no invented metrics, just the three anchors we were given.',
].join('\n');

export const SAMPLE_INTERRUPTION_POINTS = [
  { id: 'before-product-model', afterCueNumber: 2, label: 'Before product model' },
  { id: 'after-streaming', afterCueNumber: 5, label: 'After describing streaming' },
  { id: 'after-testnet', afterCueNumber: 7, label: 'After discussing testnet' },
] as const;
