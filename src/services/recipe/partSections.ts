/**
 * How one part of a photographed board divides into its sections — asked of the AI as one plain
 * question, with the photo, and no definition: the board's own layout (bullets, gaps, columns)
 * says where one section ends, and the typed-out text loses that. The answer is line numbers
 * only, so the app never has to match the AI's words back to the part's.
 *
 * The sections reach the recipe as "Section 1:", "Section 2:"… headings over the part's own
 * lines, and the recipe says which section each piece is in (RecipeItem.section).
 *
 * The PHOTO is what makes this work: asked about the text alone, the AI could not find the parts
 * (live, 2026-12-26). Reading the board on the device (e.g. in the iPhone app) must never replace
 * sending the photo here.
 */

/** Opens the question. The corpus replay keys on what follows it. */
export const PART_SECTIONS_LEAD = 'Here is one part of this board, one line per number:';

export const PART_SECTIONS_SCHEMA = {
  name: 'part_sections',
  strict: true,
  schema: {
    type: 'object',
    properties: {
      sections: {
        type: 'array',
        items: {
          type: 'object',
          properties: { lines: { type: 'array', items: { type: 'integer' } } },
          required: ['lines'],
          additionalProperties: false,
        },
      },
    },
    required: ['sections'],
    additionalProperties: false,
  },
};

/** The question about one part: its lines, numbered from 1. */
export function partSectionsQuestion(lines: string[]): string {
  return `${PART_SECTIONS_LEAD}\n\n${lines.map((line, i) => `${i + 1}. ${line}`).join('\n')}\n\nSplit it into its sections.`;
}

/**
 * The part's text with its sections headed, from the AI's answer — or undefined when it saw one
 * section, or its answer doesn't account for every line exactly once, in order (then the part is
 * read as it was typed).
 */
export function sectionedPartText(lines: string[], answer: unknown): string | undefined {
  const sections = (answer as { sections?: Array<{ lines?: unknown }> } | null)?.sections;
  if (!Array.isArray(sections) || sections.length < 2) return undefined;
  const groups = sections.map((section) => section?.lines);
  const order = groups.flat();
  const inOrder = groups.every((group) => Array.isArray(group) && group.length > 0)
    && order.length === lines.length
    && order.every((n, i) => n === i + 1);
  if (!inOrder) return undefined;
  return (groups as number[][])
    .map((group, i) => `Section ${i + 1}:\n${group.map((n) => lines[n - 1]).join('\n')}`)
    .join('\n\n');
}
