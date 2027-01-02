<script setup lang="ts">
/**
 * The app's workspace rail (src/components/WorkspaceRail.tsx), with the guide's
 * sections in it. The sidebar beside it lists the pages of the open one.
 */
import { computed } from "vue";
import { useData, withBase, type DefaultTheme } from "vitepress";
import { SECTIONS, type SectionKey } from "../sidebar.mts";

// Shapes from lucide (ISC), whose icons the app uses.
const ICONS: Record<SectionKey, string> = {
  // rocket
  gettingStarted:
    '<path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"/><path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09"/><path d="M9 12a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.4 22.4 0 0 1-4 2z"/><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 .05 5 .05"/>',
  // compass
  wander:
    '<circle cx="12" cy="12" r="10"/><path d="m16.24 7.76-1.804 5.411a2 2 0 0 1-1.265 1.265L7.76 16.24l1.804-5.411a2 2 0 0 1 1.265-1.265z"/>',
  // circle-play
  playing:
    '<path d="M9 9.003a1 1 0 0 1 1.517-.859l4.997 2.997a1 1 0 0 1 0 1.718l-4.997 2.997A1 1 0 0 1 9 14.996z"/><circle cx="12" cy="12" r="10"/>',
  // tag
  remember:
    '<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/>',
  // monitor-smartphone
  anywhere:
    '<path d="M10 14v4"/><path d="M18 5a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h7"/><path d="M7 18h4"/><rect x="15" y="9" width="7" height="12" rx="2"/>',
  // settings
  more: '<path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915"/><circle cx="12" cy="12" r="3"/>',
};

const { theme, page } = useData<DefaultTheme.Config>();

const tiles = computed(() => {
  const open = `/${page.value.relativePath.replace(/\.md$/, "")}`;
  // sidebar() in sidebar.mts makes one group per section, in the same order.
  const groups = theme.value.sidebar as DefaultTheme.SidebarItem[];
  return SECTIONS.map(({ key }, i) => {
    const pages = groups[i].items ?? [];
    return {
      key,
      label: groups[i].text,
      href: withBase(pages[0].link ?? "/"),
      current: pages.some(({ link }) => link === open),
    };
  });
});
</script>

<template>
  <nav class="SectionRail" :aria-label="theme.sidebarMenuLabel || 'Menu'">
    <a
      v-for="tile in tiles"
      :key="tile.key"
      class="tile"
      :class="[tile.key, { current: tile.current }]"
      :href="tile.href"
      :title="tile.label"
      :aria-label="tile.label"
      :aria-current="tile.current || undefined"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
        v-html="ICONS[tile.key]"
      />
    </a>
  </nav>
</template>

<style scoped>
/* A narrow window has the sidebar's drawer, with every section in it. */
.SectionRail {
  display: none;
}
@media screen and (min-width: 960px) {
  .SectionRail {
    position: fixed;
    top: var(--vp-nav-height);
    bottom: 0;
    left: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 4px 0 12px;
    width: var(--m-rail-width);
    overflow-y: auto;
    scrollbar-width: none;
    background-color: var(--m-chrome);
  }
}
.tile {
  position: relative;
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: var(--m-radius-card);
  width: 44px;
  height: 44px;
  color: var(--m-fg);
  transition:
    color 0.15s,
    background-color 0.15s;
}
.tile:hover {
  background-color: color-mix(in oklab, var(--m-fg) 10%, transparent);
  color: var(--m-bright-fg);
}
.tile.current {
  background-color: color-mix(in oklab, var(--m-primary) 15%, transparent);
  color: var(--m-bright-fg);
}
.tile.current::before {
  position: absolute;
  top: 12px;
  bottom: 12px;
  left: -10px;
  border-radius: 9999px;
  width: 3px;
  background-color: var(--m-primary);
  content: "";
}
/* At the bottom, where the app has its settings. */
.tile.more {
  margin-top: auto;
}
svg {
  width: 20px;
  height: 20px;
}
</style>
