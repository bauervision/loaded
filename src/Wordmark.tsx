/** Static brand mark: independent of loading state and motion preferences. */
export default function Wordmark() {
  return (
    <svg
      className="brand"
      viewBox="0 0 190 22"
      role="img"
      aria-label="LOADED"
      focusable="false"
    >
      <g aria-hidden="true">
        <g fill="#89988d">
          <path d="M0 10h39v2H0zM151 10h39v2h-39z" />
        </g>
        <g fill="#c7f86c">
          <path d="M7 7h3v8H7zM14 4h4v14h-4zM22 1h5v20h-5z" />
          <g transform="translate(190 0) scale(-1 1)">
            <path d="M7 7h3v8H7zM14 4h4v14h-4zM22 1h5v20h-5z" />
          </g>
        </g>
        <text
          x="42"
          y="17"
          fill="#f2f5f1"
          fontSize="18"
          fontWeight="850"
          letterSpacing="2"
          textLength="106"
          lengthAdjust="spacingAndGlyphs"
        >
          LOADED
        </text>
      </g>
    </svg>
  );
}
