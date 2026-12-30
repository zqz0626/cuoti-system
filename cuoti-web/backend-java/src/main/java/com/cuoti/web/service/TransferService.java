package com.cuoti.web.service;

import com.cuoti.web.config.MongoService;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.Sorts;
import org.bson.Document;
import org.bson.types.Binary;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;

/**
 * 旧版数据导出/导入页的配套接口（Node lib/data-transfer.js 的部分迁移）：
 * - 只读 PDF 导出包（选组卷/选报告，无源数据）：buildPdfOnlyPackage；
 * - 学生画像分析导出包：buildProfileExportPackage（cuoti-profile-export v1）；
 * - 导出/导入历史：listExportHistory / listImportHistory；
 * - 导入 PDF 下载：getImportedFile。
 * 按学生导出完整资料包复用 DataExportService.buildExportPackage；导入（还原 ZIP）尚未迁移，仍由 Node 提供。
 */
@Service
public class TransferService {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final String NOTE = "选择学生导出的完整资料包包含 students.json、cards.json、papers.json、reports.json、"
            + "profile-analyses.json、documents.json 和 imported-files.json，可导入还原为独立副本；"
            + "只单独选择组卷或报告时仍只导出 PDF，只读查看，不包含可编辑源数据。";

    public record ImportedFile(byte[] bytes, String name) {
    }

    private final MongoService mongo;
    private final PdfService pdf;
    private final ExportFieldGroups exportFields;
    private final DataExportService exports;

    public TransferService(MongoService mongo, PdfService pdf, ExportFieldGroups exportFields, DataExportService exports) {
        this.mongo = mongo;
        this.pdf = pdf;
        this.exportFields = exportFields;
        this.exports = exports;
    }

