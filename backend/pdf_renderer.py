"""Gerador de PDF editorial binário no servidor usando ReportLab (Item 4).

Produz PDF A4 vetorial com suporte a marca branca, KPIs, narrativa verificada,
gráfico de barras vetorial (2022–2024), fontes datadas e sigilo estatístico (< 5).
"""

from __future__ import annotations

import io
from typing import Any

from reportlab.graphics.charts.barcharts import VerticalBarChart
from reportlab.graphics.shapes import Drawing, String
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from backend.verifier import MIN_STATISTICAL_CELL, is_suppressed


def _parse_hex_color(value: str, fallback: str = "#0f4c42") -> colors.Color:
    raw = (value or "").strip()
    if raw.startswith("#") and len(raw) in {4, 7}:
        try:
            return colors.HexColor(raw)
        except ValueError:
            pass
    return colors.HexColor(fallback)


def _fmt_int(value: int | None) -> str:
    if value is None:
        return "Suprimido"
    return f"{int(value):,}".replace(",", ".")


def _fmt_dec(value: float | None) -> str:
    if value is None:
        return "Suprimido"
    return f"{float(value):,.2f}".replace(",", "_").replace(".", ",").replace("_", ".")


def _build_bar_chart_drawing(
    title: str,
    categories: list[str],
    values: list[int],
    bar_color: colors.Color,
) -> Drawing:
    drawing = Drawing(240, 125)
    drawing.add(String(0, 112, title, fontName="Helvetica-Bold", fontSize=9, fillColor=colors.HexColor("#17312b")))

    chart = VerticalBarChart()
    chart.x = 34
    chart.y = 18
    chart.height = 82
    chart.width = 195
    chart.data = [values]
    chart.categoryAxis.categoryNames = categories
    chart.categoryAxis.labels.fontSize = 8
    chart.valueAxis.labels.fontSize = 7
    chart.valueAxis.valueMin = 0
    max_val = max(values) if values else 10
    chart.valueAxis.valueMax = max(10, int(max_val * 1.2))
    chart.bars[0].fillColor = bar_color
    chart.bars[0].strokeColor = bar_color
    drawing.add(chart)
    return drawing


