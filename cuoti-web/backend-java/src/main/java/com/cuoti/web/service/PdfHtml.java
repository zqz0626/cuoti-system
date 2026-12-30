package com.cuoti.web.service;

import org.bson.Document;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * 数据导出包里组卷 PDF、报告 PDF 的 HTML 模板。
 * 逐字移植 Node lib/data-transfer.js 的 paperPdfHtml / reportPdfHtml，保证导出包里的 PDF 版式一致。
 */
public final class PdfHtml {

    private PdfHtml() {
    }

    public static String escapeHtml(Object value) {
        String text = value == null ? "" : String.valueOf(value);
        StringBuilder out = new StringBuilder(text.length() + 16);
        for (int index = 0; index < text.length(); index++) {
            char ch = text.charAt(index);
            switch (ch) {
                case '&' -> out.append("&amp;");
                case '<' -> out.append("&lt;");
                case '>' -> out.append("&gt;");
                case '"' -> out.append("&quot;");
                case '\'' -> out.append("&#39;");
                default -> out.append(ch);
            }
        }
        return out.toString();
    }

    public static String multiline(Object value) {
        return escapeHtml(value).replace("\n", "<br>");
    }

    private static String firstNonEmpty(Object... values) {
        for (Object value : values) {
            if (value == null) continue;
            String text = String.valueOf(value);
            if (!text.isEmpty()) return text;
        }
        return "";
    }

    /** 组卷 PDF 的 HTML（对应 Node paperPdfHtml(paper)）。 */
    public static String paperPdfHtml(Document paper) {
        List<Document> items = documents(paper == null ? null : paper.get("items"));
        StringBuilder questions = new StringBuilder();
        StringBuilder answers = new StringBuilder();
        for (int index = 0; index < items.size(); index++) {
            Document item = items.get(index);
            String topic = firstNonEmpty(text(item.get("topic")), "未分类");
            String point = text(item.get("point"));
            String student = text(item.get("student"));
            questions.append("<section class=\"item\">\n")
                    .append("    <div class=\"item-head\"><b>").append(index + 1).append(".</b> <span>")
                    .append(escapeHtml(topic));
            if (!point.isEmpty()) questions.append(" · ").append(escapeHtml(point));
            if (!student.isEmpty()) questions.append(" · ").append(escapeHtml(student));
            questions.append("</span></div>\n")
                    .append("    <div class=\"question\">")
                    .append(multiline(firstNonEmpty(text(item.get("question")), text(item.get("label")), "（题目内容见原卷）")))
                    .append("</div>\n")
                    .append("  </section>");
            answers.append("<section class=\"answer\">\n")
                    .append("    <div><b>").append(index + 1).append(".</b> ")
                    .append(multiline(firstNonEmpty(text(item.get("answer")), "（未录入答案）")))
                    .append("</div>\n")
                    .append("  </section>");
        }
        String title = firstNonEmpty(text(paper == null ? null : paper.get("title")), "错题重组卷");
        String student = text(paper == null ? null : paper.get("student"));
        String date = text(paper == null ? null : paper.get("date"));
        return "<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\"><style>\n"
                + "    body{font-family:\"Microsoft YaHei\",\"PingFang SC\",sans-serif;color:#222;line-height:1.65;padding:24px;font-size:14px}\n"
                + "    h1{font-size:22px;margin:0 0 6px} .meta{color:#666;font-size:12px;margin-bottom:18px}\n"
                + "    h2{font-size:16px;border-bottom:1px solid #ddd;padding-bottom:4px;margin:22px 0 12px}\n"
                + "    .item{padding:7px 0;break-inside:avoid} .item-head{font-size:12px;color:#666;margin-bottom:4px}\n"
                + "    .question{white-space:normal} .answer{padding:4px 0;font-size:12px} .answer b{color:#555}\n"
                + "    .footer{margin-top:24px;color:#888;font-size:11px;border-top:1px solid #eee;padding-top:8px}\n"
                + "  </style></head><body>\n"
                + "    <h1>" + escapeHtml(title) + "</h1>\n"
                + "    <div class=\"meta\">学生：" + escapeHtml(student) + " · 日期：" + escapeHtml(date)
                + " · 共 " + items.size() + " 题</div>\n"
                + "    <h2>题目</h2>" + questions + "\n"
                + "    <h2>参考答案</h2>" + answers + "\n"
                + "    <div class=\"footer\">由 cuoti-web 导出 · 仅 PDF 查看 · 请在系统外妥善保管</div>\n"
                + "  </body></html>";
    }

