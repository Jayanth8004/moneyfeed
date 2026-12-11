export function BrandLogo() {
  return (
    <>
      <div className="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 32 32" width="22" height="22" fill="none">
          {/* Stock candlestick & rising bull trendline */}
          <line x1="8.5" y1="13" x2="8.5" y2="25" stroke="rgba(255,255,255,0.6)" strokeWidth="1.6" strokeLinecap="round" />
          <rect x="6.5" y="16" width="4" height="6.5" rx="1" fill="rgba(255,255,255,0.85)" />
          <line x1="15.5" y1="10" x2="15.5" y2="24" stroke="rgba(255,255,255,0.65)" strokeWidth="1.6" strokeLinecap="round" />
          <rect x="13.5" y="13" width="4" height="8.5" rx="1" fill="#ffffff" />
          <path
            d="M5.5 22.5 L12.5 16.5 L17.5 19 L25.5 8.5"
            stroke="#b7f7dc"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M21.5 8.2 H25.8 V12.5"
            stroke="#b7f7dc"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      <div className="brand-name">
        Money<span>Feed</span>
      </div>
    </>
  );
}
