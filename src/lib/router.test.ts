import { describe, expect, it } from "vitest";
import { buildComparePath, buildReportPath, parseRoute } from "./router";

describe("Router (router.ts)", () => {
  it("reconhece a rota inicial e rotas desconhecidas com fallback seguro", () => {
    expect(parseRoute("/", "")).toEqual({ page: "home" });
    expect(parseRoute("/desconhecido", "")).toEqual({ page: "home" });
  });

  it("interpreta e constrói URLs de relatório", () => {
    const path = buildReportPath("campina-grande", "padarias");
    expect(path).toBe("/relatorio/campina-grande/padarias");
    expect(parseRoute(path, "")).toEqual({
      page: "report",
      citySlug: "campina-grande",
      sectorSlug: "padarias",
    });
  });

  it("interpreta e constrói URLs de comparação com múltiplos IDs", () => {
    const path = buildComparePath(["campina-grande-padarias", "joao-pessoa-padarias"]);
    expect(path).toBe("/comparar?ids=campina-grande-padarias,joao-pessoa-padarias");
    expect(parseRoute("/comparar", "?ids=campina-grande-padarias,joao-pessoa-padarias")).toEqual({
      page: "compare",
      ids: ["campina-grande-padarias", "joao-pessoa-padarias"],
    });
  });

  it("interpreta rota do radar de oportunidades", () => {
    expect(parseRoute("/oportunidades", "")).toEqual({ page: "opportunities" });
  });
});
