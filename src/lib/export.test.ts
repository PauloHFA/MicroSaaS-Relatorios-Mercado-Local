import { describe, expect, it } from "vitest";
import { reports } from "../data/reports";
import { buildReportCsv, buildReportJson } from "./export";
import { EMPTY_ACCOUNT, hasFullReportAccess } from "./entitlements";

describe("Exportação CSV/JSON e camada freemium (Fase 4)", () => {
  it("gera CSV compatível com Excel PT-BR (UTF-8 BOM + ponto e vírgula) e respeita sigilo < 5", () => {
    const active = reports.find((r) => r.id === "campina-grande-padarias")!;
    const csvActive = buildReportCsv(active);
    expect(csvActive.startsWith("\ufeff")).toBe(true);
    expect(csvActive).toContain("Campina Grande - PB");
    expect(csvActive).toContain("Serie anual;Unidades locais (2024)");

    const suppressed = reports.find((r) => r.suppressed)!;
    const csvSuppressed = buildReportCsv(suppressed);
    expect(csvSuppressed).toContain("< 5 (suprimido)");
    expect(csvSuppressed).not.toContain("Serie anual;");

    const jsonText = buildReportJson(active);
    expect(JSON.parse(jsonText).id).toBe("campina-grande-padarias");
  });

  it("aplica corretamente regras freemium, desbloqueio avulso e assinatura", () => {
    expect(hasFullReportAccess(EMPTY_ACCOUNT, "campina-grande-padarias")).toBe(true);
    expect(hasFullReportAccess(EMPTY_ACCOUNT, "joao-pessoa-academias")).toBe(false);

    const withSingleUnlock = {
      ...EMPTY_ACCOUNT,
      unlockedReportIds: ["joao-pessoa-academias"],
    };
    expect(hasFullReportAccess(withSingleUnlock, "joao-pessoa-academias")).toBe(true);
    expect(hasFullReportAccess(withSingleUnlock, "patos-farmacias")).toBe(false);

    const subscriber = {
      ...EMPTY_ACCOUNT,
      planTier: "marca-branca" as const,
    };
    expect(hasFullReportAccess(subscriber, "patos-farmacias")).toBe(true);
  });
});
