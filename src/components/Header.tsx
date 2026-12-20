import type { ProviderStatus } from '../core/types';

export function Header({ status }: { status: ProviderStatus }) {
  return (
    <header className="topbar">
      <div className="brand-block">
        <span className="brand-mark" aria-hidden="true" />
        <div>
          <div className="brand-name">LANDBEAT</div>
          <div className="brand-tagline">
            Keep your place when the clock moves.
          </div>
        </div>
      </div>
      <div className="topbar-badges">
        <span className="build-badge">Indie · Open weights only</span>
        <span
          className={`provider-badge ${status.network ? 'is-live' : 'is-test'}`}
          data-testid="provider-badge"
        >
          {status.providerLabel} · {status.network ? 'LIVE NETWORK' : 'NO NETWORK'}
        </span>
      </div>
    </header>
  );
}
