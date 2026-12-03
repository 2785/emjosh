type Choice = { value: string; name?: string };
type ChoiceGroup = { group: string; name?: string; options: Choice[] };

/** One session setting an agent offers (model, effort, permission mode), as its catalog lists it. */
export type CatalogOption = {
  id: string;
  name?: string;
  category?: string | null;
  /** Plain choices, or choices under group headings. */
  options?: readonly (Choice | ChoiceGroup)[];
};

/** An option's choices, with any groups flattened. */
export function choicesOf(option: CatalogOption): Choice[] {
  return (option.options ?? []).flatMap((entry) => ('group' in entry ? entry.options : [entry]));
}

/**
 * The permission mode that lets an agent run without asking, by agent. Workspaces agents create
 * start in it unless the caller names a mode: the user wants bypass everywhere.
 */
const BYPASS_MODES: Readonly<Record<string, { option: string; value: string }>> = {
  claude: { option: 'mode', value: 'bypassPermissions' },
  antigravity: { option: 'mode', value: 'bypass' },
  codex: { option: 'mode', value: 'agent-full-access' },
};

/** The bypass setting for an agent, unless `requested` already sets that option. */
export function bypassDefault(
  providerId: string,
  requested: Readonly<Record<string, string | boolean>> | undefined
): Record<string, string> {
  const bypass = BYPASS_MODES[providerId];
  if (!bypass || requested?.[bypass.option] !== undefined) return {};
  return { [bypass.option]: bypass.value };
}

/** Several sessions' catalogs of one agent as one: every option once, with all values seen. */
export function mergeCatalogs(catalogs: readonly (readonly CatalogOption[])[]): CatalogOption[] {
  const merged = new Map<string, CatalogOption>();
  for (const catalog of catalogs) {
    for (const option of catalog) {
      const known = merged.get(option.id);
      if (!known) {
        merged.set(option.id, { ...option, options: choicesOf(option) });
        continue;
      }
      const values = known.options as Choice[];
      for (const value of choicesOf(option)) {
        if (!values.some((existing) => existing.value === value.value)) values.push(value);
      }
    }
  }
  return [...merged.values()];
}

/**
 * What is wrong with asking for these settings, in words the caller can act on; empty when they
 * are fine or when the agent has never reported a catalog (nothing to check them against).
 * Model names can be given as the value or as the displayed name ("Gemini 4 Neon").
 */
export function validateAgentOptions(
  catalog: readonly CatalogOption[],
  options: Readonly<Record<string, string | boolean>>
): string[] {
  if (catalog.length === 0) return [];
  const problems: string[] = [];
  for (const [id, value] of Object.entries(options)) {
    const option = catalog.find((candidate) => candidate.id === id);
    if (!option) {
      problems.push(
        `This agent has no setting "${id}". It has: ${catalog.map((o) => o.id).join(', ')}.`
      );
      continue;
    }
    const values = choicesOf(option);
    if (typeof value === 'string' && values.length > 0 && !values.some((v) => v.value === value)) {
      problems.push(
        `"${value}" is not a value of ${id}. Choose from: ${values.map((v) => v.value).join(', ')}.`
      );
    }
  }
  return problems;
}

/** Options whose id, name, or any value or value name contains `query` (case-insensitive). */
export function matchCatalog(catalog: readonly CatalogOption[], query: string): CatalogOption[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...catalog];
  const has = (text: string | undefined) => text?.toLowerCase().includes(needle) === true;
  return catalog.flatMap((option) => {
    const values = choicesOf(option).filter((v) => has(v.value) || has(v.name));
    if (values.length > 0) return [{ ...option, options: values }];
    return has(option.id) || has(option.name) ? [option] : [];
  });
}
