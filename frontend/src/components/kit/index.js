// OrkaKit parts as React components (plan Phase 6, R2). Each part renders the
// DS's own `.ok-*` markup from styles/orkaos-v2/orka-v2.css; behaviour is
// reimplemented in React (orka-v2.js is never loaded). Names mirror
// OrkaKit.* so the DS docs (COMPONENTS.md) read across.
// Review every part in every state at /dev/kit (dev builds only).

// Marks
export { default as Icon, resolveIcon } from "./Icon";
export { default as ChipIcon } from "./ChipIcon";
export { default as AppMark } from "./AppMark";
export { default as Status } from "./Status";
export { default as Health, healthTone } from "./Health";
export { default as Heart } from "./Heart";
export { default as Avatar, initials } from "./Avatar";
export { default as Tag } from "./Tag";

// Controls
export { default as Btn } from "./Btn";
export { default as IconBtn } from "./IconBtn";
export { default as Field } from "./Field";
export { default as Check } from "./Check";
export { default as Toggle } from "./Toggle";
export { default as Seg } from "./Seg";
export { default as Chips } from "./Chips";
export { default as FilterBar } from "./FilterBar";
export { default as SearchBox } from "./SearchBox";

// Catalog
export { default as Row, RowList } from "./Row";
export { default as Tile } from "./Tile";
export { default as ShowAll } from "./ShowAll";
export { default as Facts } from "./Facts";
export { default as Table } from "./Table";

// Overlays + notices (Provider / layer components are mounted once in App.jsx)
export { default as Popout } from "./Popout";
export { default as Confirm, ConfirmProvider, useConfirm } from "./Confirm";
export { default as Menu } from "./Menu";
export { default as TooltipLayer } from "./Tooltip";
export { PopProvider, usePop } from "./Pop";

// States
export { default as Loader } from "./Loader";
export { default as Skeleton } from "./Skeleton";
export { default as Empty } from "./Empty";
export { default as ErrorState } from "./ErrorState";

// Forms
export { default as Head } from "./Head";
export { default as Tabs, TabPanel } from "./Tabs";
export { default as Progress } from "./Progress";
export { default as BandForm, FormHead, FormFoot, scoreBands } from "./BandForm";

// Dashboard + progress layer
export { default as Dial, Ring } from "./Dial";
export { default as StatTile, StatTiles, Delta, Spark } from "./StatTile";
export { default as LoopRing, LoopCard, LoopSlot, loopLabel } from "./LoopRing";
export { default as NextStep } from "./NextStep";