    /** 只选择组卷/报告时的 PDF-only 导出包（与 Node buildExportPackage 无结构化数据时一致）。 */
    public DataExportService.ExportResult buildPdfOnlyPackage(String ownerId, List<String> paperIds,
                                                              List<String> reportIds, Map<String, Object> sourceAccount) {
        List<String> selectedPaperIds = stringArray(paperIds);
        List<String> selectedReportIds = stringArray(reportIds);
        if (selectedPaperIds.isEmpty() && selectedReportIds.isEmpty()) {
            throw new IllegalArgumentException("请至少选择一名学生、一道错题、一份组卷或一份报告");
        }
        List<Document> chosenPapers = new ArrayList<>();
        if (!selectedPaperIds.isEmpty()) {
            mongo.collection("papers").find(Filters.eq("ownerId", ownerId)).forEach(paper -> {
                if (selectedPaperIds.contains(BsonValues.idString(paper.get("_id")))) chosenPapers.add(paper);
            });
            if (chosenPapers.isEmpty()) {
                throw new IllegalArgumentException("所选数据不存在或不属于当前账号，请刷新页面后重试");
            }
        }
        List<Document> chosenReports = new ArrayList<>();
        if (!selectedReportIds.isEmpty()) {
            mongo.collection("documents").find(Filters.and(Filters.eq("ownerId", ownerId), Filters.eq("type", "学习报告")))
                    .forEach(doc -> {
                        if (selectedReportIds.contains(BsonValues.idString(doc.get("_id")))) chosenReports.add(doc);
                    });
            if (chosenReports.isEmpty()) {
                throw new IllegalArgumentException("所选数据不存在或不属于当前账号，请刷新页面后重试");
            }
            chosenReports.sort((a, b) -> Long.compare(
                    BsonValues.sortMillis(Values.truthy(a.get("updatedAt")) ? a.get("updatedAt") : a.get("createdAt")),
                    BsonValues.sortMillis(Values.truthy(b.get("updatedAt")) ? b.get("updatedAt") : b.get("createdAt"))));
        }

        List<Map<String, Object>> papersManifest = new ArrayList<>();
        List<Map<String, Object>> reportsManifest = new ArrayList<>();
        List<StoreZip.Entry> pdfEntries = new ArrayList<>();
        int pdfCount = 0;
        for (int index = 0; index < chosenPapers.size(); index++) {
            Document paper = chosenPapers.get(index);
            byte[] bytes = pdf.printPdf(PdfHtml.paperPdfHtml(paper));
            if (!isPdf(bytes)) throw new IllegalStateException("组卷 PDF 生成失败");
            String file = "papers/paper-" + (index + 1) + ".pdf";
            pdfEntries.add(new StoreZip.Entry(file, bytes));
            pdfCount++;
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("file", file);
            item.put("title", firstNonEmpty(paper.get("title"), "错题重组卷"));
            item.put("student", Values.text(paper.get("student")));
            item.put("date", jsDefault(paper.get("date"), ""));
            item.put("itemCount", paper.get("items") instanceof List<?> items ? items.size() : 0);
            item.put("studentExportId", "");
            item.put("studentExportIds", List.of());
            item.put("companion", false);
            item.put("recordExportId", "");
            item.put("viewOnly", true);
            papersManifest.add(item);
        }
        for (int index = 0; index < chosenReports.size(); index++) {
            Document doc = chosenReports.get(index);
            byte[] bytes = pdf.printPdf(PdfHtml.reportPdfHtml(doc));
            if (!isPdf(bytes)) throw new IllegalStateException("报告 PDF 生成失败");
            String file = "reports/report-" + (index + 1) + ".pdf";
            pdfEntries.add(new StoreZip.Entry(file, bytes));
            pdfCount++;
            Map<String, Object> data = doc.get("data") instanceof Map<?, ?> map ? toStringMap(map) : new LinkedHashMap<>();
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("file", file);
            item.put("title", firstNonEmpty(data.get("title"), doc.get("title"), "学习报告"));
            item.put("student", Values.text(doc.get("student")));
            item.put("studentExportId", "");
            item.put("studentExportIds", List.of());
            item.put("companion", false);
            item.put("recordExportId", "");
            item.put("period", jsDefault(Values.truthy(doc.get("period")) ? doc.get("period") : data.get("period"),
                    new LinkedHashMap<>()));
            item.put("createdAt", jsDefault(doc.get("createdAt"), ""));
            item.put("viewOnly", true);
            reportsManifest.add(item);
        }

        String exportedAt = BsonValues.nowIso();
        String exportId = "export_" + System.currentTimeMillis() + "_" + Ids.randomHex(5);
        Map<String, Object> counts = new LinkedHashMap<>();
        counts.put("students", 0);
        counts.put("cards", 0);
        counts.put("profiles", 0);
        counts.put("images", 0);
        counts.put("papers", papersManifest.size());
        counts.put("reports", reportsManifest.size());
        counts.put("pdfs", pdfCount);
        counts.put("paperRecords", 0);
        counts.put("reportRecords", 0);
        counts.put("paperPdfs", papersManifest.size());
        counts.put("reportPdfs", reportsManifest.size());
        counts.put("documents", 0);
        counts.put("importedFiles", 0);
        Map<String, Object> manifest = baseManifest(exportId, exportedAt, sourceAccount, counts);
        manifest.put("pdfOnly", true);
        manifest.put("papers", papersManifest);
        manifest.put("reports", reportsManifest);
        manifest.put("paperRecords", List.of());
        manifest.put("reportRecords", List.of());
        manifest.put("documents", List.of());
        manifest.put("importedFiles", List.of());
        manifest.put("profiles", List.of());

        List<StoreZip.Entry> entries = new ArrayList<>();
        entries.add(new StoreZip.Entry("manifest.json", prettyJson(manifest)));
        entries.addAll(pdfEntries);
        byte[] buffer = StoreZip.create(entries);
        logAudit("data_exported", sourceAccount, details(exportId, counts, List.of(), null));
        return new DataExportService.ExportResult(buffer, manifest);
    }

