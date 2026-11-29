import { describe, expect, it } from "vitest";
import { reports, slugify, type ReportFacts } from "./reports";
import { buildNarrative, MIN_STATISTICAL_CELL, verifyNarrative } from "./reportEngine";

describe("Dataset piloto (reports.ts)", () => {
  it("gera exatamente 30 relatórios com slugs normalizados sem acentos", () => {
    expect(reports).toHaveLength(30);
    for (const report of reports) {
      expect(report.id).toMatch(/^[a-z0-9-]+$/);
      expect(report.citySlug).toMatch(/^[a-z0-9-]+$/);
      expect(report.sectorSlug).toMatch(/^[a-z0-9-]+$/);
    }
    expect(slugify("João Pessoa — Farmácias & Salões")).toBe("joao-pessoa-farmacias-saloes");
  });

  it("respeita invariantes matemáticos de densidade, saldo CNPJ e série CAGED de 12 meses", () => {
    for (const report of reports) {
      expect(report.balance12m).toBe(report.openings12m - report.closings12m);
      expect(report.perThousand).toBe(
        Number(((report.establishments / report.population) * 1000).toFixed(2)),
      );
      expect(report.cagedTrend).toHaveLength(12);
      const cagedSum = report.cagedTrend.reduce((acc, item) => acc + item.saldo, 0);
      expect(report.cagedBalance12m).toBe(cagedSum);
      expect(report.sources.length).toBeGreaterThanOrEqual(3);
      for (const source of report.sources) {
        expect(source.referenceDate.length).toBeGreaterThan(0);
      }
    }
  });

  it("contém cenários reais tanto de expansão quanto de retração", () => {
    expect(reports.some((r) => r.balance12m > 0)).toBe(true);
    expect(reports.some((r) => r.balance12m < 0)).toBe(true);
    expect(reports.some((r) => r.cagedBalance12m > 0)).toBe(true);
    expect(reports.some((r) => r.cagedBalance12m < 0)).toBe(true);
  });
});

describe("Motor de narrativa e verificador automático (reportEngine.ts)", () => {
  it("aprova todos os 30 relatórios piloto sem nenhum número divergente", () => {
    for (const report of reports) {
      const result = buildNarrative(report);
      expect(result.status).toBe("approved");
      expect(result.invalidNumbers).toEqual([]);
      expect(result.verifiedNumbers.length).toBeGreaterThan(0);
      expect(result.semanticChecks.every((check) => check.passed)).toBe(true);
    }
  });

  it("bloqueia a publicação quando a narrativa contém um número inventado", () => {
    const sample = reports[0];
    const fabricatedText = `Em ${sample.city}, o setor cresceu 999 unidades com 7777 empresas ativas.`;
    const check = verifyNarrative(fabricatedText, sample, false);

    expect(check.status).toBe("blocked");
    expect(check.invalidNumbers).toContain("999");
    expect(check.invalidNumbers).toContain("7777");
  });

  it("bloqueia a publicação quando há contradição direcional em saldo negativo", () => {
    const negativeReport = reports.find((r) => r.balance12m < 0)!;
    const contradictoryText = `Em ${negativeReport.city}, foram ${negativeReport.openings12m} aberturas e ${negativeReport.closings12m} baixas, com saldo líquido positivo.`;
    const check = verifyNarrative(contradictoryText, negativeReport, false);

    expect(check.status).toBe("blocked");
    expect(check.semanticChecks.some((c) => !c.passed && c.rule.includes("CNPJ"))).toBe(true);
  });

  it("bloqueia a publicação quando afirma 'mercado saturado' sem ressalvas", () => {
    const sample = reports[0];
    const overclaimText = `Em ${sample.city}, há ${sample.establishments} estabelecimentos, indicando um mercado saturado.`;
    const check = verifyNarrative(overclaimText, sample, false);

    expect(check.status).toBe("blocked");
    expect(check.semanticChecks.some((c) => !c.passed && c.rule.includes("Prudência"))).toBe(true);
  });

  it("aplica sigilo estatístico quando há menos de 5 estabelecimentos e bloqueia vazamento", () => {
    const smallCellReport: ReportFacts = {
      ...reports[0],
      city: "Cabaceiras",
      citySlug: "cabaceiras",
      population: 5600,
      establishments: 3,
      perThousand: 0.54,
      openings12m: 1,
      closings12m: 0,
      balance12m: 1,
    };

    const safeResult = buildNarrative(smallCellReport);
    expect(safeResult.suppressed).toBe(true);
    expect(safeResult.status).toBe("approved");
    expect(safeResult.text).toContain(`menos de ${MIN_STATISTICAL_CELL}`);
    expect(safeResult.verifiedNumbers.some((n) => n.normalized === 3)).toBe(false);

    const leakyCheck = verifyNarrative(
      `Em Cabaceiras existem exatamente 3 estabelecimentos ativos.`,
      smallCellReport,
      true,
    );
    expect(leakyCheck.status).toBe("blocked");
  });
});
