import { useCallback, useEffect, useMemo, useState } from "react";

/** JSON array of the project ids collapsed in the all-projects sidebar; "" is the unassigned group. */
export const collapsedProjectsStorageKey = "goodbuddy.sidebar-collapsed-projects.v1";

function readCollapsedProjectIds(): ReadonlySet<string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(collapsedProjectsStorageKey) ?? "[]");
    return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

/**
 * Which project groups the all-projects sidebar keeps collapsed, remembered
 * across restarts. Ids of projects that no longer exist are dropped once the
 * project list is known, so deleted projects leave nothing behind.
 */
export function useCollapsedProjectIds(
  projectIds: readonly string[],
): [ReadonlySet<string>, (projectId: string) => void] {
  const [stored, setStored] = useState(readCollapsedProjectIds);

  const projectIdsKey = projectIds.join("\n");
  const collapsed = useMemo(() => {
    // An empty list is a project list that has not loaded yet; pruning against it would forget everything.
    if (!projectIdsKey) return stored;
    const known = new Set(projectIdsKey.split("\n"));
    const kept = [...stored].filter((id) => id === "" || known.has(id));
    return kept.length === stored.size ? stored : new Set(kept);
  }, [stored, projectIdsKey]);

  useEffect(() => {
    try {
      if (collapsed.size) localStorage.setItem(collapsedProjectsStorageKey, JSON.stringify([...collapsed]));
      else localStorage.removeItem(collapsedProjectsStorageKey);
    } catch {
      // Collapsing still applies for this session.
    }
  }, [collapsed]);

  const toggle = useCallback((projectId: string) => {
    const next = new Set(collapsed);
    if (next.has(projectId)) next.delete(projectId);
    else next.add(projectId);
    setStored(next);
  }, [collapsed]);

  return [collapsed, toggle];
}
