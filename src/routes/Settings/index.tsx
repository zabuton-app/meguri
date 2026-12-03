// Settings screen, split into tabs by category. Like MediaDetail, it floats
// (as a modal) over the list.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { Coffee, Monitor, Moon, Sun, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/ipc/client";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SettingsTabs, type SettingsTab } from "./SettingsTabs";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTheme } from "@/themes/ThemeProvider";
import { LANGUAGES, useI18n, type Lang } from "@/i18n/I18nProvider";
import { type TranslationKey } from "@/i18n/locales/ja";
import {
  usePreferences,
  SCENE_COUNT_OPTIONS,
  FILMSTRIP_FRAMES_OPTIONS,
  PLAYLIST_IMAGE_SECONDS_OPTIONS,
  FRAME_QUALITY_OPTIONS,
  isFrameQuality,
  type FrameQuality,
  EMOJI_STYLE_OPTIONS,
  WINDOW_BUTTONS_OPTIONS,
  isEmojiStyle,
  type EmojiStyle,
  type WindowButtons,
  LIST_THUMB_SIZE_OPTIONS,
  isListThumbSize,
  type ListThumbSize,
} from "@/settings/PreferencesProvider";
import {
  PET_SIZE_OPTIONS,
  isPetSize,
  type PetSize,
} from "@/components/pet/petSize";
import {
  KEYBINDING_PRESETS,
  type KeybindingPreset,
} from "@/settings/keybindings";
import { LOGO_IDS, type LogoId } from "@shared/ipc/schema";
import { useLogo, useLogoImages } from "@/hooks/useLogo";
import { SettingsModal, SETTINGS_MODAL_TITLE_ID } from "./SettingsModal";
import { UpdateSection } from "./UpdateSection";
import { AboutSection } from "./AboutSection";
import { CssThemeSection } from "./CssThemeSection";
import { ThemeSection } from "./ThemeSection";
import { CustomCssSection } from "./CustomCssSection";
import { CommandsSection } from "./CommandsSection";
import { RemoteAccessSection } from "./RemoteAccessSection";
import { OtherPcsSection } from "./OtherPcsSection";
import { FolderExclusionsSection } from "./FolderExclusionsSection";
import { ScanExclusionsSection } from "./ScanExclusionsSection";
import { NoteTemplateSection } from "./NoteTemplateSection";
import { useTour } from "@/tour/TourProvider";
import { useExtraSettingsSections } from "@/settings/extraSections";
import {
  isSpectrumPattern,
  SPECTRUM_PATTERN_OPTIONS,
  type SpectrumPattern,
} from "@/audio/spectrumPatterns";

const BUY_ME_A_COFFEE_URL = "https://buymeacoffee.com/amgsk";

const FRAME_QUALITY_LABELS: Record<FrameQuality, TranslationKey> = {
  low: "settings.frameQualityLow",
  standard: "settings.frameQualityStandard",
  high: "settings.frameQualityHigh",
};

const PET_SIZE_LABELS: Record<PetSize, TranslationKey> = {
  small: "settings.petSizeSmall",
  medium: "settings.petSizeMedium",
  large: "settings.petSizeLarge",
};

const LIST_THUMB_SIZE_LABELS: Record<ListThumbSize, TranslationKey> = {
  small: "settings.listThumbSizeSmall",
  medium: "settings.listThumbSizeMedium",
  large: "settings.listThumbSizeLarge",
};

const SPECTRUM_PATTERN_LABELS: Record<SpectrumPattern, TranslationKey> = {
  bars: "settings.audioSpectrumPatternBars",
  ring: "settings.audioSpectrumPatternRing",
  led: "settings.audioSpectrumPatternLed",
  mirror: "settings.audioSpectrumPatternMirror",
  wave: "settings.audioSpectrumPatternWave",
  area: "settings.audioSpectrumPatternArea",
  particles: "settings.audioSpectrumPatternParticles",
  strings: "settings.audioSpectrumPatternStrings",
  ridge: "settings.audioSpectrumPatternRidge",
  ripple: "settings.audioSpectrumPatternRipple",
  orbs: "settings.audioSpectrumPatternOrbs",
  barcode: "settings.audioSpectrumPatternBarcode",
};

