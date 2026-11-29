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

export function parseLocalizedNumber(raw: string): number {
  const cleaned = raw.replace(/\./g, "").replace(",", ".");
  return Number(cleaned);
}

export function buildFactMap(facts: ReportFacts, suppressed: boolean): Record<string, number> {
  if (suppressed) {
    return {
      "Limite de sigilo estatístico": MIN_STATISTICAL_CELL,
      "População (IBGE)": facts.population,
      "Janela analisada (meses)": facts.windowMonths,
      "Densidade média estadual (/mil hab.)": facts.stateAvgPerThousand,
      "Salário médio estadual (R$)": facts.stateAvgSalary,
    };
  }

  return {
    "Estabelecimentos ativos": facts.establishments,
    "Estabelecimentos por mil habitantes": facts.perThousand,
    "Densidade média na amostra estadual": facts.stateAvgPerThousand,
    "População estimada (IBGE)": facts.population,
    "Janela de análise (meses)": facts.windowMonths,
    "Aberturas em 12 meses": facts.openings12m,
    "Baixas em 12 meses": facts.closings12m,
    "Saldo líquido de estabelecimentos (12m)": Math.abs(facts.balance12m),
    "Empregos formais (RAIS)": facts.formalJobs,
    "Salário médio formal (R$)": facts.averageSalary,
    "Salário médio estadual do setor (R$)": facts.stateAvgSalary,
    "Saldo líquido de empregos CAGED (12m)": Math.abs(facts.cagedBalance12m),
  };
}

