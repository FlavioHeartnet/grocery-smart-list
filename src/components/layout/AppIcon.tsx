interface AppIconProps {
  size: number;
  className?: string;
}

export function AppIcon({ size, className }: AppIconProps) {
  return (
    <img
      src="/icons/icon.svg"
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      className={className}
    />
  );
}
