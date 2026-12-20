import { readFileSync } from "node:fs";

export interface Prompts {
  structure: string;
  polish: string;
  crossLingualStructure?: string;
  crossLingualPolish?: string;
}

/** Works from both src/ and the published dist/ directory. */
export function loadPrompts(): Required<Prompts> {
  return {
    structure: readPrompt("structure.md"),
    polish: readPrompt("polish.md"),
    ...loadCrossLingualPrompts(),
  };
}

export function loadCrossLingualPrompts(overrides?: Prompts) {
  return {
    crossLingualStructure: overrides?.crossLingualStructure ?? readPrompt("structure-cross-lingual.md"),
    crossLingualPolish: overrides?.crossLingualPolish ?? readPrompt("polish-cross-lingual.md"),
  };
}

function readPrompt(file: string): string {
  return readFileSync(new URL(`../prompts/${file}`, import.meta.url), "utf8");
}
