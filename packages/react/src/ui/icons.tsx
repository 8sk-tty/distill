import type { ReactNode } from "react";

/** Small decorative glyphs (aria-hidden): meaning never rests on colour alone. */
function Glyph({ children, size = 16 }: { children: ReactNode; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="ds:shrink-0"
    >
      {children}
    </svg>
  );
}

export const IconInvalid = () => (
  <Glyph>
    <circle cx="12" cy="12" r="9" />
    <path d="M5.6 5.6l12.8 12.8" />
  </Glyph>
);
export const IconUnsupported = () => (
  <Glyph>
    <path d="M12 3l9 9-9 9-9-9z" />
    <path d="M12 8.5v4M12 15.5v.01" />
  </Glyph>
);
export const IconMissingResolver = () => (
  <Glyph>
    <path d="M4 12h5M15 12h5M12 6v3M12 15v3" />
  </Glyph>
);
export const IconDataError = () => (
  <Glyph>
    <ellipse cx="12" cy="6" rx="7" ry="3" />
    <path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3" />
  </Glyph>
);
export const IconRenderError = () => (
  <Glyph>
    <path d="M12 3.5l9.5 16.5h-19z" />
    <path d="M12 10v4.5M12 17.5v.01" />
  </Glyph>
);
export const IconInfo = () => (
  <Glyph>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5.5M12 7.5v.01" />
  </Glyph>
);
export const IconWarning = IconRenderError;
export const IconChevronDown = () => (
  <Glyph>
    <path d="M6 9l6 6 6-6" />
  </Glyph>
);
export const IconCheck = () => (
  <Glyph size={12}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Glyph>
);
export const IconCross = () => (
  <Glyph size={12}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Glyph>
);
export const IconDot = () => (
  <Glyph size={12}>
    <circle cx="12" cy="12" r="3" />
  </Glyph>
);
