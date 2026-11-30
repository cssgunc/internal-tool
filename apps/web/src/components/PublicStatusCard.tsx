import type { ReactNode } from "react";
import { Card, CardContent } from "@/components/ui/card";

// The centered card the public pages use for success, closed and error states
// (Figma: Interest check-in Success / Generic error).
const TONES = {
  success: { ring: "bg-teal/20 text-teal-600", path: "M4.5 12.75l6 6 9-13.5" },
  closed: {
    ring: "bg-neutral-100 text-neutral-600",
    path: "M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z",
  },
  error: {
    ring: "bg-amber-100 text-amber-600",
    path: "M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z",
  },
} as const;

export function PublicStatusCard({
  tone,
  title,
  children,
  actions,
}: {
  tone: keyof typeof TONES;
  title: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  const { ring, path } = TONES[tone];
  return (
    <Card className="text-center">
      <CardContent className="p-6 md:p-8">
        <div
          className={`mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full ${ring}`}
        >
          <svg
            className="h-8 w-8"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth="2"
            stroke="currentColor"
            aria-hidden="true"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d={path} />
          </svg>
        </div>
        <h1 className="text-2xl font-bold text-navy">{title}</h1>
        <div className="mt-2 text-neutral-600">{children}</div>
        {actions && (
          <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">{actions}</div>
        )}
      </CardContent>
    </Card>
  );
}
