import { describe, expect, it } from "vitest";
import { phoneManifest } from "../manifest.js";

describe("phoneManifest", () => {
  it("describes the app with the picked logo's icons", () => {
    expect(phoneManifest("enso")).toEqual({
      name: "巡",
      short_name: "巡",
      start_url: "/",
      scope: "/",
      display: "standalone",
      theme_color: "#282828",
      background_color: "#282828",
      icons: [
        {
          src: "/icons/enso-512.png",
          sizes: "512x512",
          type: "image/png",
          purpose: "any",
        },
        {
          src: "/icons/enso-maskable-512.png",
          sizes: "512x512",
          type: "image/png",
          purpose: "maskable",
        },
      ],
    });
  });
});
