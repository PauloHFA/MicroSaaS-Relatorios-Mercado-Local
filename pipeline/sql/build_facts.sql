-- Camada analítica determinística (DuckDB SQL) — Mercado Local
-- Princípio central: o SQL calcula todos os indicadores e aplica sigilo estatístico (< 5).
-- Nenhum dado pessoal de sócio ou trabalhador entra nesta camada.

CREATE OR REPLACE VIEW v_cempre_enriched AS
SELECT
    c.ibge_code,
    m.city,
    m.state,
    m.state_name,
    m.population,
    m.population_year,
    m.census_2022_population,
    m.gdp_thousands,
    m.gdp_year,
    c.cnae_code,
    c.cnae_label,
    c.cnae_official_name,
    c.sector,
    c.year,
    COALESCE(c.local_units, 0) AS local_units,
    COALESCE(c.salaried_jobs, 0) AS salaried_jobs,
    COALESCE(c.payroll_thousands, 0) AS payroll_thousands,
    c.ibge_suppressed,
    CASE
        WHEN COALESCE(c.salaried_jobs, 0) > 0 AND COALESCE(c.payroll_thousands, 0) > 0
        THEN CAST(ROUND((c.payroll_thousands * 1000.0) / (c.salaried_jobs * 13.0)) AS INTEGER)
        ELSE 0
    END AS estimated_avg_salary
FROM ibge_cempre c
INNER JOIN ibge_municipios m ON m.ibge_code = c.ibge_code;

CREATE OR REPLACE VIEW v_latest_and_prev AS
WITH years_meta AS (
    SELECT
        MAX(year) AS latest_year,
        MAX(year) - 1 AS prev_year
    FROM v_cempre_enriched
),
latest AS (
    SELECT e.*
    FROM v_cempre_enriched e
    CROSS JOIN years_meta y
    WHERE e.year = y.latest_year
),
prev AS (
    SELECT
        e.ibge_code,
        e.cnae_code,
        e.local_units AS prev_local_units,
        e.salaried_jobs AS prev_salaried_jobs,
        e.estimated_avg_salary AS prev_avg_salary
    FROM v_cempre_enriched e
    CROSS JOIN years_meta y
    WHERE e.year = y.prev_year
),
joined AS (
    SELECT
        l.ibge_code,
        l.city,
        l.state,
        l.state_name,
        l.population,
        l.population_year,
        l.census_2022_population,
        l.gdp_thousands,
        l.gdp_year,
        l.cnae_code,
        l.cnae_label,
        l.cnae_official_name,
        l.sector,
        l.year AS latest_year,
        l.year - 1 AS prev_year,
        l.local_units AS raw_establishments,
        COALESCE(p.prev_local_units, 0) AS raw_prev_establishments,
        l.salaried_jobs AS raw_formal_jobs,
        COALESCE(p.prev_salaried_jobs, 0) AS raw_prev_formal_jobs,
        l.estimated_avg_salary AS raw_average_salary,
        CASE
            WHEN l.local_units < 5 OR l.ibge_suppressed THEN TRUE
            ELSE FALSE
        END AS is_suppressed,
        CASE
            WHEN l.population > 0 THEN ROUND((l.local_units * 1000.0) / l.population, 2)
            ELSE 0.0
        END AS raw_per_thousand
    FROM latest l
    LEFT JOIN prev p
        ON p.ibge_code = l.ibge_code
       AND p.cnae_code = l.cnae_code
),
benchmarks AS (
    SELECT
        cnae_code,
        ROUND(AVG(raw_per_thousand) FILTER (WHERE NOT is_suppressed), 2) AS state_avg_per_thousand,
        CAST(ROUND(AVG(raw_average_salary) FILTER (WHERE NOT is_suppressed AND raw_average_salary > 0)) AS INTEGER) AS state_avg_salary
    FROM joined
    GROUP BY cnae_code
)
SELECT
    j.ibge_code,
    j.city,
    j.state,
    j.state_name,
    j.population,
    j.population_year,
    j.census_2022_population,
    j.gdp_thousands,
    j.gdp_year,
    j.cnae_code,
    j.cnae_label,
    j.cnae_official_name,
    j.sector,
    j.latest_year,
    j.prev_year,
    j.is_suppressed,
    -- Sigilo estatístico aplicado na origem SQL: células < 5 saem como NULL no JSON público
    CASE WHEN j.is_suppressed THEN NULL ELSE j.raw_establishments END AS establishments,
    CASE WHEN j.is_suppressed THEN NULL ELSE j.raw_prev_establishments END AS previous_establishments,
    CASE WHEN j.is_suppressed THEN NULL ELSE (j.raw_establishments - j.raw_prev_establishments) END AS balance_yoy,
    CASE WHEN j.is_suppressed THEN NULL ELSE j.raw_per_thousand END AS per_thousand,
    CASE WHEN j.is_suppressed THEN NULL ELSE j.raw_formal_jobs END AS formal_jobs,
    CASE WHEN j.is_suppressed THEN NULL ELSE (j.raw_formal_jobs - j.raw_prev_formal_jobs) END AS jobs_balance_yoy,
    CASE WHEN j.is_suppressed THEN NULL ELSE j.raw_average_salary END AS average_salary,
    COALESCE(b.state_avg_per_thousand, 0.0) AS state_avg_per_thousand,
    COALESCE(b.state_avg_salary, 0) AS state_avg_salary
FROM joined j
LEFT JOIN benchmarks b ON b.cnae_code = j.cnae_code
ORDER BY j.population DESC, j.sector ASC;

CREATE OR REPLACE VIEW v_annual_series AS
SELECT
    e.ibge_code,
    e.cnae_code,
    e.year AS ano,
    e.local_units AS unidades,
    e.salaried_jobs AS empregos,
    e.estimated_avg_salary AS salario_medio
FROM v_cempre_enriched e
INNER JOIN v_latest_and_prev lp
    ON lp.ibge_code = e.ibge_code
   AND lp.cnae_code = e.cnae_code
WHERE NOT lp.is_suppressed
ORDER BY e.ibge_code, e.cnae_code, e.year ASC;
