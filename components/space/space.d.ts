import type { SpaceData } from "@/lib/space-data";

export function startSpace(
  data: SpaceData,
  host: HTMLElement,
  opts: {
    menu: { label: string; note: string; go: () => void }[];
    flat: () => void;
    fail: (e: unknown) => void;
  }
): () => void;
