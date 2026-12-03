"use client";

import { createContext, useCallback, useContext } from "react";
import { toAdminHref } from "@/lib/admin-routing";

const AdminSubdomainContext = createContext<boolean>(false);

export function AdminRoutingProvider({
  useSubdomain,
  children,
}: {
  useSubdomain: boolean;
  children: React.ReactNode;
}) {
  return (
    <AdminSubdomainContext.Provider value={useSubdomain}>
      {children}
    </AdminSubdomainContext.Provider>
  );
}

export function useIsAdminSubdomain(): boolean {
  return useContext(AdminSubdomainContext);
}

export function useAdminHref(): (path: string) => string {
  const useSubdomain = useContext(AdminSubdomainContext);
  return useCallback(
    (path: string) => toAdminHref(path, useSubdomain),
    [useSubdomain]
  );
}
