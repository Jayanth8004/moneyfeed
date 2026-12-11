export function compareTaxSourceSnapshots(current, baseline) {
  if (!baseline || typeof baseline !== "object" || !/^\d{4}-\d{2}-\d{2}$/.test(baseline.reviewedOn) ||
      !Array.isArray(baseline.sources) || !Array.isArray(current)) {
    throw new Error("reviewed baseline is malformed");
  }
  for (const list of [current, baseline.sources]) {
    if (list.some((entry) => !entry || typeof entry.id !== "string" || !entry.id ||
        typeof entry.url !== "string" || !entry.url.startsWith("https://") ||
        typeof entry.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(entry.sha256)) ||
        new Set(list.map((entry) => entry.id)).size !== list.length) {
      throw new Error("tax source inventory is malformed or duplicated");
    }
  }
  const saved = new Map(baseline.sources.map((entry) => [entry.id, entry]));
  const live = new Map(current.map((entry) => [entry.id, entry]));
  const changes = [];
  for (const entry of current) {
    const prior = saved.get(entry.id);
    if (!prior) changes.push({ id: entry.id, kind: "added", url: entry.url });
    else if (prior.url !== entry.url || prior.sha256 !== entry.sha256)
      changes.push({ id: entry.id, kind: "changed", url: entry.url });
  }
  for (const entry of baseline.sources) {
    if (!live.has(entry.id)) changes.push({ id: entry.id, kind: "removed", url: entry.url });
  }
  return changes;
}
