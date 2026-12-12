export type PortalIconName = "shield" | "stethoscope" | "users";

export function PortalIcon({ name }: { name: PortalIconName }) {
  const commonProps = {
    "aria-hidden": true as const,
    fill: "none",
    stroke: "currentColor",
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    strokeWidth: 1.7,
    viewBox: "0 0 24 24",
  };

  if (name === "shield") {
    return (
      <svg {...commonProps}>
        <path d="M12 3.2 19 6v5.5c0 4.5-2.9 7.7-7 9.3-4.1-1.6-7-4.8-7-9.3V6l7-2.8Z" />
        <path d="m9 12 2 2 4-4" />
      </svg>
    );
  }

  if (name === "stethoscope") {
    return (
      <svg {...commonProps}>
        <path d="M4.5 4.5v5a4 4 0 0 0 8 0v-5" />
        <path d="M3.5 4.5h3m4 0h3M8.5 13.5v2a5.5 5.5 0 0 0 11 0V12" />
        <circle cx="19.5" cy="10" r="2" />
      </svg>
    );
  }

  return (
    <svg {...commonProps}>
      <path d="M16 20v-1.5a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4V20" />
      <circle cx="9" cy="7" r="3.5" />
      <path d="M22 20v-1.5a4 4 0 0 0-3-3.9M15 3.7a3.5 3.5 0 0 1 0 6.7" />
    </svg>
  );
}
