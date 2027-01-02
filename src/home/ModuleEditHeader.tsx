// A module's header while Home is being edited: what it is dragged by, and the
// controls that change it.
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronsDownUp,
  ChevronsLeftRight,
  ChevronsRightLeft,
  ChevronsUpDown,
  GalleryHorizontal,
  GripVertical,
  Images,
  LayoutGrid,
  LayoutList,
  List,
  Rows2,
  Move,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useI18n } from "@/i18n/I18nProvider";
import type { TranslationKey } from "@/i18n/locales/ja";
import { HOME_VIEW_IDS } from "@shared/ipc/schema";
import type { Arrangement } from "./layout";
import type { HomeModuleSpec, HomeQueryId, HomeViewId } from "./modules";
import { useQueryChoices } from "./useQueryChoices";

export interface ModuleEdit {
  onChange: (patch: { query?: HomeQueryId; view?: HomeViewId }) => void;
  onArrange: (how: Arrangement) => void;
  canArrange: (how: Arrangement) => boolean;
}

const VIEWS: Record<HomeViewId, { title: TranslationKey; icon: LucideIcon }> = {
  wall: { title: "home.view.wall", icon: Images },
  carousel: { title: "home.view.carousel", icon: GalleryHorizontal },
  grid: { title: "home.view.grid", icon: LayoutGrid },
  list: { title: "home.view.list", icon: List },
  "list-medium": { title: "home.view.listMedium", icon: LayoutList },
  "list-large": { title: "home.view.listLarge", icon: Rows2 },
};

const MOVES: [Arrangement, TranslationKey, LucideIcon][] = [
  ["left", "home.edit.left", ArrowLeft],
  ["right", "home.edit.right", ArrowRight],
  ["up", "home.edit.up", ArrowUp],
  ["down", "home.edit.down", ArrowDown],
];
const SIZES: [Arrangement, TranslationKey, LucideIcon][] = [
  ["wider", "home.edit.wider", ChevronsLeftRight],
  ["narrower", "home.edit.narrower", ChevronsRightLeft],
  ["taller", "home.edit.taller", ChevronsUpDown],
  ["shorter", "home.edit.shorter", ChevronsDownUp],
];

interface Props {
  spec: HomeModuleSpec;
  title: string;
  edit: ModuleEdit;
  onRemove: () => void;
}

export function ModuleEditHeader({ spec, title, edit, onRemove }: Props) {
  const { t } = useI18n();
  const choices = useQueryChoices();
  const view = VIEWS[spec.view];
  return (
    <div
      data-slot="home-module-handle"
      className="flex h-7 min-w-0 flex-1 cursor-grab items-center gap-1 active:cursor-grabbing"
    >
      <GripVertical aria-hidden className="size-4 shrink-0 text-muted" />
      <Select
        value={spec.query}
        onValueChange={(query) =>
          edit.onChange({ query: query as HomeQueryId })
        }
      >
        <SelectTrigger
          aria-label={t("home.edit.query")}
          className="h-7 min-w-0 shrink"
        >
          {/* A deleted smart collection is none of the choices. */}
          <SelectValue>{title}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {choices.map((choice) => (
            <SelectItem key={choice.query} value={choice.query}>
              {choice.title}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        value={spec.view}
        onValueChange={(next) => edit.onChange({ view: next as HomeViewId })}
      >
        {/* An icon: a module one column wide has no room for two names. */}
        <SelectTrigger
          aria-label={t("home.edit.view")}
          title={t(view.title)}
          className="h-7 shrink-0 gap-1"
        >
          <SelectValue>
            <view.icon aria-hidden className="size-4" />
            <span className="sr-only">{t(view.title)}</span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {HOME_VIEW_IDS.map((id) => (
            <SelectItem key={id} value={id}>
              {t(VIEWS[id].title)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="compact"
            className="ml-auto w-7 shrink-0 px-0 text-muted"
            title={t("home.edit.arrange", { name: title })}
            aria-label={t("home.edit.arrange", { name: title })}
            data-slot="home-module-menu"
          >
            <Move />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <ArrangeItems items={MOVES} edit={edit} />
          <DropdownMenuSeparator />
          <ArrangeItems items={SIZES} edit={edit} />
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        variant="ghost"
        size="compact"
        className="w-7 shrink-0 px-0 text-muted"
        title={t("home.edit.remove", { name: title })}
        aria-label={t("home.edit.remove", { name: title })}
        onClick={onRemove}
      >
        <X />
      </Button>
    </div>
  );
}

/** Of its own, so that what is possible is worked out only in an open menu. */
function ArrangeItems({
  items,
  edit,
}: {
  items: typeof MOVES;
  edit: ModuleEdit;
}) {
  const { t } = useI18n();
  return items.map(([how, label, Icon]) => (
    <DropdownMenuItem
      key={how}
      disabled={!edit.canArrange(how)}
      onSelect={() => edit.onArrange(how)}
    >
      <Icon />
      {t(label)}
    </DropdownMenuItem>
  ));
}
