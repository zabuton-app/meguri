// Home's grid of four columns. react-grid-layout places the modules, and while
// Home is being edited lets them be dragged and resized.
import { useState, type ReactNode, type Ref } from "react";
import GridLayout, {
  verticalCompactor,
  type Layout,
  type ResizeHandleAxis,
} from "react-grid-layout";
import { cn } from "@/lib/utils";
import { HOME_COLUMNS } from "@shared/ipc/schema";
import { COLUMN_GAP, ROW_GAP, ROW_HEIGHT } from "./metrics";
import { toGrid } from "./layout";
import type { HomeModuleSpec } from "./modules";

interface Props {
  modules: readonly HomeModuleSpec[];
  width: number;
  editing: boolean;
  /** A drag or a resize has ended, with every module where it is now. */
  onArranged: (layout: Layout) => void;
  /** An element for each module, with its ID as the key. */
  children: ReactNode;
}

const HANDLES: Partial<Record<ResizeHandleAxis, string>> = {
  // Below the header, whose last button it would cover.
  e: "top-9 bottom-0 -right-3 w-4 cursor-ew-resize after:h-10 after:w-1",
  s: "inset-x-0 -bottom-4 h-4 cursor-ns-resize after:h-1 after:w-10",
  se: "-right-3 -bottom-4 size-6 cursor-nwse-resize after:size-3 after:rounded-full",
};

function resizeHandle(axis: ResizeHandleAxis, ref: Ref<HTMLElement>) {
  return (
    <span
      ref={ref}
      data-slot="home-resize-handle"
      data-axis={axis}
      className={cn(
        "absolute z-10 flex touch-none items-center justify-center after:rounded-full after:bg-border-strong after:transition-colors hover:after:bg-primary active:after:bg-primary",
        HANDLES[axis],
      )}
    />
  );
}

export function HomeGrid({
  modules,
  width,
  editing,
  onArranged,
  children,
}: Props) {
  const [busy, setBusy] = useState(false);
  const begin = () => setBusy(true);
  // Not onLayoutChange: that also comes without anything being dragged.
  const end = (layout: Layout) => {
    setBusy(false);
    onArranged(layout);
  };
  return (
    <div className="relative">
      {busy && (
        <div
          data-slot="home-columns"
          aria-hidden
          className="absolute inset-0 grid grid-cols-4"
          style={{ columnGap: COLUMN_GAP }}
        >
          {Array.from({ length: HOME_COLUMNS }, (_, i) => (
            <div key={i} className="rounded-window bg-accent/40" />
          ))}
        </div>
      )}
      <GridLayout
        className={cn("home-grid", editing && "home-grid-editing")}
        width={width}
        layout={toGrid(modules)}
        gridConfig={{
          cols: HOME_COLUMNS,
          rowHeight: ROW_HEIGHT,
          margin: [COLUMN_GAP, ROW_GAP],
          containerPadding: [0, 0],
        }}
        compactor={verticalCompactor}
        dragConfig={{
          enabled: editing,
          handle: '[data-slot="home-module-handle"]',
          cancel: "button",
        }}
        resizeConfig={{
          enabled: editing,
          // It would only hide them.
          handles: editing ? ["e", "s", "se"] : [],
          handleComponent: resizeHandle,
        }}
        onDragStart={begin}
        onDragStop={end}
        onResizeStart={begin}
        onResizeStop={end}
      >
        {children}
      </GridLayout>
    </div>
  );
}