    /** 学生画像分析导出包（cuoti-profile-export v1，Node buildProfileExportPackage）。 */
    public DataExportService.ExportResult buildProfileExportPackage(String ownerId, List<String> profileIds,
                                                                    Map<String, Object> sourceAccount) {
        List<String> selected = stringArray(profileIds);
        if (selected.isEmpty()) throw new IllegalArgumentException("请至少选择一份学生画像分析");
        List<Document> docs = new ArrayList<>();
        mongo.collection("documents").find(Filters.and(Filters.eq("ownerId", ownerId),
                        Filters.eq("type", "学生画像分析"), Filters.in("_id", selected)))
                .sort(Sorts.descending("createdAt")).forEach(docs::add);
        if (docs.isEmpty()) {
            throw new IllegalArgumentException("所选学生画像分析不存在或不属于当前账号，请刷新页面后重试");
        }
        List<Map<String, Object>> exported = new ArrayList<>();
        List<Map<String, Object>> profilesManifest = new ArrayList<>();
        LinkedHashSet<String> studentNames = new LinkedHashSet<>();
        for (Document doc : docs) {
            Map<String, Object> copy = new LinkedHashMap<>();
            for (Map.Entry<String, Object> entry : doc.entrySet()) {
                if ("ownerId".equals(entry.getKey())) continue;
                copy.put(entry.getKey(), BsonValues.jsonSafe(entry.getValue()));
            }
            exported.add(copy);
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("title", firstNonEmpty(doc.get("title"), "学生画像分析"));
            item.put("student", Values.text(doc.get("student")));
            item.put("grade", Values.text(doc.get("grade")));
            item.put("createdAt", jsDefault(doc.get("createdAt"), ""));
            profilesManifest.add(item);
            String student = Values.text(doc.get("student")).trim();
            if (!student.isEmpty()) studentNames.add(student);
        }
        String exportedAt = BsonValues.nowIso();
        String exportId = "profile_export_" + System.currentTimeMillis() + "_" + Ids.randomHex(5);
        Map<String, Object> counts = new LinkedHashMap<>();
        counts.put("profiles", exported.size());
        Map<String, Object> manifest = new LinkedHashMap<>();
        manifest.put("format", "cuoti-profile-export");
        manifest.put("version", 1);
        manifest.put("exportId", exportId);
        manifest.put("exportedAt", exportedAt);
        manifest.put("counts", counts);
        manifest.put("profiles", profilesManifest);
        manifest.put("note", "ZIP 内的 profile-analyses.json 为学生画像分析的结构化数据，只包含当前账号所选记录。");
        List<String> readme = new ArrayList<>();
        readme.add("cuoti-web 学生画像分析导出");
        readme.add("导出时间：" + exportedAt);
        readme.add("共 " + exported.size() + " 份学生画像分析，数据在 profile-analyses.json 中。");
        readme.add("本包不包含账号密码、邮箱验证码、模型 API Key 或未选中的画像分析。");
        List<StoreZip.Entry> entries = new ArrayList<>();
        entries.add(new StoreZip.Entry("manifest.json", prettyJson(manifest)));
        entries.add(new StoreZip.Entry("README.txt", String.join("\n", readme).getBytes(StandardCharsets.UTF_8)));
        entries.add(new StoreZip.Entry("profile-analyses.json", prettyJson(exported)));
        byte[] buffer = StoreZip.create(entries);
        Map<String, Object> details = details(exportId, counts, new ArrayList<>(studentNames), "student_profile_analyses");
        logAudit("data_exported", sourceAccount, details);
        return new DataExportService.ExportResult(buffer, manifest);
    }

    public List<Map<String, Object>> listExportHistory(String ownerId) {
        List<Map<String, Object>> out = new ArrayList<>();
        mongo.collection("data_exports").find(Filters.eq("ownerId", String.valueOf(ownerId)))
                .sort(Sorts.descending("createdAt")).limit(100)
                .forEach(doc -> {
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("id", BsonValues.idString(doc.get("_id")));
                    item.put("exportId", Values.text(doc.get("exportId")));
                    item.put("fileName", Values.text(doc.get("fileName")));
                    item.put("kind", Values.textOr(doc.get("kind"), "data"));
                    item.put("counts", doc.get("counts") instanceof Map<?, ?> counts ? BsonValues.jsonSafe(counts) : new LinkedHashMap<>());
                    item.put("exportedAt", Values.text(doc.get("exportedAt")));
                    item.put("createdAt", BsonValues.jsonSafe(doc.get("createdAt")));
                    out.add(item);
                });
        return out;
    }

    public List<Map<String, Object>> listImportHistory(String ownerId) {
        List<Map<String, Object>> out = new ArrayList<>();
        mongo.collection("data_imports").find(Filters.eq("ownerId", String.valueOf(ownerId)))
                .sort(Sorts.descending("importedAt")).limit(100)
                .forEach(doc -> {
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("id", BsonValues.idString(doc.get("_id")));
                    item.put("exportId", Values.text(doc.get("exportId")));
                    item.put("fileName", Values.text(doc.get("fileName")));
                    item.put("importedAt", BsonValues.jsonSafe(doc.get("importedAt")));
                    item.put("exportedAt", Values.text(doc.get("exportedAt")));
                    if (doc.get("sourceAccount") instanceof Map<?, ?> account) {
                        Map<String, Object> source = new LinkedHashMap<>();
                        source.put("accountId", BsonValues.jsonSafe(account.get("accountId")));
                        source.put("displayName", Values.text(account.get("displayName")));
                        item.put("sourceAccount", source);
                    } else item.put("sourceAccount", null);
                    item.put("counts", doc.get("counts") instanceof Map<?, ?> counts ? BsonValues.jsonSafe(counts) : new LinkedHashMap<>());
                    item.put("renamedStudents", limitList(doc.get("renamedStudents"), 50));
                    item.put("skippedCards", limitList(doc.get("skippedCards"), 50));
                    out.add(item);
                });
        return out;
    }

    /** GET /api/imported-files/{id}：下载导入的 PDF 文件。 */
    public ImportedFile importedFile(String ownerId, String id) {
        Document doc = mongo.collection("imported_files").find(Filters.and(
                Filters.eq("ownerId", ownerId), Filters.eq("_id", String.valueOf(id)))).first();
        if (doc == null) return null;
        byte[] bytes = binaryBytes(doc.get("data"));
        if (bytes == null) return null;
        String name = Values.textOr(doc.get("name"), "imported.pdf")
                .replaceAll("[\\\\/:*?\"<>|\\r\\n]", "_");
        return new ImportedFile(bytes, name);
    }

