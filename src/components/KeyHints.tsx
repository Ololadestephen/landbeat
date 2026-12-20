type CoarseMode = 'setup' | 'rehearsal' | 'run' | 'finished';

function Hint({
  keys,
  label,
}: {
  keys: string[];
  label: string;
}) {
  return (
    <span className="key-hint">
      {keys.map((key) => (
        <kbd key={key}>{key}</kbd>
      ))}
      <span>{label}</span>
    </span>
  );
}

export function KeyHints({ mode }: { mode: CoarseMode }) {
  return (
    <footer className="key-hints" aria-label="Keyboard shortcuts">
      <span className="key-hints-label">Keyboard</span>
      {mode === 'setup' ? (
        <>
          <Hint keys={['M']} label="Toggle mode" />
          <Hint keys={['R']} label="Start run" />
          <Hint keys={['⌘/Ctrl', 'Enter']} label="Break cues" />
          <Hint keys={['Tab']} label="Move focus" />
        </>
      ) : null}
      {mode === 'rehearsal' ? (
        <>
          <Hint keys={['Space', '→']} label="Next cue" />
          <Hint keys={['Esc']} label="Finish rehearsal" />
        </>
      ) : null}
      {mode === 'run' ? (
        <>
          <Hint keys={['Space', '→']} label="Next / finish active cue" />
          <Hint keys={['C']} label="Start 20s cut" />
          <Hint keys={['Esc']} label="Back to setup" />
        </>
      ) : null}
      {mode === 'finished' ? (
        <>
          <Hint keys={['Esc']} label="Back to setup" />
          <span className="key-hint muted">Use the buttons to run the other mode.</span>
        </>
      ) : null}
    </footer>
  );
}