export function verifyNarrative(
  text: string,
  facts: ReportFacts,
  suppressed = facts.establishments < MIN_STATISTICAL_CELL,
): Omit<VerifiedNarrative, "text" | "paragraphs"> {
  const factMap = buildFactMap(facts, suppressed);
  const factEntries = Object.entries(factMap);

  // Extract numeric tokens (ignoring CNAE-like codes only if they aren't present; our narrative uses plain indicator numbers)
  const rawTokens = text.match(/\d[\d.,]*/g) ?? [];

  const verifiedNumbers: VerifiedNumberCheck[] = rawTokens.map((raw) => {
    const trimmed = raw.replace(/[.,]+$/, "");
    const normalized = parseLocalizedNumber(trimmed);
    const match = factEntries.find(([, val]) => Number.isFinite(normalized) && Math.abs(val - normalized) < 1e-6);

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

  // 1. Statistical disclosure control (< 5 establishments)
  if (facts.establishments < MIN_STATISTICAL_CELL) {
    const leaksExactCount = verifiedNumbers.some(
      (n) => n.normalized === facts.establishments && n.normalized < MIN_STATISTICAL_CELL,
    );
    semanticChecks.push({
      rule: "Sigilo estatístico (< 5 estabelecimentos)",
      passed: suppressed && !leaksExactCount,
      message:
        suppressed && !leaksExactCount
          ? `Célula abaixo de ${MIN_STATISTICAL_CELL} estabelecimentos suprimida corretamente.`
          : "Contagem sensível abaixo do limite de sigilo apareceu no texto.",
    });
  } else {
    semanticChecks.push({
      rule: "Sigilo estatístico (>= 5 estabelecimentos)",
      passed: true,
      message: `Célula agregada acima do limite mínimo de ${MIN_STATISTICAL_CELL} estabelecimentos.`,
    });
  }

  // 2. CNPJ balance direction coherence
  if (!suppressed) {
    const cnpjDirectionOk =
      (facts.balance12m < 0 && !/(saldo líquido positivo|expansão líquida|crescimento líquido)/.test(lower)) ||
      (facts.balance12m > 0 && !/(saldo líquido negativo|retração líquida|encolhimento líquido)/.test(lower)) ||
      facts.balance12m === 0;

    semanticChecks.push({
      rule: "Coerência direcional (CNPJ 12m)",
      passed: cnpjDirectionOk,
      message: cnpjDirectionOk
        ? "Conclusão sobre aberturas e baixas é coerente com o saldo calculado."
        : "Narrativa contradiz o sinal do saldo líquido de estabelecimentos.",
    });

    // 3. CAGED balance direction coherence
    const cagedDirectionOk =
      (facts.cagedBalance12m < 0 && !/(geração líquida positiva|saldo positivo no novo caged)/.test(lower)) ||
      (facts.cagedBalance12m > 0 && !/(fechamento líquido|saldo negativo no novo caged)/.test(lower)) ||
      facts.cagedBalance12m === 0;

    semanticChecks.push({
      rule: "Coerência direcional (Novo CAGED)",
      passed: cagedDirectionOk,
      message: cagedDirectionOk
        ? "Tendência de emprego formal alinha-se ao acumulado de 12 meses do CAGED."
        : "Narrativa contradiz o saldo acumulado do Novo CAGED.",
    });
  }

  // 4. Responsible language check (no unqualified "mercado saturado")
  const avoidsOverclaim = !/\bmercado saturado\b/.test(lower);
  semanticChecks.push({
    rule: "Prudência interpretativa",
    passed: avoidsOverclaim,
    message: avoidsOverclaim
      ? "Sem afirmações categóricas de saturação ou recomendação de investimento."
      : "Texto afirma saturação absoluta sem ressalvas sobre CNPJ ativo.",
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
  const suppressed = facts.establishments < MIN_STATISTICAL_CELL;

  if (suppressed) {
    const paragraphs = [
      `Em ${facts.city} (população estimada de ${formatNumber(facts.population)} habitantes), o recorte do setor de ${facts.sector.toLowerCase()} possui menos de ${MIN_STATISTICAL_CELL} estabelecimentos ativos na base agregada.`,
      `Por política de sigilo estatístico, contagens exatas de empresas, vínculos formais e remuneração são suprimidas para evitar identificação individual. Como referência estadual na amostra analisada nos últimos ${facts.windowMonths} meses, o setor apresenta densidade média de ${formatDecimal(facts.stateAvgPerThousand)} estabelecimentos por mil habitantes e salário médio de ${formatCurrency(facts.stateAvgSalary)}.`,
    ];
    const text = paragraphs.join(" ");
    const verification = verifyNarrative(text, facts, true);

    return {
      text,
      paragraphs,
      ...verification,
    };
  }

  const cnpjDirection =
    facts.balance12m > 0
      ? "saldo líquido positivo"
      : facts.balance12m < 0
        ? "saldo líquido negativo"
        : "saldo líquido estável";

  const densityComparison =
    facts.perThousand > facts.stateAvgPerThousand
      ? "acima da média estadual da amostra"
      : facts.perThousand < facts.stateAvgPerThousand
        ? "abaixo da média estadual da amostra"
        : "em linha com a média estadual da amostra";

  const cagedDirection =
    facts.cagedBalance12m > 0
      ? `saldo positivo no Novo CAGED de ${formatNumber(facts.cagedBalance12m)} vagas formais`
      : facts.cagedBalance12m < 0
        ? `saldo negativo no Novo CAGED de ${formatNumber(Math.abs(facts.cagedBalance12m))} vagas formais`
        : "saldo neutro no Novo CAGED";

  const salaryComparison =
    facts.averageSalary > facts.stateAvgSalary
      ? "acima da referência estadual"
      : facts.averageSalary < facts.stateAvgSalary
        ? "abaixo da referência estadual"
        : "igual à referência estadual";

  const paragraphs = [
    `Em ${facts.city} (população de ${formatNumber(facts.population)} habitantes), o setor de ${facts.sector.toLowerCase()} reúne ${formatNumber(facts.establishments)} estabelecimentos ativos na base utilizada, equivalentes a ${formatDecimal(facts.perThousand)} estabelecimentos por mil habitantes — patamar ${densityComparison} (${formatDecimal(facts.stateAvgPerThousand)} por mil habitantes).`,
    `Nos últimos ${facts.windowMonths} meses, o recorte registrou ${formatNumber(facts.openings12m)} aberturas e ${formatNumber(facts.closings12m)} baixas de CNPJs, resultando em ${cnpjDirection} de ${formatNumber(Math.abs(facts.balance12m))} unidades no período.`,
    `No mercado de trabalho formal, o setor soma ${formatNumber(facts.formalJobs)} vínculos ativos com salário médio de ${formatCurrency(facts.averageSalary)} (${salaryComparison} de ${formatCurrency(facts.stateAvgSalary)}), acumulando ${cagedDirection} nos últimos ${facts.windowMonths} meses.`,
  ];

  const text = paragraphs.join(" ");
  const verification = verifyNarrative(text, facts, false);

  return {
    text,
    paragraphs,
    ...verification,
  };
}
