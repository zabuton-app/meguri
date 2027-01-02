// VitePress's default theme, with the app's rail, a sidebar whose width can be
// dragged, and the guide's own styles.
import { h } from "vue";
import type { Theme } from "vitepress";
import DefaultTheme from "vitepress/theme";
import SectionRail from "./SectionRail.vue";
import SidebarResizer from "./SidebarResizer.vue";
import "./custom.css";

export default {
  extends: DefaultTheme,
  Layout: () =>
    h(DefaultTheme.Layout, null, {
      // In the header, so that it comes after the title in the tab order.
      "nav-bar-content-before": () => h(SectionRail),
      "layout-bottom": () => h(SidebarResizer),
    }),
} satisfies Theme;
