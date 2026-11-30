import { useCallback, useEffect, useState } from "react";

export type AppRoute =
  | { page: "home" }
  | { page: "report"; citySlug: string; sectorSlug: string }
  | { page: "compare"; ids: string[] }
  | { page: "opportunities" };

export function parseRoute(pathname: string, search: string): AppRoute {
  const cleanPath = pathname.replace(/\/+$/, "") || "/";
  const reportMatch = cleanPath.match(/^\/relatorio\/([^/]+)\/([^/]+)$/);
  if (reportMatch) {
    return {
      page: "report",
      citySlug: decodeURIComponent(reportMatch[1]),
      sectorSlug: decodeURIComponent(reportMatch[2]),
    };
  }

  if (cleanPath === "/comparar") {
    const params = new URLSearchParams(search);
    const ids = (params.get("ids") ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    return { page: "compare", ids };
  }

  if (cleanPath === "/oportunidades") {
    return { page: "opportunities" };
  }

  return { page: "home" };
}

export function buildReportPath(citySlug: string, sectorSlug: string): string {
  return `/relatorio/${encodeURIComponent(citySlug)}/${encodeURIComponent(sectorSlug)}`;
}

export function buildComparePath(ids: string[]): string {
  if (ids.length === 0) return "/comparar";
  return `/comparar?ids=${ids.map(encodeURIComponent).join(",")}`;
}

export function useRoute() {
  const [route, setRoute] = useState<AppRoute>(() =>
    parseRoute(window.location.pathname, window.location.search),
  );

  useEffect(() => {
    const handlePopState = () => {
      setRoute(parseRoute(window.location.pathname, window.location.search));
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const navigate = useCallback((path: string, options?: { replace?: boolean; scrollTop?: boolean }) => {
    const url = new URL(path, window.location.origin);
    if (options?.replace) {
      window.history.replaceState({}, "", url.pathname + url.search + url.hash);
    } else {
      window.history.pushState({}, "", url.pathname + url.search + url.hash);
    }
    setRoute(parseRoute(url.pathname, url.search));
    if (options?.scrollTop !== false) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, []);

  return { route, navigate };
}
