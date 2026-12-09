import { Portal, useOverlayFocus } from "@/components/rv/ui";
import { useRef } from "react";
import { PortfolioStudio } from "@/components/rv/portfolio-studio/PortfolioStudio";
import type {
  CaseStudyBlock,
  CaseStudyDoc,
  DesignMedia,
  ShowcaseWorkItem,
} from "@/lib/store";

export function reorderCaseStudyBlocks(
  blocks: CaseStudyBlock[],
  fromIndex: number,
  toIndex: number,
): CaseStudyBlock[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= blocks.length ||
    toIndex >= blocks.length ||
    fromIndex === toIndex
  ) {
    return blocks;
  }
  const copy = [...blocks];
  const [moved] = copy.splice(fromIndex, 1);
  if (!moved) return blocks;
  copy.splice(toIndex, 0, moved);
  return copy;
}

export function insertCaseStudyBlockAt(
  blocks: CaseStudyBlock[],
  block: CaseStudyBlock,
  index: number,
): CaseStudyBlock[] {
  const safeIndex = Math.max(0, Math.min(blocks.length, index));
  const copy = [...blocks];
  copy.splice(safeIndex, 0, block);
  return copy;
}

export function CaseStudyBuilder({
  item,
  existingDoc,
  ownerName,
  onClose,
  onSave,
}: {
  item: ShowcaseWorkItem;
  existingDoc?: CaseStudyDoc | undefined;
  ownerName: string;
  onClose: () => void;
  onSave: (doc: CaseStudyDoc, updatedMedia: DesignMedia[]) => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useOverlayFocus(true, onClose, dialogRef);

  return (
    <Portal>
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={`Case study studio · ${item.title}`}
        onClick={onClose}
        className="fixed inset-0 z-[115] flex items-center justify-center bg-black/75 p-2 backdrop-blur-md sm:p-4"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="h-[95dvh] w-full max-w-[1440px] overflow-hidden rounded-2xl border border-border bg-background/98 p-3 shadow-2xl"
        >
          <PortfolioStudio
            projectContext={{
              item,
              existingDoc,
              ownerName,
              onSave,
              onClose,
            }}
          />
        </div>
      </div>
    </Portal>
  );
}
