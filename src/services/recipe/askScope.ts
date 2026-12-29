import type { Ask, RecipeBlock } from './types';

/**
 * Where the blocks a question names sit in its part's recipe, as recipe paths ("" = the part's own
 * block, "1" = its second item, "1.0" = that block's first item). Undefined when the question
 * names no block, or names the part's own block — then it is about the movements it covers
 * wherever they are.
 */
export function askBlockPaths(root: RecipeBlock | undefined, ask: Ask): string[] | undefined {
  const ids = ask.blocks;
  if (!root || !ids || ids.length === 0) return undefined;
  const found: string[] = [];
  const walk = (block: RecipeBlock, path: string): void => {
    if (block.id != null && ids.includes(block.id)) found.push(path);
    block.items.forEach((item, i) => {
      if ('block' in item) walk(item.block, path === '' ? String(i) : `${path}.${i}`);
    });
  };
  walk(root, '');
  return found.length > 0 && !found.includes('') ? found : undefined;
}

/** A movement at `path` is part of the work in one of these blocks. */
export function isInsideBlocks(path: string | undefined, blockPaths: readonly string[]): boolean {
  if (path == null) return false;
  return blockPaths.some((b) => b === '' || path.startsWith(`${b}.`));
}
