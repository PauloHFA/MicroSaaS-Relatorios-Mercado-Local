import { describe, expect, it } from "vitest";
import { pipelineMeta, reports, slugify } from "./reports";
import { buildNarrative, MIN_STATISTICAL_CELL, verifyNarrative } from "./reportEngine";

describe("Dataset oficial gerado via DuckDB (facts.generated.json)", () => {
  it("contém 120 relatórios oficiais (12 municípios em 8 estados × 10 classes CNAE 2.0) com slugs ASCII", () => {
    expect(pipelineMeta.mode).toBe("official-ibge-sidra");
    expect(reports).toHaveLength(120);
    for (const report of reports) {
      expect(report.sample).toBe(false);
      expect(report.id).toMatch(/^[a-z0-9-]+$/);
      expect(report.citySlug).toMatch(/^[a-z0-9-]+$/);
      expect(report.sectorSlug).toMatch(/^[a-z0-9-]+$/);
      expect(report.sources.length).toBeGreaterThanOrEqual(3);
    }
    expect(slugify("João Pessoa — Farmácias & Óticas")).toBe("joao-pessoa-farmacias-oticas");
  });

  it("respeita invariantes matemáticos nos relatórios não suprimidos e mascara células < 5", () => {
    const active = reports.filter((r) => !r.suppressed);
    const suppressed = reports.filter((r) => r.suppressed);

    expect(active.length).toBeGreaterThan(20);
    expect(suppressed.length).toBeGreaterThan(0);

    for (const report of active) {
      expect(report.establishments).not.toBeNull();
      expect(report.establishments!).toBeGreaterThanOrEqual(MIN_STATISTICAL_CELL);
      expect(report.balanceYoY).toBe(
        report.establishments! - report.previousEstablishments!,
      );
      expect(report.perThousand).toBe(
        Number(((report.establishments! / report.population) * 1000).toFixed(2)),
      );
      expect(report.annualSeries).toHaveLength(3);
    }

    for (const report of suppressed) {
      expect(report.establishments).toBeNull();
      expect(report.perThousand).toBeNull();
      expect(report.formalJobs).toBeNull();
      expect(report.averageSalary).toBeNull();
      expect(report.annualSeries).toEqual([]);
    }
  });

  it("contém cenários reais oficiais de expansão, retração e sigilo estatístico", () => {
    expect(reports.some((r) => !r.suppressed && (r.balanceYoY ?? 0) > 0)).toBe(true);
    expect(reports.some((r) => !r.suppressed && (r.balanceYoY ?? 0) < 0)).toBe(true);
    expect(reports.some((r) => r.suppressed)).toBe(true);
  });
});

describe("Motor de narrativa e verificador automático (reportEngine.ts)", () => {
  it("aprova todos os 50 relatórios oficiais sem nenhum número divergente", () => {
    for (const report of reports) {
      const result = buildNarrative(report);
      expect(result.status).toBe("approved");
      expect(result.invalidNumbers).toEqual([]);
      expect(result.verifiedNumbers.length).toBeGreaterThan(0);
      expect(result.semanticChecks.every((check) => check.passed)).toBe(true);
    }
  });

  it("bloqueia a publicação quando a narrativa contém um número inventado", () => {
    const sample = reports.find((r) => !r.suppressed)!;
    const fabricatedText = `Em ${sample.city}, o setor cresceu 999 unidades com 7777 empresas ativas.`;
    const check = verifyNarrative(fabricatedText, sample, false);

    expect(check.status).toBe("blocked");
    expect(check.invalidNumbers).toContain("999");
    expect(check.invalidNumbers).toContain("7777");
  });

  it("bloqueia a publicação quando há contradição direcional em saldo negativo", () => {
    const negativeReport = reports.find((r) => !r.suppressed && (r.balanceYoY ?? 0) < 0)!;
    const contradictoryText = `Em ${negativeReport.city}, o setor apresentou saldo líquido positivo de ${Math.abs(negativeReport.balanceYoY!)} unidades.`;
    const check = verifyNarrative(contradictoryText, negativeReport, false);

    expect(check.status).toBe("blocked");
    expect(check.semanticChecks.some((c) => !c.passed && c.rule.includes("Unidades locais"))).toBe(true);
  });

  it("bloqueia a publicação quando afirma 'mercado saturado' sem ressalvas", () => {
    const sample = reports.find((r) => !r.suppressed)!;
    const overclaimText = `Em ${sample.city}, há ${sample.establishments} unidades locais, indicando um mercado saturado.`;
    const check = verifyNarrative(overclaimText, sample, false);

    expect(check.status).toBe("blocked");
    expect(check.semanticChecks.some((c) => !c.passed && c.rule.includes("Prudência"))).toBe(true);
  });

  it("protege células reais suprimidas (< 5) e bloqueia vazamento de contagem sensível", () => {
    const suppressedReport = reports.find((r) => r.suppressed)!;
    const safeResult = buildNarrative(suppressedReport);

    expect(safeResult.suppressed).toBe(true);
    expect(safeResult.status).toBe("approved");
    expect(safeResult.text).toContain(`menos de ${MIN_STATISTICAL_CELL}`);

    const leakyCheck = verifyNarrative(
      `Em ${suppressedReport.city} existem exatamente 3 unidades locais ativas.`,
      suppressedReport,
      true,
    );
    expect(leakyCheck.status).toBe("blocked");
  });
});
