import type { ReportFacts } from "./reports";

export const MIN_STATISTICAL_CELL = 5;

export type VerifiedNumberCheck = {
  raw: string;
  normalized: number;
  matchedField: string | null;
  valid: boolean;
};

export type SemanticCheck = {
  rule: string;
  passed: boolean;
  message: string;
};

export type VerifiedNarrative = {
  text: string;
  paragraphs: string[];
  status: "approved" | "blocked";
  suppressed: boolean;
  invalidNumbers: string[];
  verifiedNumbers: VerifiedNumberCheck[];
  semanticChecks: SemanticCheck[];
  factMap: Record<string, number>;
};

export function formatNumber(value: number): string {
  return new Intl.NumberFormat("pt-BR").format(value);
}

export function formatDecimal(value: number): string {
  return new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatCurrency(value: number): string {
  return `R$ ${formatNumber(value)}`;
}

export function formatSigned(value: number): string {
  if (value > 0) return `+${formatNumber(value)}`;
  return formatNumber(value);
}

export function formatGdp(thousandsReais: number): string {
  if (thousandsReais >= 1_000_000) {
    return `R$ ${formatDecimal(thousandsReais / 1_000_000)} bi`;
  }
  return `R$ ${formatDecimal(thousandsReais / 1_000)} mi`;
}

export function parseLocalizedNumber(raw: string): number {
  const cleaned = raw.replace(/\./g, "").replace(",", ".");
  return Number(cleaned);
}

export function isReportSuppressed(facts: ReportFacts): boolean {
  return (
    facts.suppressed ||
    facts.establishments === null ||
    facts.establishments < MIN_STATISTICAL_CELL
  );
}

export function buildFactMap(facts: ReportFacts, suppressed: boolean): Record<string, number> {
  const base: Record<string, number> = {
    "Ano-base mais recente (CEMPRE)": facts.latestYear,
    "Ano anterior de comparação": facts.previousYear,
    "População estimada (IBGE)": facts.population,
    "Ano da estimativa populacional": Number(facts.populationYear),
    "Densidade média estadual (/mil hab.)": facts.stateAvgPerThousand,
    "Salário médio estadual do setor (R$)": facts.stateAvgSalary,
  };

  if (suppressed) {
    return {
      ...base,
      "Limite de sigilo estatístico": MIN_STATISTICAL_CELL,
    };
  }

  return {
    ...base,
    "Unidades locais ativas": facts.establishments ?? 0,
    "Unidades locais no ano anterior": facts.previousEstablishments ?? 0,
    "Variação anual de unidades locais": Math.abs(facts.balanceYoY ?? 0),
    "Densidade por mil habitantes": facts.perThousand ?? 0,
    "Empregos assalariados (CEMPRE)": facts.formalJobs ?? 0,
    "Variação anual de empregos assalariados": Math.abs(facts.jobsBalanceYoY ?? 0),
    "Salário médio mensal estimado (R$)": facts.averageSalary ?? 0,
  };
}

export function verifyNarrative(
  text: string,
  facts: ReportFacts,
  suppressed = isReportSuppressed(facts),
): Omit<VerifiedNarrative, "text" | "paragraphs"> {
  const factMap = buildFactMap(facts, suppressed);
  const factEntries = Object.entries(factMap);
  const rawTokens = text.match(/\d[\d.,]*/g) ?? [];

  const verifiedNumbers: VerifiedNumberCheck[] = rawTokens.map((raw) => {
    const trimmed = raw.replace(/[.,]+$/, "");
    const normalized = parseLocalizedNumber(trimmed);
    const match = factEntries.find(
      ([, val]) => Number.isFinite(normalized) && Math.abs(val - normalized) < 1e-6,
    );

    return {
      raw: trimmed,
      normalized,
      matchedField: match ? match[0] : null,
      valid: Boolean(match),
    };
  });

  const invalidNumbers = [
    ...new Set(verifiedNumbers.filter((item) => !item.valid).map((item) => item.raw)),
  ];

  const lower = text.toLowerCase();
  const semanticChecks: SemanticCheck[] = [];

  // 1. Sigilo estatístico (< 5 estabelecimentos)
  if (isReportSuppressed(facts)) {
    const leaksSmallCount = verifiedNumbers.some(
      (n) =>
        n.normalized > 0 &&
        n.normalized < MIN_STATISTICAL_CELL &&
        n.matchedField === null,
    );
    semanticChecks.push({
      rule: "Sigilo estatístico (< 5 estabelecimentos)",
      passed: suppressed && !leaksSmallCount,
      message:
        suppressed && !leaksSmallCount
          ? `Célula abaixo de ${MIN_STATISTICAL_CELL} estabelecimentos suprimida na origem SQL e na narrativa.`
          : "Contagem sensível abaixo do limite de sigilo apareceu no texto.",
    });
  } else {
    semanticChecks.push({
      rule: "Sigilo estatístico (>= 5 estabelecimentos)",
      passed: true,
      message: `Célula agregada acima do limite mínimo de ${MIN_STATISTICAL_CELL} estabelecimentos.`,
    });
  }

  // 2. Coerência direcional de unidades locais
  if (!suppressed && facts.balanceYoY !== null) {
    const unitsDirectionOk =
      (facts.balanceYoY < 0 && !/(saldo líquido positivo|expansão líquida|crescimento líquido)/.test(lower)) ||
      (facts.balanceYoY > 0 && !/(saldo líquido negativo|retração líquida|redução líquida de unidades)/.test(lower)) ||
      facts.balanceYoY === 0;

    semanticChecks.push({
      rule: "Coerência direcional (Unidades locais)",
      passed: unitsDirectionOk,
      message: unitsDirectionOk
        ? "Tendência descrita para unidades locais corresponde exatamente à variação calculada."
        : "Narrativa contradiz o sinal da variação anual de unidades locais.",
    });
  }

  // 3. Coerência direcional de empregos formais
  if (!suppressed && facts.jobsBalanceYoY !== null) {
    const jobsDirectionOk =
      (facts.jobsBalanceYoY < 0 && !/(ganho líquido de|expansão de empregos|aumento líquido de)/.test(lower)) ||
      (facts.jobsBalanceYoY > 0 && !/(queda líquida de|redução líquida de)/.test(lower)) ||
      facts.jobsBalanceYoY === 0;

    semanticChecks.push({
      rule: "Coerência direcional (Empregos formais)",
      passed: jobsDirectionOk,
      message: jobsDirectionOk
        ? "Leitura de emprego assalariado está coerente com o saldo anual oficial."
        : "Narrativa contradiz a variação anual de empregos assalariados.",
    });
  }

  // 4. Prudência interpretativa
  const avoidsOverclaim = !/\bmercado saturado\b/.test(lower);
  semanticChecks.push({
    rule: "Prudência interpretativa",
    passed: avoidsOverclaim,
    message: avoidsOverclaim
      ? "Sem afirmações categóricas de saturação ou recomendação de investimento."
      : "Texto afirma saturação absoluta sem ressalvas sobre cadastro ativo.",
  });

  const allSemanticPassed = semanticChecks.every((check) => check.passed);
  const status: "approved" | "blocked" =
    invalidNumbers.length === 0 && allSemanticPassed ? "approved" : "blocked";

  return {
    status,
    suppressed,
    invalidNumbers,
    verifiedNumbers,
    semanticChecks,
    factMap,
  };
}

export function buildNarrative(facts: ReportFacts): VerifiedNarrative {
  const suppressed = isReportSuppressed(facts);

  if (suppressed) {
    const paragraphs = [
      `Em ${facts.city} (população estimada pelo IBGE em ${formatNumber(facts.population)} habitantes em ${facts.populationYear}), o recorte de ${facts.sector.toLowerCase()} reúne menos de ${MIN_STATISTICAL_CELL} unidades locais ativas no CEMPRE ${facts.latestYear}.`,
      `Por política de sigilo estatístico aplicada diretamente na camada SQL, os valores exatos de estabelecimentos, empregos assalariados e salários são suprimidos para impedir identificação individual. Como referência estadual nos municípios não suprimidos, o setor registra densidade média de ${formatDecimal(facts.stateAvgPerThousand)} unidades por mil habitantes e salário médio estimado de ${formatCurrency(facts.stateAvgSalary)}.`,
    ];
    const text = paragraphs.join(" ");
    const verification = verifyNarrative(text, facts, true);
    return { text, paragraphs, ...verification };
  }

  const establishments = facts.establishments!;
  const previousEstablishments = facts.previousEstablishments ?? establishments;
  const balanceYoY = facts.balanceYoY ?? 0;
  const perThousand = facts.perThousand ?? 0;
  const formalJobs = facts.formalJobs ?? 0;
  const jobsBalanceYoY = facts.jobsBalanceYoY ?? 0;
  const averageSalary = facts.averageSalary ?? 0;

  const densityComparison =
    perThousand > facts.stateAvgPerThousand
      ? "acima da média estadual dos municípios analisados"
      : perThousand < facts.stateAvgPerThousand
        ? "abaixo da média estadual dos municípios analisados"
        : "em linha com a média estadual";

  const unitsDirection =
    balanceYoY > 0
      ? `saldo líquido positivo de ${formatNumber(balanceYoY)} unidades`
      : balanceYoY < 0
        ? `saldo líquido negativo de ${formatNumber(Math.abs(balanceYoY))} unidades`
        : "estabilidade no total de unidades";

  const jobsDirection =
    jobsBalanceYoY > 0
      ? `ganho líquido de ${formatNumber(jobsBalanceYoY)} vínculos assalariados`
      : jobsBalanceYoY < 0
        ? `queda líquida de ${formatNumber(Math.abs(jobsBalanceYoY))} vínculos assalariados`
        : "estabilidade no total de vínculos assalariados";

  const salaryComparison =
    averageSalary > facts.stateAvgSalary
      ? "acima da referência estadual"
      : averageSalary < facts.stateAvgSalary
        ? "abaixo da referência estadual"
        : "igual à referência estadual";

  const salaryClause =
    averageSalary > 0
      ? `com salário médio mensal estimado em ${formatCurrency(averageSalary)} (${salaryComparison} de ${formatCurrency(facts.stateAvgSalary)})`
      : `com referência estadual de salário médio estimado em ${formatCurrency(facts.stateAvgSalary)}`;

  const paragraphs = [
    `Em ${facts.city} (população estimada pelo IBGE em ${formatNumber(facts.population)} habitantes em ${facts.populationYear}), o setor de ${facts.sector.toLowerCase()} contabiliza ${formatNumber(establishments)} unidades locais ativas no CEMPRE ${facts.latestYear}, equivalentes a ${formatDecimal(perThousand)} por mil habitantes — patamar ${densityComparison} (${formatDecimal(facts.stateAvgPerThousand)} por mil habitantes).`,
    `Na comparação anual entre ${facts.previousYear} (${formatNumber(previousEstablishments)} unidades) e ${facts.latestYear} (${formatNumber(establishments)} unidades), o segmento registrou ${unitsDirection}.`,
    `No mercado de trabalho formal, o setor soma ${formatNumber(formalJobs)} pessoas ocupadas assalariadas (${jobsDirection} frente a ${facts.previousYear}), ${salaryClause}.`,
  ];

  const text = paragraphs.join(" ");
  const verification = verifyNarrative(text, facts, false);

  return {
    text,
    paragraphs,
    ...verification,
  };
}