const WINDOW_BUTTONS_LABELS: Record<WindowButtons, TranslationKey> = {
  left: "settings.windowButtonsLeft",
  right: "settings.windowButtonsRight",
  none: "settings.windowButtonsNone",
};

const EMOJI_STYLE_LABELS: Record<EmojiStyle, TranslationKey> = {
  native: "settings.emojiStyleNative",
  twemoji: "settings.emojiStyleTwemoji",
  noto: "settings.emojiStyleNoto",
  openmoji: "settings.emojiStyleOpenmoji",
};

// Per-option font for the sample string, so styles can be compared before
// choosing. "native" uses the same non-existent-family trick as emoji-fonts.css
// to reach the OS emoji font even while another style is active.
const EMOJI_STYLE_FONTS: Record<EmojiStyle, string> = {
  native: '"meguri-emoji-none"',
  twemoji: '"Meguri Twemoji"',
  noto: '"Meguri Noto Emoji"',
  openmoji: '"Meguri OpenMoji"',
};

const EMOJI_SAMPLE = "😀🎬📁";

const LOGO_LABELS: Record<LogoId, TranslationKey> = {
  dark: "logo.dark",
  light: "logo.light",
  enso: "logo.enso",
};

/**
 * Tab ids. The tab bar's order comes from the `tabs` array below. An app's
 * own sections (renderApp's `settingsSections`) follow under a prefix, so
 * their ids cannot collide with Meguri's.
 */
type TabId =
  | "general"
  | "library"
  | "scan"
  | "playback"
  | "audio"
  | "commands"
  | "remote"
  | "app"
  | `extra-${string}`;

/** The Remote access tab's two directions, a step above its sections (as the
 *  shortcut overlay's groups). */
const REMOTE_GROUP_HEADING =
  "text-xs font-semibold uppercase tracking-wide text-primary";

const OWN_TABS: readonly TabId[] = [
  "general",
  "library",
  "scan",
  "playback",
  "audio",
  "commands",
  "remote",
  "app",
];