def render_report_pdf(
    facts: dict[str, Any],
    narrative: dict[str, Any],
    office_name: str = "",
    subtitle: str = "",
    accent_color: str = "#0f4c42",
) -> bytes:
    """Renderiza e retorna os bytes de um PDF editorial A4 pronto para download."""
    buffer = io.BytesIO()
    accent = _parse_hex_color(accent_color)
    suppressed = is_suppressed(facts)

    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=18 * mm,
        rightMargin=18 * mm,
        topMargin=16 * mm,
        bottomMargin=16 * mm,
        title=f"{facts['sector']} em {facts['city']} - Mercado Local",
        author=office_name.strip() or "Mercado Local",
    )

    styles = getSampleStyleSheet()
    kicker_style = ParagraphStyle(
        "Kicker",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=8.5,
        textColor=accent,
        spaceAfter=4,
    )
    title_style = ParagraphStyle(
        "TitleCustom",
        parent=styles["Title"],
        fontName="Times-Bold",
        fontSize=22,
        leading=26,
        alignment=0,
        textColor=colors.HexColor("#17312b"),
        spaceAfter=4,
    )
    meta_style = ParagraphStyle(
        "Meta",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=9,
        textColor=colors.HexColor("#5b6d66"),
        spaceAfter=10,
    )
    body_style = ParagraphStyle(
        "BodyCustom",
        parent=styles["Normal"],
        fontName="Times-Roman",
        fontSize=11,
        leading=15.5,
        textColor=colors.HexColor("#243832"),
        spaceAfter=7,
    )
    small_style = ParagraphStyle(
        "SmallCustom",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=8,
        leading=11.5,
        textColor=colors.HexColor("#5b6d66"),
        spaceAfter=4,
    )
    heading_style = ParagraphStyle(
        "HeadingCustom",
        parent=styles["Heading3"],
        fontName="Helvetica-Bold",
        fontSize=10.5,
        textColor=colors.HexColor("#17312b"),
        spaceBefore=8,
        spaceAfter=5,
    )

    story: list[Any] = []

    # Cabeçalho Marca Branca opcional
    if office_name.strip():
        brand_tbl = Table(
            [[
                Paragraph(
                    f"<b>{office_name.strip()}</b><br/><font size='8' color='#5b6d66'>{subtitle.strip()}</font>",
                    styles["Normal"],
                )
            ]],
            colWidths=[174 * mm],
        )
        brand_tbl.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#f4f7f5")),
                    ("LINEBEFORE", (0, 0), (0, -1), 4, accent),
                    ("TOPPADDING", (0, 0), (-1, -1), 8),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
                    ("LEFTPADDING", (0, 0), (-1, -1), 10),
                ]
            )
        )
        story.append(brand_tbl)
        story.append(Spacer(1, 8))

    story.append(Paragraph(f"RELATÓRIO DE MERCADO LOCAL · {facts['cnae']}", kicker_style))
    story.append(Paragraph(f"{facts['sector']} em {facts['city']}", title_style))
    story.append(
        Paragraph(
            f"{facts['city']}, {facts['stateName']} · Cód. IBGE {facts['ibgeCode']} · "
            f"População ({facts['populationYear']}): {_fmt_int(facts['population'])} hab. · "
            f"Gerado em {facts['updatedAt']}",
            meta_style,
        )
    )

    # Tabela de 4 KPIs
    est_val = f"< {MIN_STATISTICAL_CELL} (sigilo)" if suppressed else _fmt_int(facts.get("establishments"))
    dens_val = "Suprimido" if suppressed else _fmt_dec(facts.get("perThousand"))
    jobs_val = "Suprimido" if suppressed else _fmt_int(facts.get("formalJobs"))
    sal_val = "Suprimido" if suppressed else (f"R$ {_fmt_int(facts.get('averageSalary'))}" if facts.get("averageSalary") else "N/D")

    kpi_table = Table(
        [
            [
                f"Unidades locais ({facts['latestYear']})",
                "Por mil hab.",
                "Assalariados",
                "Salário médio est.",
            ],
            [est_val, dens_val, jobs_val, sal_val],
        ],
        colWidths=[43.5 * mm] * 4,
    )
    kpi_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#edf6f2")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#4f635c")),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, 0), 8),
                ("FONTNAME", (0, 1), (-1, 1), "Times-Bold"),
                ("FONTSIZE", (0, 1), (-1, 1), 14),
                ("TEXTCOLOR", (0, 1), (-1, 1), colors.HexColor("#17312b")),
                ("BOX", (0, 0), (-1, -1), 0.7, colors.HexColor("#d2dfd9")),
                ("INNERGRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#e2ebe7")),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                ("LEFTPADDING", (0, 0), (-1, -1), 7),
            ]
        )
    )
    story.append(kpi_table)
    story.append(Spacer(1, 10))

    # Narrativa verificada
    status_label = (
        "AUDITORIA AUTOMÁTICA APROVADA"
        if narrative.get("status") == "approved"
        else "ATENÇÃO: PUBLICAÇÃO BLOQUEADA PELO VERIFICADOR"
    )
    story.append(Paragraph(f"VISÃO EXECUTIVA — {status_label}", heading_style))

    if narrative.get("status") == "blocked":
        story.append(
            Paragraph(
                "A narrativa foi bloqueada por inconsistência detectada pelo verificador numérico/semântico.",
                body_style,
            )
        )
    else:
        for para in narrative.get("paragraphs", [narrative.get("text", "")]):
            story.append(Paragraph(para, body_style))

    # Gráficos vetoriais (suprimidos quando célula < 5)
    annual = facts.get("annualSeries") or []
    if suppressed:
        story.append(Spacer(1, 6))
        story.append(
            Paragraph(
                f"<b>Sigilo estatístico aplicado:</b> este recorte possui menos de {MIN_STATISTICAL_CELL} "
                "unidades locais ativas; as séries históricas foram omitidas na origem SQL.",
                small_style,
            )
        )
    elif annual:
        story.append(Spacer(1, 8))
        years = [str(pt["ano"]) for pt in annual]
        jobs_vals = [int(pt["empregos"]) for pt in annual]
        units_vals = [int(pt["unidades"]) for pt in annual]

        chart_jobs = _build_bar_chart_drawing(
            "Empregos assalariados (IBGE CEMPRE)", years, jobs_vals, accent
        )
        chart_units = _build_bar_chart_drawing(
            "Unidades locais ativas (IBGE CEMPRE)", years, units_vals, colors.HexColor("#d69a62")
        )
        charts_tbl = Table([[chart_jobs, chart_units]], colWidths=[87 * mm, 87 * mm])
        story.append(charts_tbl)

    # Fontes e aviso legal
    story.append(Spacer(1, 10))
    story.append(Paragraph("Metodologia, fontes oficiais e aviso de responsabilidade", heading_style))
    for src in facts.get("sources", []):
        story.append(
            Paragraph(
                f"• <b>{src['name']}</b> — Referência: {src['referenceDate']} ({src['attribution']}).",
                small_style,
            )
        )

    story.append(
        Paragraph(
            f"Dados estritamente agregados por município e classe CNAE (LGPD, sem nomes de sócios, "
            f"com supressão para células &lt; {MIN_STATISTICAL_CELL}). O CEMPRE/IBGE não reflete a economia "
            "informal ou MEIs sem assalariados. Este relatório é informativo e não constitui consultoria de investimento.",
            small_style,
        )
    )

    if office_name.strip():
        story.append(
            Paragraph(
                f"<i>Preparado por {office_name.strip()} · Base metodológica Mercado Local</i>",
                small_style,
            )
        )

    doc.build(story)
    return buffer.getvalue()
