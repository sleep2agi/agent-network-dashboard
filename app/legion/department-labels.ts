type Department = { id: string; parentId: string | null; label: string; radius: number };

/** Keep the original disc budget. Only ambiguous siblings trade prefix for suffix. */
export function departmentLabels(departments: Department[]) {
  const labels = new Map<string, string>();
  const families = new Map<string | null, Department[]>();
  for (const dept of departments) {
    const siblings = families.get(dept.parentId) ?? [];
    siblings.push(dept);
    families.set(dept.parentId, siblings);
  }

  for (const family of families.values()) {
    const entries = family.map(({ id, label, radius }) => {
      const chars = Array.from(label.trim());
      const limit = radius >= 24 ? 4 : radius >= 12 ? 3 : 2;
      const prefix = chars.slice(0, limit).join('').trimEnd();
      return { id, chars, limit, prefix };
    });
    const groups = new Map<string, typeof entries>();
    for (const entry of entries) {
      labels.set(entry.id, entry.prefix);
      const group = groups.get(entry.prefix) ?? [];
      group.push(entry);
      groups.set(entry.prefix, group);
    }
    const used = new Set(groups.keys());
    // Skip a shared ending such as “组” or “ Team” before looking for a code.
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      let end = 0;
      while (group.every(({ chars }) => chars.length > end && chars.at(-1 - end) === group[0].chars.at(-1 - end))) end++;
      const stems = group.map(({ chars }) => chars.slice(0, chars.length - end));
      const counts = new Map<string, number>();
      for (const stem of stems) {
        for (let n = 1; n <= Math.min(4, stem.length); n++) {
          const tail = stem.slice(-n).join('');
          counts.set(tail, (counts.get(tail) ?? 0) + 1);
        }
      }
      for (const [i, { id, chars, limit }] of group.entries()) {
        if (chars.length <= limit) continue;
        const stem = stems[i];
        for (let n = 1; n <= Math.min(limit, stem.length); n++) {
          const tail = stem.slice(-n).join('');
          if (counts.get(tail) !== 1) continue;
          const candidate = chars.slice(0, limit - n).join('').trimEnd() + tail;
          if (used.has(candidate)) continue;
          used.add(candidate);
          labels.set(id, candidate);
          break;
        }
      }
    }
  }
  return labels;
}