    /** 学习报告 PDF 的 HTML（对应 Node reportPdfHtml(doc)）。 */
    public static String reportPdfHtml(Document doc) {
        Document result = doc != null && doc.get("data") instanceof Document data ? data : new Document();
        Document period = firstDocument(result.get("period"), doc == null ? null : doc.get("period"));
        List<Object> metrics = list(result.get("metrics"));
        List<Object> findings = list(result.get("findings"));
        List<Object> suggestions = list(result.get("suggestions"));
        List<Object> nextSteps = list(result.get("next_steps"));
        List<Object> unclear = list(result.get("unclear"));

        String metricsHtml = "";
        if (!metrics.isEmpty()) {
            StringBuilder builder = new StringBuilder("<section><h2>关键指标</h2><div class=\"metrics\">");
            for (Object raw : metrics) {
                Document metric = raw instanceof Map<?, ?> map ? BsonValues.toDocument(toStringMap(map)) : null;
                String label = metric == null ? "" : text(metric.get("label"));
                Object value = metric == null ? raw : metric.get("value");
                builder.append("<div class=\"metric\"><span>").append(escapeHtml(label)).append("</span><b>")
                        .append(escapeHtml(value)).append("</b></div>");
            }
            builder.append("</div></section>");
            metricsHtml = builder.toString();
        }

        String findingsHtml = "";
        if (!findings.isEmpty()) {
            StringBuilder builder = new StringBuilder("<section><h2>主要发现</h2>");
            for (int index = 0; index < findings.size(); index++) {
                Object raw = findings.get(index);
                Document finding;
                if (raw instanceof Map<?, ?> map) {
                    finding = BsonValues.toDocument(toStringMap(map));
                } else {
                    finding = new Document("title", raw).append("detail", "").append("evidence", new ArrayList<>());
                }
                String detail = text(finding.get("detail"));
                List<Object> evidence = list(finding.get("evidence"));
                builder.append("<article class=\"finding\"><h3>").append(index + 1).append(". ")
                        .append(escapeHtml(text(finding.get("title")))).append("</h3>");
                if (!detail.isEmpty()) builder.append("<p>").append(multiline(detail)).append("</p>");
                if (!evidence.isEmpty()) {
                    builder.append("<ul>");
                    for (Object line : evidence) builder.append("<li>").append(escapeHtml(line)).append("</li>");
                    builder.append("</ul>");
                }
                builder.append("</article>");
            }
            builder.append("</section>");
            findingsHtml = builder.toString();
        }

        String advice = "";
        if (!suggestions.isEmpty() || !nextSteps.isEmpty()) {
            StringBuilder builder = new StringBuilder("<section><h2>建议与下一步</h2>\n    ");
            if (!suggestions.isEmpty()) {
                builder.append("<h3>建议</h3><ul>");
                for (Object line : suggestions) builder.append("<li>").append(escapeHtml(line)).append("</li>");
                builder.append("</ul>");
            }
            builder.append("\n    ");
            if (!nextSteps.isEmpty()) {
                builder.append("<h3>下一步</h3><ol>");
                for (Object line : nextSteps) builder.append("<li>").append(escapeHtml(line)).append("</li>");
                builder.append("</ol>");
            }
            builder.append("\n  </section>");
            advice = builder.toString();
        }

        String unclearHtml = "";
        if (!unclear.isEmpty()) {
            StringBuilder builder = new StringBuilder("<section><h2>不确定的点</h2><ul>");
            for (Object line : unclear) builder.append("<li>").append(escapeHtml(line)).append("</li>");
            builder.append("</ul></section>");
            unclearHtml = builder.toString();
        }

        String title = firstNonEmpty(text(result.get("title")), text(doc == null ? null : doc.get("title")), "学习报告");
        String student = text(doc == null ? null : doc.get("student"));
        String start = text(period.get("start"));
        String end = text(period.get("end"));
        String range = (!start.isEmpty() || !end.isEmpty()) ? " 至 " : "";
        String confidence = text(result.get("confidence"));
        String summary = text(result.get("summary"));
        return "<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\"><style>\n"
                + "    body{font-family:\"Microsoft YaHei\",\"PingFang SC\",sans-serif;color:#222;line-height:1.7;padding:24px;font-size:14px}\n"
                + "    h1{font-size:22px;margin:0 0 6px} .meta{color:#666;font-size:12px;margin-bottom:18px}\n"
                + "    h2{font-size:16px;border-bottom:1px solid #ddd;padding-bottom:4px;margin:22px 0 10px}\n"
                + "    h3{font-size:14px;margin:12px 0 4px} .overview{border-left:3px solid #c60;background:#fff8f1;padding:10px 12px}\n"
                + "    .metrics{display:grid;grid-template-columns:repeat(2,1fr);gap:8px} .metric{border:1px solid #eee;border-radius:6px;padding:8px 10px}\n"
                + "    .metric span{display:block;color:#777;font-size:11px} .metric b{display:block;font-size:15px;margin-top:3px}\n"
                + "    .finding{margin:10px 0;break-inside:avoid} .finding p{margin:3px 0}\n"
                + "    ul,ol{margin-top:4px;padding-left:22px} .footer{margin-top:24px;color:#888;font-size:11px;border-top:1px solid #eee;padding-top:8px}\n"
                + "  </style></head><body>\n"
                + "    <h1>" + escapeHtml(title) + "</h1>\n"
                + "    <div class=\"meta\">学生：" + escapeHtml(student) + " · 周期：" + escapeHtml(start) + range
                + escapeHtml(end) + (confidence.isEmpty() ? "" : " · 置信度：" + escapeHtml(confidence)) + "</div>\n"
                + "    " + (summary.isEmpty() ? "" : "<div class=\"overview\"><p>" + multiline(summary) + "</p></div>") + "\n"
                + "    " + metricsHtml + findingsHtml + advice + unclearHtml + "\n"
                + "    <div class=\"footer\">由 cuoti-web 导出 · 仅 PDF 查看 · 请在系统外妥善保管</div>\n"
                + "  </body></html>";
    }

    private static String text(Object value) {
        return value == null ? "" : String.valueOf(value);
    }

    private static List<Object> list(Object value) {
        List<Object> out = new ArrayList<>();
        if (value instanceof List<?> items) out.addAll(items);
        return out;
    }

    private static List<Document> documents(Object value) {
        List<Document> out = new ArrayList<>();
        if (value instanceof List<?> items) {
            for (Object item : items) {
                if (item instanceof Map<?, ?> map) out.add(BsonValues.toDocument(toStringMap(map)));
                else out.add(new Document());
            }
        }
        return out;
    }

    private static Document firstDocument(Object... values) {
        for (Object value : values) {
            if (value instanceof Map<?, ?> map) return BsonValues.toDocument(toStringMap(map));
            if (value != null) return new Document();
        }
        return new Document();
    }

    private static Map<String, Object> toStringMap(Map<?, ?> map) {
        Map<String, Object> out = new java.util.LinkedHashMap<>();
        for (Map.Entry<?, ?> entry : map.entrySet()) out.put(String.valueOf(entry.getKey()), entry.getValue());
        return out;
    }
}
