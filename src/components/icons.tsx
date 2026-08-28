import type { ReactNode } from "react";

function make(node: ReactNode) {
  return function Icon({ size = 14, className }: { size?: number; className?: string }) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={className}
      >
        {node}
      </svg>
    );
  };
}

export const SearchIcon = make(
  <>
    <circle cx="7" cy="7" r="4.4" />
    <path d="M10.4 10.4 13.6 13.6" />
  </>
);

export const XIcon = make(<path d="M4 4l8 8M12 4l-8 8" />);

export const CheckIcon = make(<path d="M3 8.5 6.5 12 13 4.5" />);

export const ChevronDownIcon = make(<path d="M4 6.5 8 10.5l4-4" />);

export const ZoomInIcon = make(
  <>
    <circle cx="7" cy="7" r="4.4" />
    <path d="M10.4 10.4 13.6 13.6M7 5.2v3.6M5.2 7h3.6" />
  </>
);

export const ZoomOutIcon = make(
  <>
    <circle cx="7" cy="7" r="4.4" />
    <path d="M10.4 10.4 13.6 13.6M5.2 7h3.6" />
  </>
);

export const CrosshairIcon = make(
  <>
    <circle cx="8" cy="8" r="4.4" />
    <path d="M8 1.6v2.6M8 11.8v2.6M1.6 8h2.6M11.8 8h2.6" />
  </>
);

export const LayersIcon = make(
  <>
    <path d="M8 2.5 14 6 8 9.5 2 6Z" />
    <path d="m2 9.5 6 3.5 6-3.5" />
  </>
);

export const PlusIcon = make(<path d="M8 3.5v9M3.5 8h9" />);

export const InfoIcon = make(
  <>
    <circle cx="8" cy="8" r="5.6" />
    <path d="M8 7.4v3.4M8 5.2h.01" />
  </>
);

export const AlertIcon = make(
  <>
    <path d="M8 2.4 14.6 13.6H1.4Z" />
    <path d="M8 6.6v3M8 11.7h.01" />
  </>
);

export const ExternalIcon = make(
  <>
    <path d="M13.2 6.6v4.9a1.7 1.7 0 0 1-1.7 1.7H4.5a1.7 1.7 0 0 1-1.7-1.7V4.5a1.7 1.7 0 0 1 1.7-1.7h4.9" />
    <path d="M9.3 2.5h4.2v4.2M13.2 2.8 7.4 8.6" />
  </>
);

export const ShareIcon = make(
  <>
    <circle cx="4.5" cy="8" r="2" />
    <circle cx="11.5" cy="4" r="2" />
    <circle cx="11.5" cy="12" r="2" />
    <path d="M6.3 7l3.4-2M6.3 9l3.4 2" />
  </>
);

export const DownloadIcon = make(
  <>
    <path d="M8 2.8v7.7M4.8 7.7 8 10.9l3.2-3.2" />
    <path d="M2.8 10.5v2.2a1 1 0 0 0 1 1h8.4a1 1 0 0 0 1-1v-2.2" />
  </>
);

export const DnaIcon = make(
  <>
    <path d="M5 2.5c0 4 6 4 6 8s-6 4-6 8M11 2.5c0 4-6 4-6 8s6 4 6 8" transform="translate(0 -2.5)" />
    <path d="M5.5 4h5M5.5 12h5M6.3 8h3.4" />
  </>
);

export const TableIcon = make(
  <>
    <rect x="2.5" y="3" width="11" height="10" />
    <path d="M2.5 6.5h11M6.5 6.5V13" />
  </>
);

export const SwapIcon = make(
  <>
    <path d="M3 5.5h8.5M9 3l2.5 2.5L9 8" />
    <path d="M13 10.5H4.5M7 8l-2.5 2.5L7 13" />
  </>
);

export const FileIcon = make(
  <>
    <path d="M9.5 2.5H4.8a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h6.4a1 1 0 0 0 1-1V5.2Z" />
    <path d="M9.5 2.5v2.7h2.7" />
  </>
);

export const TrashIcon = make(
  <>
    <path d="M3 4.5h10M6.5 4.5V3.2a.7.7 0 0 1 .7-.7h1.6a.7.7 0 0 1 .7.7v1.3" />
    <path d="M4.5 4.5 5 12.6a1 1 0 0 0 1 .9h4a1 1 0 0 0 1-.9l.5-8.1" />
    <path d="M6.7 7v4M9.3 7v4" />
  </>
);

export const SparkIcon = make(
  <>
    <path d="M8 2.5 9.3 6.7 13.5 8 9.3 9.3 8 13.5 6.7 9.3 2.5 8 6.7 6.7Z" />
  </>
);

/** GenomeLens mark — circle, axis ticks, center point */
export function LogoMark({ size = 20, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <circle cx="10" cy="10" r="5.4" stroke="currentColor" strokeWidth="1.7" />
      <path
        d="M10 1.6v3M10 15.4v3M1.6 10h3M15.4 10h3"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <circle cx="10" cy="10" r="1.4" fill="currentColor" />
    </svg>
  );
}
