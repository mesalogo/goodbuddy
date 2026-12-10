import { useEffect, useState } from "react";

/** "all" or "project"; absent (new installs and upgrades) means "all". */
const sidebarScopeStorageKey = "goodbuddy.sidebar-scope.v1";

function readAllProjectsView(): boolean {
  try {
    return localStorage.getItem(sidebarScopeStorageKey) !== "project";
  } catch {
    return true;
  }
}

/**
 * "all": the sidebar lists every project's conversations, grouped by project.
 * Remembered across restarts; deleting projects never changes it, and with one
 * project left the sidebar simply shows that project's list.
 */
export function useAllProjectsView(): [boolean, (value: boolean) => void] {
  const [allProjectsView, setAllProjectsView] = useState(readAllProjectsView);
  useEffect(() => {
    try {
      localStorage.setItem(sidebarScopeStorageKey, allProjectsView ? "all" : "project");
    } catch {
      // The choice still applies for this session.
    }
  }, [allProjectsView]);
  return [allProjectsView, setAllProjectsView];
}
