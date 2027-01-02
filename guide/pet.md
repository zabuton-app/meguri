# The pet

![The pixel-art zabuton pet picked up and dropped, fed a file, and bringing one back](../docs/assets/pet.gif)

A small pixel-art _zabuton_ (a floor cushion) walks along the bottom of the window. It is there for company, and it doubles as a shortcut:

- **Drop a file on it** and it eats it — the file is queued in **Watch Later**.
- **Double-click** it to open [Discovery](./discovery).
- **Right-click** it for more: play the current list, play Watch Later, or **Bring me something**, which has it fetch a file worth another look — one you queued, stopped partway through, liked, or have not played yet.
- You can pick it up and drop it anywhere; it falls back to the floor.
- It **explains features**: pick one from **?** in the left sidebar, or press the **?** at the top of [Discovery](./discovery) or [Auto tagging](./auto-tag).

**Put away** in its menu hides it. Bring it back, or change its size, under **Settings → General**.

## Choosing a character {#character}

The zabuton can give its place to another character, under **Settings → General → Character**. Meguri reads characters in the pet format of [Codex](https://github.com/openai/codex) and comes with none of its own besides the zabuton.

To add one, press **Open folder** and put the character's folder there. It appears in the list when you come back to Meguri. Characters installed for Codex (in `~/.codex/pets/`, or `pets` under `CODEX_HOME`) are listed too, without copying them; Meguri only reads that folder.

A character is a folder with two files:

- `pet.json` — its name and its image:

  ```json
  {
    "displayName": "Robot",
    "spritesheetPath": "spritesheet.webp"
  }
  ```

- The image, a PNG or WebP with a transparent background, up to 20 MB. It is 1536 pixels wide and 1872 or 2288 high, in cells of 192 × 208: eight to a row, one row per animation.

If the character is removed or its image cannot be used, the zabuton stands in until it is back. Use only artwork you made or are allowed to use.
