interface AppIconProps {
  size: number;
  className?: string;
}

/** The cart from public/icons/icon.svg, without its background. */
export function AppIcon({ size, className }: AppIconProps) {
  return (
    <svg
      viewBox="10 12 44 44"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M14 18h5l5 24h22M21 24h29l-4 12H23"
        stroke="currentColor"
        strokeWidth="4.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="27" cy="49" r="3.5" fill="currentColor" />
      <circle cx="44" cy="49" r="3.5" fill="currentColor" />
    </svg>
  );
}
