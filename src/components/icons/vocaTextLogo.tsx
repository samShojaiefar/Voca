// Voca wordmark. Kept under this file name so existing imports still work.
const HandyTextLogo = ({
  width,
  height,
  className,
}: {
  width?: number;
  height?: number;
  className?: string;
}) => {
  return (
    <svg
      width={width}
      height={height}
      className={className}
      viewBox="0 0 930 328"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Voca"
    >
      <text
        x="465"
        y="250"
        textAnchor="middle"
        fontFamily="Geist, Inter, system-ui, sans-serif"
        fontSize="260"
        fontWeight="700"
        fill="currentColor"
      >
        Voca
      </text>
    </svg>
  );
};

export default HandyTextLogo;
