import { browserFilePicker, type PickFile } from "./knowledge-bridge.js";

/**
 * A file dropped on the Career evidence card. The screens import through a command that carries no
 * file, so the card leaves the file here and the import takes it instead of opening the picker.
 */
export interface DroppedFile {
  /** Keeps the file for the next import, or forgets it with `null`. */
  readonly offer: (file: File | null) => void;
  /** Takes the kept file once; without one it opens the browser's picker. */
  readonly pickFile: PickFile;
}

export function createDroppedFile(picker: PickFile = browserFilePicker): DroppedFile {
  let offered: File | null = null;
  return {
    offer: (file) => {
      offered = file;
    },
    pickFile: (accept) => {
      const file = offered;
      offered = null;
      return file === null ? picker(accept) : Promise.resolve(file);
    },
  };
}

/** The page's one kept file: a person drops on one card at a time. */
export const droppedFile = createDroppedFile();