export default function Settings() {
  const { preference, setPreference } = useTheme();
  const { lang, setLang, t } = useI18n();
  const extraSections = useExtraSettingsSections();
  const tabs = useMemo<readonly SettingsTab<TabId>[]>(
    () => [
      { id: "general", label: t("settings.tabGeneral") },
      { id: "library", label: t("settings.tabLibrary") },
      { id: "scan", label: t("settings.tabScan") },
      { id: "playback", label: t("settings.tabPlayback") },
      { id: "audio", label: t("settings.tabAudio") },
      { id: "commands", label: t("settings.tabCommands") },
      { id: "remote", label: t("settings.tabRemote") },
      { id: "app", label: t("settings.tabApp") },
      ...extraSections.map((section) => ({
        id: `extra-${section.id}` as const,
        label: section.label(lang),
      })),
    ],
    [t, lang, extraSections],
  );
  const {
    sceneCount,
    setSceneCount,
    filmstripFrames,
    setFilmstripFrames,
    keybindingPreset,
    setKeybindingPreset,
    hideSupportLink,
    setHideSupportLink,
    hoverPreview,
    setHoverPreview,
    frameQuality,
    playlistImageSeconds,
    setPlaylistImageSeconds,
    playlistImageMotion,
    setPlaylistImageMotion,
    playlistFade,
    setPlaylistFade,
    playlistTransition,
    setPlaylistTransition,
    audioSpectrum,
    setAudioSpectrum,
    audioSpectrumPattern,
    setAudioSpectrumPattern,
    playlistShuffle,
    setPlaylistShuffle,
    setFrameQuality,
    listThumbSize,
    setListThumbSize,
    resumePlayback,
    setResumePlayback,
    emojiStyle,
    setEmojiStyle,
    windowButtons,
    setWindowButtons,
    petVisible,
    setPetVisible,
    petSize,
    setPetSize,
  } = usePreferences();
  const navigate = useNavigate();
  const { replay: replayTour } = useTour();
  // Not persisted: opening settings should always land on the first tab rather
  // than wherever the previous visit happened to stop, unless the link names
  // one (the tray's "Remote access is on" opens ?tab=remote).
  const [searchParams, setSearchParams] = useSearchParams();
  const askedTab = OWN_TABS.find((id) => id === searchParams.get("tab"));
  const [tab, setTab] = useState<TabId>(askedTab ?? "general");
  // Settings already open: a new link (the tray again) still moves to its tab.
  const [lastAsked, setLastAsked] = useState(askedTab);
  if (askedTab !== lastAsked) {
    setLastAsked(askedTab);
    if (askedTab) setTab(askedTab);
  }
  // Drop the parameter once read, so the same link moves to the tab again
  // after the user has left it.
  useEffect(() => {
    if (searchParams.has("tab")) setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams]);
  // Closing the modal = drop the child route and return to the list (the list stays mounted).
  const onClose = useCallback(() => navigate("/"), [navigate]);

  const { logo, setLogo: selectLogo } = useLogo();
  const logoImages = useLogoImages();

  return (
    <SettingsModal onClose={() => void onClose()}>
      <header className="flex items-center gap-3 border-b border-border bg-bg px-4 py-2.5">
        <span
          id={SETTINGS_MODAL_TITLE_ID}
          className="text-sm font-semibold text-bright-fg"
        >
          {t("settings.title")}
        </span>
        <Button
          variant="ghost"
          size="compact"
          className="ml-auto"
          onClick={() => void onClose()}
          title={`${t("common.close")} (Esc)`}
        >
          <X />
        </Button>
      </header>

      <SettingsTabs
        tabs={tabs}
        value={tab}
        onChange={setTab}
        label={t("settings.title")}
      />

      <ScrollArea className="min-h-0 flex-1" viewportClassName="p-4 pb-6">
        <div
          role="tabpanel"
          id={`settings-panel-${tab}`}
          aria-labelledby={`settings-tab-${tab}`}
          className="flex flex-col"
        >
          {tab === "general" && (
            <>
              {/* Language switch */}
              <section className="flex items-center justify-between gap-3 border-b border-border py-3">
                <div className="flex flex-col">
                  <span className="text-sm font-semibold text-bright-fg">
                    {t("settings.language")}
                  </span>
                  <span className="text-xs text-muted">
                    {t("settings.languageDesc")}
                  </span>
                </div>
                <Select value={lang} onValueChange={(v) => setLang(v as Lang)}>
                  <SelectTrigger className="min-w-36">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LANGUAGES.map((l) => (
                      <SelectItem key={l.id} value={l.id}>
                        {l.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </section>

              {/* Keybinding preset (file paging keys) */}
              <section className="flex items-center justify-between gap-3 border-b border-border py-3">
                <div className="flex flex-col">
                  <span className="text-sm font-semibold text-bright-fg">
                    {t("settings.keybinding")}
                  </span>
                  <span className="text-xs text-muted">
                    {t("settings.keybindingDesc")}
                  </span>
                </div>
                <Select
                  value={keybindingPreset}
                  onValueChange={(v) =>
                    setKeybindingPreset(v as KeybindingPreset)
                  }
                >
                  <SelectTrigger className="min-w-44">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {KEYBINDING_PRESETS.map((p) => (
                      <SelectItem key={p} value={p}>
                        {t(`keybinding.${p}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </section>

              {/* Appearance switch */}
              <section className="flex items-center justify-between gap-3 border-b border-border py-3">
                <div className="flex flex-col">
                  <span className="text-sm font-semibold text-bright-fg">
                    {t("settings.appearance")}
                  </span>
                  <span className="text-xs text-muted">
                    {t("settings.appearanceDesc")}
                  </span>
                </div>
                <div className="flex overflow-hidden rounded-control border border-border">
                  {(
                    [
                      ["light", Sun, "settings.light"],
                      ["dark", Moon, "settings.dark"],
                      ["system", Monitor, "settings.system"],
                    ] as const
                  ).map(([value, Icon, label]) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={preference === value}
                      onClick={() => setPreference(value)}
                      className={
                        "flex items-center gap-1.5 px-3 py-1.5 text-sm transition " +
                        (preference === value
                          ? "bg-primary text-primary-foreground"
                          : "bg-bg text-muted hover:text-fg")
                      }
                    >
                      <Icon className="size-4" />
                      {t(label)}
                    </button>
                  ))}
                </div>
              </section>

              {/* Which end of the title bar holds the window buttons, if any */}
              <section className="flex items-center justify-between gap-3 border-b border-border py-3">
                <div className="flex flex-col">
                  <span className="text-sm font-semibold text-bright-fg">
                    {t("settings.windowButtons")}
                  </span>
                  <span className="text-xs text-muted">
                    {t("settings.windowButtonsDesc")}
                  </span>
                </div>
                {/* shrink-0: the description wraps instead; overflow-hidden
                    would otherwise let the group shrink and cut off "None". */}
                <div className="flex shrink-0 overflow-hidden rounded-control border border-border">
                  {WINDOW_BUTTONS_OPTIONS.map((side) => (
                    <button
                      key={side}
                      type="button"
                      aria-pressed={windowButtons === side}
                      onClick={() => setWindowButtons(side)}
                      className={
                        "whitespace-nowrap px-3 py-1.5 text-sm transition " +
                        (windowButtons === side
                          ? "bg-primary text-primary-foreground"
                          : "bg-bg text-muted hover:text-fg")
                      }
                    >
                      {t(WINDOW_BUTTONS_LABELS[side])}
                    </button>
                  ))}
                </div>
              </section>

              <ThemeSection />

              {/* CSS theme file, then the user stylesheet (custom.css) on top */}
              <CssThemeSection />
              <CustomCssSection />

              {/* Emoji glyph style (applies to all emoji in the UI) */}
              <section className="flex items-center justify-between gap-3 border-b border-border py-3">
                <div className="flex flex-col">
                  <span className="text-sm font-semibold text-bright-fg">
                    {t("settings.emojiStyle")}
                  </span>
                  <span className="text-xs text-muted">
                    {t("settings.emojiStyleDesc")}
                  </span>
                </div>
                <Select
                  value={emojiStyle}
                  onValueChange={(v) => {
                    if (isEmojiStyle(v)) setEmojiStyle(v);
                  }}
                >
                  <SelectTrigger className="min-w-44">
                    {/* Custom children: the trigger shows only the label — the
                        emoji sample would wrap it onto two lines. The per-style
                        samples stay in the dropdown items below. */}
                    <SelectValue>
                      {t(EMOJI_STYLE_LABELS[emojiStyle])}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {EMOJI_STYLE_OPTIONS.map((s) => (
                      <SelectItem key={s} value={s}>
                        <span className="flex items-center gap-2 whitespace-nowrap">
                          {t(EMOJI_STYLE_LABELS[s])}
                          <span
                            aria-hidden="true"
                            style={{ fontFamily: EMOJI_STYLE_FONTS[s] }}
                          >
                            {EMOJI_SAMPLE}
                          </span>
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </section>

              {/* App logo (window, tray, and in-app icon) */}
              <section className="flex items-center justify-between gap-3 border-b border-border py-3">
                <div className="flex flex-col">
                  <span className="text-sm font-semibold text-bright-fg">
                    {t("settings.logo")}
                  </span>
                  <span className="text-xs text-muted">
                    {t("settings.logoDesc")}
                  </span>
                </div>
                {/* shrink-0: Preflight's img max-width:100% lets a squeezed
                    button narrow the preview while its height stays fixed. */}
                <div className="flex shrink-0 gap-2">
                  {LOGO_IDS.map((id) => {
                    const active = logo === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => selectLogo(id)}
                        className={
                          "flex flex-col items-center gap-1.5 rounded-card border px-3 py-2 transition " +
                          (active
                            ? "border-primary ring-1 ring-primary"
                            : "border-border hover:border-primary")
                        }
                      >
                        <img
                          src={logoImages?.[id]}
                          alt=""
                          className="size-12 rounded-item"
                          draggable={false}
                        />
                        <span
                          className={
                            "text-xs " + (active ? "text-fg" : "text-muted")
                          }
                        >
                          {t(LOGO_LABELS[id])}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* The zabuton pet: out in the window or put away */}
              <section className="flex items-center justify-between gap-3 border-b border-border py-3">
                <div className="flex flex-col">
                  <span className="text-sm font-semibold text-bright-fg">
                    {t("settings.pet")}
                  </span>
                  <span className="text-xs text-muted">
                    {t("settings.petHint")}
                  </span>
                </div>
                <Switch
                  checked={petVisible}
                  onCheckedChange={setPetVisible}
                  aria-label={t("settings.pet")}
                />
              </section>

              <section className="flex items-center justify-between gap-3 border-b border-border py-3">
                <div className="flex flex-col">
                  <span className="text-sm font-semibold text-bright-fg">
                    {t("settings.petSize")}
                  </span>
                  <span className="text-xs text-muted">
                    {t("settings.petSizeHint")}
                  </span>
                </div>
                <Select
                  value={petSize}
                  onValueChange={(v) => {
                    if (isPetSize(v)) setPetSize(v);
                  }}
                  disabled={!petVisible}
                >
                  <SelectTrigger className="min-w-36">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PET_SIZE_OPTIONS.map((size) => (
                      <SelectItem key={size} value={size}>
                        {t(PET_SIZE_LABELS[size])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </section>
            </>
          )}

          {tab === "library" && (
            <>
              {/* Scene thumbnail count */}
              <section className="flex items-center justify-between gap-3 border-b border-border py-3">
                <div className="flex flex-col">
                  <span className="text-sm font-semibold text-bright-fg">
                    {t("settings.scenes")}
                  </span>
                  <span className="text-xs text-muted">
                    {t("settings.scenesDesc")}
                  </span>
                </div>
                <Select
                  value={String(sceneCount)}
                  onValueChange={(v) => setSceneCount(Number(v))}
                >
                  <SelectTrigger className="min-w-24">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SCENE_COUNT_OPTIONS.map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        {n}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </section>

              {/* Filmstrip frame count */}
              <section className="flex items-center justify-between gap-3 border-b border-border py-3">
                <div className="flex flex-col">
                  <span className="text-sm font-semibold text-bright-fg">
                    {t("settings.filmstripFrames")}
                  </span>
                  <span className="text-xs text-muted">
                    {t("settings.filmstripFramesDesc")}
                  </span>
                </div>
                <Select
                  value={String(filmstripFrames)}
                  onValueChange={(v) => setFilmstripFrames(Number(v))}
                >
                  <SelectTrigger className="min-w-24">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {FILMSTRIP_FRAMES_OPTIONS.map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        {n}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </section>

              {/* Hover preview (scrub preview on video thumbnails) */}
              <section className="flex items-center justify-between gap-3 border-b border-border py-3">
                <div className="flex flex-col">
                  <span className="text-sm font-semibold text-bright-fg">
                    {t("settings.hoverPreview")}
                  </span>
                  <span className="text-xs text-muted">
                    {t("settings.hoverPreviewDesc")}
                  </span>
                </div>
                <Switch
                  checked={hoverPreview}
                  onCheckedChange={setHoverPreview}
                />
              </section>

              {/* Frame preview quality (hover scrub / scene rail JPEG size) */}
              <section className="flex items-center justify-between gap-3 border-b border-border py-3">
                <div className="flex flex-col">
                  <span className="text-sm font-semibold text-bright-fg">
                    {t("settings.frameQuality")}
                  </span>
                  <span className="text-xs text-muted">
                    {t("settings.frameQualityDesc")}
                  </span>
                </div>
                <Select
                  value={frameQuality}
                  onValueChange={(v) => {
                    if (isFrameQuality(v)) setFrameQuality(v);
                  }}
                >
                  <SelectTrigger className="min-w-36">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {FRAME_QUALITY_OPTIONS.map((q) => (
                      <SelectItem key={q} value={q}>
                        {t(FRAME_QUALITY_LABELS[q])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </section>

              {/* Thumbnail width in the list view */}
              <section className="flex items-center justify-between gap-3 border-b border-border py-3">
                <div className="flex flex-col">
                  <span className="text-sm font-semibold text-bright-fg">
                    {t("settings.listThumbSize")}
                  </span>
                  <span className="text-xs text-muted">
                    {t("settings.listThumbSizeDesc")}
                  </span>
                </div>
                <Select
                  value={listThumbSize}
                  onValueChange={(v) => {
                    if (isListThumbSize(v)) setListThumbSize(v);
                  }}
                >
                  <SelectTrigger className="min-w-36">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LIST_THUMB_SIZE_OPTIONS.map((size) => (
                      <SelectItem key={size} value={size}>
                        {t(LIST_THUMB_SIZE_LABELS[size])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </section>

              <NoteTemplateSection />
            </>
          )}

          {tab === "scan" && (
            <>
              <ScanExclusionsSection />
              <FolderExclusionsSection />
            </>
          )}

          {tab === "playback" && (
            <>
              {/* Resume where a video or track was stopped (positions are
                  recorded either way; this only decides where playback starts). */}
              <section className="flex items-center justify-between gap-3 border-b border-border py-3">
                <div className="flex flex-col">
                  <span className="text-sm font-semibold text-bright-fg">
                    {t("settings.resumePlayback")}
                  </span>
                  <span className="text-xs text-muted">
                    {t("settings.resumePlaybackHint")}
                  </span>
                </div>
                <Switch
                  checked={resumePlayback}
                  onCheckedChange={setResumePlayback}
                  aria-label={t("settings.resumePlayback")}
                />
              </section>

              {/* Playlist: image duration (also the pan/zoom duration) */}
              <section className="flex items-center justify-between gap-3 border-b border-border py-3">
                <div className="flex flex-col">
                  <span className="text-sm font-semibold text-bright-fg">
                    {t("settings.playlistImageSeconds")}
                  </span>
                  <span className="text-xs text-muted">
                    {t("settings.playlistImageSecondsHint")}
                  </span>
                </div>
                <Select
                  value={String(playlistImageSeconds)}
                  onValueChange={(v) => setPlaylistImageSeconds(Number(v))}
                >
                  <SelectTrigger className="min-w-24">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PLAYLIST_IMAGE_SECONDS_OPTIONS.map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        {t("settings.secondsValue", { n })}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </section>

              {/* Playlist: image pan/zoom (the OS reduce-motion setting still wins) */}
              <section className="flex items-center justify-between gap-3 border-b border-border py-3">
                <div className="flex flex-col">
                  <span className="text-sm font-semibold text-bright-fg">
                    {t("settings.playlistImageMotion")}
                  </span>
                  <span className="text-xs text-muted">
                    {t("settings.playlistImageMotionHint")}
                  </span>
                </div>
                <Switch
                  checked={playlistImageMotion}
                  onCheckedChange={setPlaylistImageMotion}
                />
              </section>

              {/* Playlist: switching effects. The two are independent — fade dims,
                  transition slides — and the OS reduce-motion setting overrides both. */}
              <section className="flex items-center justify-between gap-3 border-b border-border py-3">
                <div className="flex flex-col">
                  <span className="text-sm font-semibold text-bright-fg">
                    {t("settings.playlistFade")}
                  </span>
                  <span className="text-xs text-muted">
                    {t("settings.playlistFadeHint")}
                  </span>
                </div>
                <Switch
                  checked={playlistFade}
                  onCheckedChange={setPlaylistFade}
                />
              </section>

              <section className="flex items-center justify-between gap-3 border-b border-border py-3">
                <div className="flex flex-col">
                  <span className="text-sm font-semibold text-bright-fg">
                    {t("settings.playlistTransition")}
                  </span>
                  <span className="text-xs text-muted">
                    {t("settings.playlistTransitionHint")}
                  </span>
                </div>
                <Switch
                  checked={playlistTransition}
                  onCheckedChange={setPlaylistTransition}
                />
              </section>

              {/* Playlist: playback order. Also toggled from the player itself. */}
              <section className="flex items-center justify-between gap-3 border-b border-border py-3">
                <div className="flex flex-col">
                  <span className="text-sm font-semibold text-bright-fg">
                    {t("settings.playlistShuffle")}
                  </span>
                  <span className="text-xs text-muted">
                    {t("settings.playlistShuffleHint")}
                  </span>
                </div>
                <Switch
                  checked={playlistShuffle}
                  onCheckedChange={setPlaylistShuffle}
                />
              </section>
            </>
          )}

          {tab === "audio" && (
            <>
              {/* The live spectrum on the detail / peek / playlist stages
                  (the OS reduce-motion setting still wins) */}
              <section className="flex items-center justify-between gap-3 border-b border-border py-3">
                <div className="flex flex-col">
                  <span className="text-sm font-semibold text-bright-fg">
                    {t("settings.audioSpectrum")}
                  </span>
                  <span className="text-xs text-muted">
                    {t("settings.audioSpectrumHint")}
                  </span>
                </div>
                <Switch
                  checked={audioSpectrum}
                  onCheckedChange={setAudioSpectrum}
                  aria-label={t("settings.audioSpectrum")}
                />
              </section>

              {/* Which look the spectrum takes */}
              <section className="flex items-center justify-between gap-3 border-b border-border py-3">
                <div className="flex flex-col">
                  <span className="text-sm font-semibold text-bright-fg">
                    {t("settings.audioSpectrumPattern")}
                  </span>
                  <span className="text-xs text-muted">
                    {t("settings.audioSpectrumPatternHint")}
                  </span>
                </div>
                <Select
                  value={audioSpectrumPattern}
                  onValueChange={(v) => {
                    if (isSpectrumPattern(v)) setAudioSpectrumPattern(v);
                  }}
                  disabled={!audioSpectrum}
                >
                  <SelectTrigger
                    className="min-w-36"
                    aria-label={t("settings.audioSpectrumPattern")}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SPECTRUM_PATTERN_OPTIONS.map((p) => (
                      <SelectItem key={p} value={p}>
                        {t(SPECTRUM_PATTERN_LABELS[p])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </section>
            </>
          )}

          {tab === "commands" && <CommandsSection />}

          {/* Both directions on one tab: the code one PC shows is pasted on
              the other PC's same tab. */}
          {tab === "remote" && (
            <>
              <h2 className={REMOTE_GROUP_HEADING}>
                {t("settings.remoteShareHeading")}
              </h2>
              <RemoteAccessSection />
              <h2 className={`${REMOTE_GROUP_HEADING} pt-6`}>
                {t("settings.remoteBrowseHeading")}
              </h2>
              <OtherPcsSection />
            </>
          )}

          {tab === "app" && (
            <>
              {/* Replay the first-launch tour (it starts once the list is back) */}
              <section className="flex items-center justify-between gap-3 border-b border-border py-3">
                <div className="flex flex-col">
                  <span className="text-sm font-semibold text-bright-fg">
                    {t("settings.tour")}
                  </span>
                  <span className="text-xs text-muted">
                    {t("settings.tourDesc")}
                  </span>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    replayTour();
                    void navigate("/");
                  }}
                >
                  {t("settings.tourReplay")}
                </Button>
              </section>

              {/* Update check */}
              <UpdateSection />

              {/* Support / donation link (dismissible; hidden permanently once closed) */}
              {!hideSupportLink && (
                <section className="flex items-center justify-between gap-3 border-b border-border py-3">
                  <div className="flex flex-col">
                    <span className="text-sm font-semibold text-bright-fg">
                      {t("settings.support")}
                    </span>
                    <span className="text-xs text-muted">
                      {t("settings.supportDesc")}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5"
                      onClick={() => void api.openUrl(BUY_ME_A_COFFEE_URL)}
                    >
                      <Coffee className="size-4" />
                      {t("settings.buyMeCoffee")}
                    </Button>
                    <Button
                      variant="ghost"
                      size="compact"
                      onClick={() => setHideSupportLink(true)}
                      aria-label={t("settings.hideSupport")}
                      title={t("settings.hideSupport")}
                    >
                      <X className="size-4" />
                    </Button>
                  </div>
                </section>
              )}

              {/* About / license attributions */}
              <AboutSection />
            </>
          )}

          {extraSections.map(
            ({ id, Component }) =>
              tab === `extra-${id}` && <Component key={id} />,
          )}
        </div>
      </ScrollArea>
    </SettingsModal>
  );
}
