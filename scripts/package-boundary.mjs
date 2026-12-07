const PI_HOST_PACKAGES = new Set([
  "@earendil-works/pi-coding-agent",
  "@earendil-works/pi-tui",
]);

export const corePromptFiles = {
  structure: "prompts/structure.md",
  polish: "prompts/polish.md",
  crossLingualStructure: "prompts/structure-cross-lingual.md",
  crossLingualPolish: "prompts/polish-cross-lingual.md",
};

export function isPiHostPackage(name) {
  return PI_HOST_PACKAGES.has(name);
}
