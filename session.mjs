// What happens to one edit of a jam, on this PC or on a host. Returns the next jam, or nothing for a conflict.
export const wellFormed = ({ id, patch, expect } = {}) =>
  !!patch && !!expect && Object.keys(patch).length > 0 && typeof id === 'string' && /^[0-9a-f-]{36}$/.test(id)
export function applyEdit(jam, { id, patch, expect }, merged) {
  // All keys of one gesture change together. Tombstones protect deleted and re-created events.
  if (Object.keys(patch).some((k) => (jam.stamps[k] || '') !== expect[k])) return
  const state = merged(jam.state, patch)
  if (!state) return
  const stamps = { ...jam.stamps }
  for (const k in patch) stamps[k] = id
  return { state, stamps, rev: jam.rev + 1 }
}