    // ------------------------------------------------------------------ 辅助

    private Map<String, Object> baseManifest(String exportId, String exportedAt, Map<String, Object> sourceAccount,
                                             Map<String, Object> counts) {
        Map<String, Object> manifest = new LinkedHashMap<>();
        manifest.put("format", "cuoti-export");
        manifest.put("version", 2);
        manifest.put("exportId", exportId);
        manifest.put("exportedAt", exportedAt);
        Map<String, Object> account = new LinkedHashMap<>();
        account.put("accountId", sourceAccount == null ? null : BsonValues.jsonSafe(sourceAccount.get("accountId")));
        account.put("displayName", sourceAccount == null ? "" : Values.text(sourceAccount.get("displayName")));
        manifest.put("sourceAccount", account);
        manifest.put("counts", counts);
        manifest.put("selectedFields", exportFields.selectedFields());
        manifest.put("anonymous", false);
        Map<String, Object> privacy = new LinkedHashMap<>();
        for (String key : List.of("anonymizeName", "hideGrade", "hideGroup", "hideQuestion", "hideMyAnswer",
                "hideCorrectAnswer", "hideAnalysis", "hideImages", "hidePoint", "hideCause", "hideDifficulty", "hideDate")) {
            privacy.put(key, false);
        }
        manifest.put("privacy", privacy);
        manifest.put("warnings", List.of());
        manifest.put("note", NOTE);
        return manifest;
    }

    private static Map<String, Object> details(String exportId, Map<String, Object> counts,
                                               List<String> studentNames, String kind) {
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("exportId", exportId);
        if (kind != null) details.put("kind", kind);
        details.put("counts", counts);
        details.put("anonymous", false);
        details.put("studentNames", studentNames);
        return details;
    }

    private void logAudit(String event, Map<String, Object> sourceAccount, Map<String, Object> details) {
        try {
            Map<String, Object> audit = new LinkedHashMap<>();
            audit.put("event", event);
            audit.put("actorId", sourceAccount != null && sourceAccount.get("id") != null
                    ? Values.text(sourceAccount.get("id")) : "");
            audit.put("actorAccountId", sourceAccount == null ? null : BsonValues.jsonSafe(sourceAccount.get("accountId")));
            audit.put("actorDisplayName", sourceAccount == null ? "" : Values.text(sourceAccount.get("displayName")));
            audit.put("details", details);
            audit.put("at", new Date());
            mongo.collection("data_audit_log").insertOne(BsonValues.toDocument(audit));
        } catch (Exception ignored) {
        }
    }

    private static List<String> stringArray(List<String> value) {
        LinkedHashSet<String> out = new LinkedHashSet<>();
        if (value != null) for (String item : value) {
            String text = item == null ? "" : item.trim();
            if (!text.isEmpty()) out.add(text);
        }
        return new ArrayList<>(out);
    }

    private static Object limitList(Object value, int limit) {
        if (!(value instanceof List<?> list)) return new ArrayList<>();
        List<Object> out = new ArrayList<>();
        for (int index = 0; index < Math.min(limit, list.size()); index++) out.add(BsonValues.jsonSafe(list.get(index)));
        return out;
    }

    private static byte[] binaryBytes(Object data) {
        if (data instanceof Binary binary) return binary.getData();
        if (data instanceof byte[] bytes) return bytes;
        return null;
    }

    private static boolean isPdf(byte[] data) {
        return data != null && data.length >= 5 && data[0] == '%' && data[1] == 'P' && data[2] == 'D' && data[3] == 'F' && data[4] == '-';
    }

    private static String firstNonEmpty(Object... values) {
        for (Object value : values) if (Values.truthy(value)) return String.valueOf(value);
        return "";
    }

    private static Object jsDefault(Object value, Object fallback) {
        return Values.truthy(value) ? BsonValues.jsonSafe(value) : fallback;
    }

    private static Map<String, Object> toStringMap(Map<?, ?> map) {
        Map<String, Object> out = new LinkedHashMap<>();
        for (Map.Entry<?, ?> entry : map.entrySet()) out.put(String.valueOf(entry.getKey()), entry.getValue());
        return out;
    }

    private static byte[] prettyJson(Object value) {
        try {
            return MAPPER.writerWithDefaultPrettyPrinter().writeValueAsBytes(value);
        } catch (Exception error) {
            throw new IllegalStateException("生成导出 JSON 失败：" + error.getMessage(), error);
        }
    }
}
