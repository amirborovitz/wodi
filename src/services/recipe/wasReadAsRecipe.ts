interface RecipeMovementPlace { readonly name?: string; readonly recipePath?: string }

/** Just what the question reads — any part shape, saved or fresh, fits. */
export interface ReadablePart {
  readonly recipe?: unknown;
  readonly movements?: readonly RecipeMovementPlace[];
  readonly sections?: readonly { readonly movements?: readonly RecipeMovementPlace[] }[];
}

/**
 * Was this part read as a recipe (every board since 2026-11-20)?
 *
 * Such a part has ANSWERED every question about its structure — its clock, its set count, its
 * format — and a missing answer means "the board has none". So nothing may read the board's words
 * to fill one in: that is the app overruling the AI. The words are read only for parts saved
 * before the recipe reader, which never answered.
 *
 * A part fresh from the reader carries its `recipe`; a saved one doesn't (the record keeps it —
 * services/loggedRecord), but every movement it saved still carries its place in the recipe.
 */
export function wasReadAsRecipe(part: ReadablePart | null | undefined): boolean {
  if (!part) return false;
  if (part.recipe) return true;
  const movements = part.sections?.length
    ? part.sections.flatMap((section) => section.movements ?? [])
    : part.movements ?? [];
  return movements.some((movement) => movement.recipePath != null);
}
