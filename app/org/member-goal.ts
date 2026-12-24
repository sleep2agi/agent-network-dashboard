export type KeyResult = { id?: string; text: string; progress?: number | null };
type Patch = { period?: string | null; goal?: string | null; okrs?: KeyResult[] | null };

// Preserve omitted fields for partial updates. Blank KR rows are draft placeholders.
export function goalPatch(value: unknown): Patch | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { period, goal, okrs } = value as Patch;
  if (period === undefined && goal === undefined && okrs === undefined) return null;
  if (period != null && (typeof period !== 'string' || [...period.trim()].length > 32)) return null;
  if (goal != null && (typeof goal !== 'string' || [...goal.trim()].length > 200)) return null;
  const patch: Patch = { period, goal, okrs };
  if (okrs == null) return patch;
  if (!Array.isArray(okrs)) return null;
  patch.okrs = [];
  for (const kr of okrs) {
    if (typeof kr?.text !== 'string') return null;
    const text = kr.text.trim();
    if (!text) continue;
    const { id, progress } = kr;
    if (id !== undefined && typeof id !== 'string') return null;
    if (progress != null && (!Number.isInteger(progress) || progress < 0 || progress > 100)) return null;
    if ([...text].length > 200 || patch.okrs.length >= 8) return null;
    patch.okrs.push({ id, text, progress });
  }
  return patch;
}
