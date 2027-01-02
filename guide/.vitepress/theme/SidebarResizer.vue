<script setup lang="ts">
/**
 * The handle on the sidebar's edge that changes its width, as the one on the
 * app's detail panel does (src/routes/MediaDetail/usePeekResize.ts): drag it,
 * or use the arrow keys. A double click restores the default.
 */
import { onMounted, ref } from "vue";
import { useData, type DefaultTheme } from "vitepress";
import { useSidebar } from "vitepress/theme";
import {
  DEFAULT_WIDTH,
  MAX_WIDTH,
  MIN_WIDTH,
  WIDTH_KEY,
  WIDTH_VAR,
} from "../sidebarWidth.mts";

const KEY_STEP = 16;

const { theme } = useData<DefaultTheme.Config>();
const { hasSidebar } = useSidebar();
const width = ref(DEFAULT_WIDTH);
let drag: { startX: number; startWidth: number } | null = null;

onMounted(() => {
  // Set by restoreWidthScript when there is a remembered one.
  const set = document.documentElement.style.getPropertyValue(WIDTH_VAR);
  if (set) width.value = parseFloat(set);
});

function apply(next: number): void {
  width.value = Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, next)));
  document.documentElement.style.setProperty(WIDTH_VAR, `${width.value}px`);
}

function save(): void {
  try {
    localStorage.setItem(WIDTH_KEY, String(width.value));
  } catch {
    // Storage can be blocked; the width then lasts until the page is closed.
  }
}

function onPointerDown(e: PointerEvent): void {
  if (e.button !== 0 || drag) return;
  // Or the drag selects the page's text. It also keeps the handle from being
  // focused, which the arrow keys need.
  e.preventDefault();
  const handle = e.currentTarget as HTMLElement;
  handle.focus({ focusVisible: false } as FocusOptions);
  handle.setPointerCapture(e.pointerId);
  drag = { startX: e.clientX, startWidth: width.value };
}

function onPointerMove(e: PointerEvent): void {
  if (drag) apply(drag.startWidth + e.clientX - drag.startX);
}

/** Every end of a drag, a cancelled one included, releases the pointer. */
function onDragEnd(): void {
  if (!drag) return;
  drag = null;
  save();
}

function onKeyDown(e: KeyboardEvent): void {
  const delta = { ArrowLeft: -KEY_STEP, ArrowRight: KEY_STEP }[e.key];
  if (!delta) return;
  e.preventDefault();
  apply(width.value + delta);
  save();
}

function reset(): void {
  apply(DEFAULT_WIDTH);
  save();
}
</script>

<template>
  <!-- Named after the sidebar, which is what its value is the width of. -->
  <div
    v-if="hasSidebar"
    class="SidebarResizer"
    role="separator"
    aria-orientation="vertical"
    aria-controls="VPSidebarNav"
    :aria-label="theme.sidebarMenuLabel || 'Menu'"
    :aria-valuenow="width"
    :aria-valuemin="MIN_WIDTH"
    :aria-valuemax="MAX_WIDTH"
    tabindex="0"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @lostpointercapture="onDragEnd"
    @keydown="onKeyDown"
    @dblclick="reset"
  >
    <!-- The app's grip, which says that the edge can be dragged. -->
    <span class="grip" aria-hidden="true">
      <!-- ellipsis-vertical from lucide (ISC) -->
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <circle cx="12" cy="12" r="1" />
        <circle cx="12" cy="5" r="1" />
        <circle cx="12" cy="19" r="1" />
      </svg>
    </span>
  </div>
</template>

<style scoped>
.SidebarResizer {
  display: none;
}
@media screen and (min-width: 960px) {
  /* Over the sidebar's border (21), under the panel's frame (22). */
  .SidebarResizer {
    position: fixed;
    top: var(--vp-nav-height);
    bottom: var(--m-frame);
    left: calc(var(--vp-sidebar-width) - 5px);
    z-index: 21;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 9px;
    cursor: col-resize;
    touch-action: none;
  }
  /* Wider than the line it shows, to be easy to catch. */
  .SidebarResizer::after {
    position: absolute;
    inset: 0 3px;
    background-color: var(--m-primary);
    opacity: 0;
    transition: opacity 0.15s;
    content: "";
  }
  .SidebarResizer:hover::after,
  .SidebarResizer:active::after {
    opacity: 0.6;
  }
  .SidebarResizer:focus-visible {
    outline: none;
  }
  .SidebarResizer:focus-visible::after {
    opacity: 1;
  }
  .grip {
    position: relative;
    z-index: 1;
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border: 1px solid var(--m-border);
    border-radius: var(--m-radius-control);
    width: 16px;
    height: 24px;
    background-color: var(--m-bg);
    color: var(--m-muted);
    transition:
      color 0.15s,
      border-color 0.15s;
  }
  .SidebarResizer:is(:hover, :active, :focus-visible) .grip {
    border-color: var(--m-primary);
    color: var(--m-fg);
  }
  .grip svg {
    width: 14px;
    height: 14px;
  }
}
</style>
