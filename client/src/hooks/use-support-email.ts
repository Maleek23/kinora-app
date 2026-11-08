import { useQuery } from "@tanstack/react-query";
import { DEFAULT_SUPPORT_EMAIL } from "@shared/site";

/**
 * The one support address, set on the server with SUPPORT_EMAIL. Falls back to
 * the placeholder while loading, offline, or on a static preview with no server.
 */
export function useSupportEmail(): string {
  const { data } = useQuery<{ supportEmail?: string }>({
    queryKey: ["/api/public-config"],
    queryFn: async () => {
      const r = await fetch("/api/public-config");
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    },
    staleTime: Infinity,
    retry: false,
  });
  return data?.supportEmail || DEFAULT_SUPPORT_EMAIL;
}
