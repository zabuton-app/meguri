import type { ReactNode } from "react";

// The page is the chrome color and the content sits in rounded panels, like
// the desktop window.
export function PhoneFrame({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-dvh flex-col gap-2 overflow-hidden bg-chrome p-2 text-fg">
      {children}
    </div>
  );
}

export function Panel({
  children,
  className = "",
  as: Tag = "section",
}: {
  children: ReactNode;
  className?: string;
  as?: "section" | "main" | "div";
}) {
  return (
    <Tag
      data-panel
      className={`rounded-panel border border-border bg-bg ${className}`.trim()}
    >
      {children}
    </Tag>
  );
}

export const THIN_SCROLL =
  "[scrollbar-width:thin] [scrollbar-color:var(--color-border-strong)_transparent]";
