package com.cuoti.web.service;

import com.cuoti.web.config.MongoService;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mongodb.client.model.Filters;
import org.bson.Document;
import org.bson.types.Binary;
import org.springframework.stereotype.Service;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Predicate;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * 数据导入/还原（Node lib/data-transfer.js 的 importExportPackage / previewImportPackage /
 * transferExportToAccount 与 server.js 的导入预览临时缓存）。
 * - 预览：解析导出包，返回学生/题卡/组卷/报告/文档/导入文件/PDF 清单，不写库；
 *   待导入文件保存在内存（30 分钟 TTL、按 owner 绑定），供确认导入使用。
 * - 还原：按选择（studentIds/cardIds/paperIds/reportIds/documentIds/importedFileIds/pdfFiles）导入，
 *   学生重名自动改名并深层替换姓名；题卡/组卷/报告/文档/导入文件都生成新 _id 并记录 importedFrom；
 *   同一 exportId 不允许重复导入同一账号；写入 data_imports 与 data_audit_log。
 * - 直接复制：超级管理员把所选数据导出后导入目标已启用账号（数据导出选择范围限制同后台导出）。
 */
@Service
public class TransferImportService {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final long PENDING_TTL_MS = 30 * 60 * 1000L;
    private static final String[] SELECTION_KEYS = {"studentIds", "cardIds", "paperIds", "reportIds", "documentIds",
            "importedFileIds", "pdfFiles"};
    private static final Pattern CARD_QUESTION = Pattern.compile(
            "(?:^|\\n)##\\s*(?:原题|题目)[^\\n]*\\n+([\\s\\S]*?)(?=\\n\\s*\\*\\*|\\n##\\s|$)");
    private static final Pattern CARD_BODY_QUOTE = Pattern.compile("^>\\s*[^\\n]*\\n+");
    private static final Pattern CARD_HEADING = Pattern.compile("(?m)^\\s{0,3}#{1,6}\\s*");
    private static final Pattern CARD_EMPHASIS = Pattern.compile("\\*\\*|__|`");
    private static final Pattern CARD_IMAGE = Pattern.compile("!\\[[^\\]]*\\]\\([^)]*\\)");
    private static final Pattern CARD_LINK = Pattern.compile("\\[([^\\]]*)\\]\\([^)]*\\)");
    private static final Pattern WHITESPACE = Pattern.compile("\\s+");

    private final MongoService mongo;
    private final DataExportService exports;
    private final ConcurrentHashMap<String, PendingImport> pendingImports = new ConcurrentHashMap<>();

    public record PendingImport(String ownerId, byte[] buffer, long createdAt) {
    }

    private record PdfEntry(String kind, byte[] data, Map<String, Object> meta) {
    }

    public TransferImportService(MongoService mongo, DataExportService exports) {
        this.mongo = mongo;
        this.exports = exports;
    }

    // ================= 预览临时缓存 =================

    public String savePendingImport(String ownerId, byte[] buffer) {
        cleanupPendingImports();
        String token = UUID.randomUUID().toString();
        pendingImports.put(token, new PendingImport(String.valueOf(ownerId), buffer.clone(), System.currentTimeMillis()));
        return token;
    }

    public byte[] getPendingImport(String ownerId, String token) {
        cleanupPendingImports();
        PendingImport item = pendingImports.get(token == null ? "" : token);
        if (item == null || !item.ownerId().equals(String.valueOf(ownerId))) return null;
        return item.buffer();
    }

    public void removePendingImport(String token) {
        pendingImports.remove(token == null ? "" : token);
    }

    private void cleanupPendingImports() {
        long now = System.currentTimeMillis();
        pendingImports.entrySet().removeIf(entry -> entry.getValue() == null
                || now - entry.getValue().createdAt() > PENDING_TTL_MS);
    }

    // ================= 预览 =================

    public Map<String, Object> previewImportPackage(byte[] buffer) {
        Map<String, byte[]> zip = readZip(buffer);
        Map<String, Object> manifest = readManifest(zip);
        List<Object> rawStudents = readJsonList(zip, "students.json");
        List<Object> rawCards = readJsonList(zip, "cards.json");
        List<Object> rawProfiles = readJsonList(zip, "profile-analyses.json");
        List<Object> rawPapers = readJsonList(zip, "papers.json");
        List<Object> rawReports = readJsonList(zip, "reports.json");
        List<Object> rawDocuments = readJsonList(zip, "documents.json");
        List<Object> rawImportedFiles = readJsonList(zip, "imported-files.json");

        Map<String, String> studentGroupIdByExportId = new LinkedHashMap<>();
        List<String> studentIds = new ArrayList<>();
        for (int index = 0; index < rawStudents.size(); index++) {
            Map<String, Object> raw = asMap(rawStudents.get(index));
            String id = importGroupId(rawStudents.get(index), index, "student");
            if (raw != null && truthy(raw.get("exportId"))) studentGroupIdByExportId.put(str(raw.get("exportId")), id);
            studentIds.add(id);
        }
        java.util.function.Function<Object, List<String>> groupIdsForExportIds = value -> {
            List<String> list = new ArrayList<>();
            if (value instanceof List<?> rawList) {
                for (Object item : rawList) list.add(str(item));
            } else if (truthy(value)) {
                list.add(str(value));
            }
            LinkedHashSet<String> out = new LinkedHashSet<>();
            for (String id : list) {
                String mapped = studentGroupIdByExportId.containsKey(id) ? studentGroupIdByExportId.get(id) : id;
                if (!mapped.isEmpty()) out.add(mapped);
            }
            return new ArrayList<>(out);
        };

        List<Map<String, Object>> baseCards = new ArrayList<>();
        for (int index = 0; index < rawCards.size(); index++) {
            Map<String, Object> raw = asMap(rawCards.get(index));
            Map<String, Object> meta = raw == null ? null : asMap(raw.get("meta"));
            String studentId = "";
            if (raw != null && truthy(raw.get("studentExportId"))) {
                String linked = str(raw.get("studentExportId"));
                studentId = studentGroupIdByExportId.containsKey(linked) ? studentGroupIdByExportId.get(linked) : linked;
            }
            Map<String, Object> card = new LinkedHashMap<>();
            card.put("id", importGroupId(rawCards.get(index), index, "card"));
            card.put("studentId", studentId);
            card.put("student", raw == null ? "" : str(raw.get("student")));
            card.put("grade", raw == null ? "" : (truthy(raw.get("grade")) ? str(raw.get("grade"))
                    : (meta != null && truthy(meta.get("grade")) ? str(meta.get("grade")) : "")));
            card.put("type", raw != null && "similar".equals(str(raw.get("type"))) ? "similar" : "wrong");
            card.put("date", raw == null ? "" : str(raw.get("date")));
            card.put("topic", raw == null ? "" : str(raw.get("topic")));
            card.put("point", raw == null ? "" : str(raw.get("point")));
            card.put("cause", raw == null ? "" : str(raw.get("cause")));
            card.put("difficulty", raw == null ? "" : str(raw.get("difficulty")));
            card.put("status", raw == null ? "" : str(raw.get("status")));
            card.put("preview", importCardPreviewText(raw));
            // 导入预览的“查看详情”：保留题目、答案、解析等可选内容，供用户在导入前核对。
            card.put("questionDetail", raw == null ? "" : importCardFullQuestion(raw));
            card.put("body", raw == null ? "" : str(raw.get("body")));
            card.put("answer", raw == null ? "" : str(raw.get("answer")));
            card.put("analysis", raw == null ? "" : str(raw.get("analysis")));
            card.put("source", raw == null ? "" : str(raw.get("source")));
            card.put("notes", raw == null ? "" : str(raw.get("notes")));
            card.put("tags", raw != null && raw.get("tags") instanceof List<?> rawTags
                    ? rawTags.stream().map(String::valueOf).toList() : List.of());
            card.put("imageCount", raw != null && raw.get("images") instanceof List<?> rawImages ? rawImages.size() : 0);
            baseCards.add(card);
        }

        Map<String, String> cardGroupIdBySourceId = new LinkedHashMap<>();
        for (int index = 0; index < rawCards.size(); index++) {
            Map<String, Object> raw = asMap(rawCards.get(index));
            if (raw != null && truthy(raw.get("sourceId"))) {
                cardGroupIdBySourceId.put(str(raw.get("sourceId")), importGroupId(rawCards.get(index), index, "card"));
            }
        }
        Map<String, String> cardStudentIdByGroupId = new LinkedHashMap<>();
        for (Map<String, Object> card : baseCards) cardStudentIdByGroupId.put(str(card.get("id")), str(card.get("studentId")));

        List<Map<String, Object>> cards = new ArrayList<>();
        for (int index = 0; index < baseCards.size(); index++) {
            Map<String, Object> card = baseCards.get(index);
            Map<String, Object> raw = asMap(rawCards.get(index));
            List<String> linkedFromWrong = new ArrayList<>();
            if (raw != null && raw.get("relatedWrongIds") instanceof List<?> related) {
                for (Object id : related) {
                    String groupId = cardGroupIdBySourceId.get(str(id));
                    if (groupId == null) continue;
                    String linkedStudent = cardStudentIdByGroupId.get(groupId);
                    if (linkedStudent != null && !linkedStudent.isEmpty()) linkedFromWrong.add(linkedStudent);
                }
            }
            LinkedHashSet<String> linkedStudentIds = new LinkedHashSet<>();
            String ownStudentId = str(card.get("studentId"));
            if (!ownStudentId.isEmpty()) linkedStudentIds.add(ownStudentId);
            linkedStudentIds.addAll(linkedFromWrong);
            Map<String, Object> out = new LinkedHashMap<>(card);
            out.put("ownStudentId", ownStudentId);
            out.put("studentId", !ownStudentId.isEmpty() ? ownStudentId
                    : (linkedStudentIds.isEmpty() ? "" : linkedStudentIds.iterator().next()));
            out.put("linkedStudentIds", new ArrayList<>(linkedStudentIds));
            cards.add(out);
        }

        List<Map<String, Object>> paperRecords = new ArrayList<>();
        for (int index = 0; index < rawPapers.size(); index++) {
            Map<String, Object> raw = asMap(rawPapers.get(index));
            String id = importGroupId(rawPapers.get(index), index, "paper");
            List<String> studentIdsForPaper = groupIdsForExportIds.apply(studentLinkValue(raw));
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", id);
            item.put("exportId", raw != null && truthy(raw.get("exportId")) ? raw.get("exportId") : id);
            item.put("sourceId", raw == null ? "" : str(raw.get("sourceId")));
            item.put("title", raw != null && truthy(raw.get("title")) ? raw.get("title")
                    : (raw != null && "all".equals(str(raw.get("scope"))) ? "跨学生组卷" : "错题重组卷"));
            item.put("student", raw == null ? "" : str(raw.get("student")));
            item.put("studentId", studentIdsForPaper.isEmpty() ? "" : studentIdsForPaper.get(0));
            item.put("studentIds", studentIdsForPaper);
            item.put("date", raw == null ? "" : str(raw.get("date")));
            item.put("itemCount", raw != null && raw.get("items") instanceof List<?> items ? items.size() : 0);
            item.put("scope", raw != null && "all".equals(str(raw.get("scope"))) ? "all" : "student");
            List<Map<String, Object>> previewItems = new ArrayList<>();
            if (raw != null && raw.get("items") instanceof List<?> rawItems) {
                for (Object rawItem : rawItems) {
                    Map<String, Object> entry = asMap(rawItem);
                    if (entry == null) continue;
                    Map<String, Object> view = new LinkedHashMap<>();
                    view.put("question", excerpt(firstText(importCardFullQuestion(entry), entry.get("preview"), entry.get("title")), 200));
                    view.put("topic", str(entry.get("topic")));
                    view.put("point", str(entry.get("point")));
                    view.put("date", str(entry.get("date")));
                    previewItems.add(view);
                }
            }
            item.put("items", previewItems);
            paperRecords.add(item);
        }

        List<Map<String, Object>> reportRecords = new ArrayList<>();
        for (int index = 0; index < rawReports.size(); index++) {
            Map<String, Object> raw = asMap(rawReports.get(index));
            Map<String, Object> data = raw == null ? null : asMap(raw.get("data"));
            String id = importGroupId(rawReports.get(index), index, "report");
            List<String> studentIdsForReport = groupIdsForExportIds.apply(studentLinkValue(raw));
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", id);
            item.put("exportId", raw != null && truthy(raw.get("exportId")) ? raw.get("exportId") : id);
            item.put("sourceId", raw == null ? "" : str(raw.get("sourceId")));
            item.put("title", raw != null && truthy(raw.get("title")) ? raw.get("title")
                    : (data != null && truthy(data.get("title")) ? data.get("title") : "学习报告"));
            item.put("student", raw == null ? "" : str(raw.get("student")));
            item.put("studentId", studentIdsForReport.isEmpty() ? "" : studentIdsForReport.get(0));
            item.put("studentIds", studentIdsForReport);
            item.put("createdAt", raw == null ? "" : str(raw.get("createdAt")));
            Object period = raw == null ? null : raw.get("period");
            if (!truthy(period) && data != null) period = data.get("period");
            item.put("period", truthy(period) ? period : new LinkedHashMap<>());
            String summary = data != null ? firstText(data.get("summary"), data.get("conclusion")) : "";
            if (summary.isEmpty() && raw != null) summary = firstText(raw.get("summary"));
            item.put("summary", summary.length() > 400 ? summary.substring(0, 400) + "…" : summary);
            reportRecords.add(item);
        }

        List<Map<String, Object>> documentRecords = new ArrayList<>();
        for (int index = 0; index < rawDocuments.size(); index++) {
            Map<String, Object> raw = asMap(rawDocuments.get(index));
            String id = importGroupId(rawDocuments.get(index), index, "document");
            List<String> studentIdsForDoc = groupIdsForExportIds.apply(studentLinkValue(raw));
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", id);
            item.put("exportId", raw != null && truthy(raw.get("exportId")) ? raw.get("exportId") : id);
            item.put("sourceId", raw == null ? "" : str(raw.get("sourceId")));
            item.put("title", raw != null && truthy(raw.get("title")) ? raw.get("title")
                    : (raw != null && truthy(raw.get("type")) ? raw.get("type") : "未命名文档"));
            item.put("type", raw == null ? "" : str(raw.get("type")));
            item.put("kind", raw == null ? "" : str(raw.get("kind")));
            item.put("student", raw == null ? "" : str(raw.get("student")));
            item.put("studentId", studentIdsForDoc.isEmpty() ? "" : studentIdsForDoc.get(0));
            item.put("studentIds", studentIdsForDoc);
            item.put("createdAt", raw == null ? "" : (truthy(raw.get("createdAt")) ? raw.get("createdAt")
                    : (truthy(raw.get("created_at")) ? raw.get("created_at") : "")));
            String documentPreview = "";
            if (raw != null) {
                documentPreview = firstText(raw.get("preview"), raw.get("summary"), raw.get("content"), raw.get("body"));
                if (documentPreview.isEmpty()) {
                    Map<String, Object> data = asMap(raw.get("data"));
                    if (data != null) documentPreview = firstText(data.get("summary"), data.get("content"), data.get("body"), data.get("text"));
                }
            }
            item.put("preview", excerpt(documentPreview, 240));
            documentRecords.add(item);
        }

        List<Map<String, Object>> importedFileRecords = new ArrayList<>();
        for (int index = 0; index < rawImportedFiles.size(); index++) {
            Map<String, Object> raw = asMap(rawImportedFiles.get(index));
            String id = importGroupId(rawImportedFiles.get(index), index, "import-file");
            List<String> studentIdsForFile = groupIdsForExportIds.apply(studentLinkValue(raw));
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", id);
            item.put("exportId", raw != null && truthy(raw.get("exportId")) ? raw.get("exportId") : id);
            item.put("sourceId", raw == null ? "" : str(raw.get("sourceId")));
            item.put("title", raw != null && truthy(raw.get("title")) ? raw.get("title")
                    : (raw != null && truthy(raw.get("name")) ? raw.get("name") : "导入文件"));
            item.put("name", raw == null ? "" : str(raw.get("name")));
            item.put("kind", raw != null && truthy(raw.get("kind")) ? raw.get("kind") : "imported_file");
            item.put("student", raw == null ? "" : str(raw.get("student")));
            item.put("studentId", studentIdsForFile.isEmpty() ? "" : studentIdsForFile.get(0));
            item.put("studentIds", studentIdsForFile);
            item.put("date", raw == null ? "" : str(raw.get("date")));
            item.put("createdAt", raw == null ? "" : str(raw.get("createdAt")));
            item.put("file", raw == null ? "" : str(raw.get("file")));
            importedFileRecords.add(item);
        }

        List<Map<String, Object>> students = new ArrayList<>();
        for (int index = 0; index < rawStudents.size(); index++) {
            Map<String, Object> raw = asMap(rawStudents.get(index));
            String id = studentIds.get(index);
            String name = raw == null ? "" : str(raw.get("name"));
            long wrongCardCount = 0;
            long similarCardCount = 0;
            for (Map<String, Object> card : cards) {
                boolean linked = id.equals(str(card.get("studentId")))
                        || (card.get("linkedStudentIds") instanceof List<?> linkedIds && linkedIds.contains(id));
                if (!linked) continue;
                if ("similar".equals(card.get("type"))) similarCardCount++;
                else wrongCardCount++;
            }
            long paperCount = 0;
            for (Map<String, Object> item : paperRecords) if (linkedToStudent(item, id)) paperCount++;
            long reportCount = 0;
            for (Map<String, Object> item : reportRecords) if (linkedToStudent(item, id)) reportCount++;
            long documentCount = 0;
            for (Map<String, Object> item : documentRecords) if (linkedToStudent(item, id)) documentCount++;
            long importedFileCount = 0;
            for (Map<String, Object> item : importedFileRecords) if (linkedToStudent(item, id)) importedFileCount++;
            long profileCount = 0;
            for (Object profileObj : rawProfiles) {
                Map<String, Object> profile = asMap(profileObj);
                if (profile != null && str(profile.get("student")).equals(raw == null ? "" : str(raw.get("name")))) profileCount++;
            }
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", id);
            item.put("name", name);
            item.put("grade", raw == null ? "" : str(raw.get("grade")));
            item.put("group", raw == null ? "" : (truthy(raw.get("group")) ? str(raw.get("group"))
                    : (truthy(raw.get("class_name")) ? str(raw.get("class_name")) : "")));
            item.put("cardCount", wrongCardCount + similarCardCount);
            item.put("wrongCardCount", wrongCardCount);
            item.put("similarCardCount", similarCardCount);
            item.put("paperCount", paperCount);
            item.put("reportCount", reportCount);
            item.put("profileCount", profileCount);
            item.put("documentCount", documentCount);
            item.put("importedFileCount", importedFileCount);
            students.add(item);
        }

        List<Map<String, Object>> pdfs = new ArrayList<>();
        for (String[] spec : new String[][]{{"papers", "paper_pdf"}, {"reports", "report_pdf"}}) {
            Object listObj = manifest.get(spec[0]);
            if (!(listObj instanceof List<?> list)) continue;
            for (Object metaObj : list) {
                Map<String, Object> meta = asMap(metaObj);
                if (meta == null) continue;
                String file = str(meta.get("file"));
                byte[] data = file.isEmpty() ? null : zip.get(file);
                if (!isPdf(data)) continue;
                Map<String, Object> item = new LinkedHashMap<>();
                item.put("id", file);
                item.put("kind", spec[1]);
                item.put("title", truthy(meta.get("title")) ? meta.get("title")
                        : ("paper_pdf".equals(spec[1]) ? "未命名组卷" : "未命名报告"));
                item.put("student", truthy(meta.get("student")) ? meta.get("student") : "");
                item.put("date", truthy(meta.get("date")) ? meta.get("date") : "");
                Object rawStudentExportId = meta.get("studentExportId");
                item.put("studentId", truthy(rawStudentExportId) ? studentGroupIdOrSelf(studentGroupIdByExportId, str(rawStudentExportId)) : "");
                List<?> seids = meta.get("studentExportIds") instanceof List<?> l ? l : null;
                Object src = seids != null && !seids.isEmpty() ? seids : rawStudentExportId;
                item.put("studentIds", groupIdsForExportIds.apply(src));
                item.put("companion", Boolean.TRUE.equals(meta.get("companion")));
                item.put("recordExportId", truthy(meta.get("recordExportId")) ? meta.get("recordExportId") : "");
                pdfs.add(item);
            }
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("exportId", str(manifest.get("exportId")));
        out.put("exportedAt", truthy(manifest.get("exportedAt")) ? manifest.get("exportedAt") : "");
        Map<String, Object> sourceAccount = asMap(manifest.get("sourceAccount"));
        if (sourceAccount != null) {
            Map<String, Object> acc = new LinkedHashMap<>();
            acc.put("accountId", sourceAccount.get("accountId"));
            acc.put("displayName", truthy(sourceAccount.get("displayName")) ? sourceAccount.get("displayName") : "");
            out.put("sourceAccount", acc);
        } else {
            out.put("sourceAccount", null);
        }
        out.put("counts", manifest.get("counts") instanceof Map<?, ?> ? manifest.get("counts") : new LinkedHashMap<>());
        out.put("students", students);
        out.put("cards", cards);
        out.put("pdfs", pdfs);
        out.put("papers", paperRecords);
        out.put("reports", reportRecords);
        out.put("documents", documentRecords);
        out.put("importedFiles", importedFileRecords);
        out.put("warnings", manifest.get("warnings") instanceof List<?> ? manifest.get("warnings") : new ArrayList<>());
        return out;
    }

    private static Object studentLinkValue(Map<String, Object> raw) {
        if (raw == null) return null;
        List<?> seids = raw.get("studentExportIds") instanceof List<?> l ? l : null;
        if (seids != null && !seids.isEmpty()) return seids;
        return raw.get("studentExportId");
    }

    private static boolean linkedToStudent(Map<String, Object> item, String studentId) {
        if (studentId.equals(str(item.get("studentId")))) return true;
        return item.get("studentIds") instanceof List<?> list && list.contains(studentId);
    }

    private static String studentGroupIdOrSelf(Map<String, String> map, String id) {
        return map.containsKey(id) ? map.get(id) : id;
    }

    private static String importCardPreviewText(Map<String, Object> raw) {
        String text = importCardFullQuestion(raw);
        return text.length() > 140 ? text.substring(0, 140) : text;
    }

    /** 未截断的题面文字：优先 question，其次从 body 的“原题/题目”小节提取；去掉 Markdown 记号并压缩空白。 */
    private static String importCardFullQuestion(Map<String, Object> raw) {
        if (raw == null) return "";
        String text = str(raw.get("question")).trim();
        if (text.isEmpty()) {
            String body = str(raw.get("body"));
            Matcher matcher = CARD_QUESTION.matcher(body);
            text = (matcher.find() ? matcher.group(1) : CARD_BODY_QUOTE.matcher(body).replaceFirst("")).trim();
        }
        // 只去掉 Markdown 记号，保留 “-”“+”“( )” 等数学符号（题面里的负号不能丢）。
        text = CARD_IMAGE.matcher(text).replaceAll("");
        text = CARD_LINK.matcher(text).replaceAll("$1");
        text = CARD_HEADING.matcher(text).replaceAll("");
        text = CARD_EMPHASIS.matcher(text).replaceAll("");
        text = WHITESPACE.matcher(text).replaceAll(" ").trim();
        return text;
    }

    /** 取第一个非空文本（任意类型按字符串处理）。 */
    private static String firstText(Object... values) {
        for (Object value : values) {
            String text = str(value).trim();
            if (!text.isEmpty()) return text;
        }
        return "";
    }

    /** 预览摘要：压缩空白并截断。 */
    private static String excerpt(String text, int max) {
        String cleaned = WHITESPACE.matcher(str(text)).replaceAll(" ").trim();
        return cleaned.length() > max ? cleaned.substring(0, max) + "…" : cleaned;
    }

    // ================= 导入还原 =================

    @SuppressWarnings("unchecked")
    public Map<String, Object> importExportPackage(String ownerId, byte[] buffer, Map<String, Object> sourceAccount,
                                                   Object selectionRaw, String fileName) {
        Map<String, byte[]> zip = readZip(buffer);
        Map<String, Object> manifest = readManifest(zip);
        String exportId = str(manifest.get("exportId")).trim();
        if (exportId.isEmpty()) throw new IllegalArgumentException("导出包缺少导出编号");
        if (mongo.collection("data_imports").find(Filters.and(Filters.eq("ownerId", ownerId), Filters.eq("exportId", exportId))).first() != null) {
            throw new IllegalArgumentException("这个数据包已经导入过当前账号");
        }
        List<Object> allStudents = readJsonList(zip, "students.json");
        List<Object> allCards = readJsonList(zip, "cards.json");
        List<Object> allProfiles = readJsonList(zip, "profile-analyses.json");
        List<Object> allPapers = readJsonList(zip, "papers.json");
        List<Object> allReports = readJsonList(zip, "reports.json");
        List<Object> allOtherDocs = readJsonList(zip, "documents.json");
        List<Object> allImportedFiles = readJsonList(zip, "imported-files.json");

        Map<String, Object> selection = asMap(selectionRaw);
        LinkedHashSet<String> explicitKeys = new LinkedHashSet<>();
        for (String key : SELECTION_KEYS) {
            if (selection != null && selection.get(key) instanceof List<?>) explicitKeys.add(key);
        }
        boolean hasSelection = !explicitKeys.isEmpty();
        java.util.function.Function<String, Set<String>> selectedSetFor = key -> new LinkedHashSet<>(
                hasSelection ? stringArray(selection == null ? null : selection.get(key)) : List.of());
        Set<String> selectedStudentIds = selectedSetFor.apply("studentIds");
        Set<String> selectedCardIds = selectedSetFor.apply("cardIds");
        Set<String> selectedPaperIds = selectedSetFor.apply("paperIds");
        Set<String> selectedReportIds = selectedSetFor.apply("reportIds");
        Set<String> selectedDocumentIds = selectedSetFor.apply("documentIds");
        Set<String> selectedImportedFileIds = selectedSetFor.apply("importedFileIds");
        Set<String> selectedPdfFiles = hasSelection && selection != null && selection.get("pdfFiles") instanceof List<?>
                ? new LinkedHashSet<>(stringArray(selection.get("pdfFiles"))) : new LinkedHashSet<>();

        Map<String, String> allStudentGroupIdByExportId = new LinkedHashMap<>();
        List<String> allStudentGroupIds = new ArrayList<>();
        for (int index = 0; index < allStudents.size(); index++) {
            Map<String, Object> raw = asMap(allStudents.get(index));
            String id = importGroupId(allStudents.get(index), index, "student");
            if (raw != null && truthy(raw.get("exportId"))) allStudentGroupIdByExportId.put(str(raw.get("exportId")), id);
            allStudentGroupIds.add(id);
        }
        List<Object> exportStudents = new ArrayList<>();
        for (int index = 0; index < allStudents.size(); index++) {
            if (!hasSelection || selectedStudentIds.contains(allStudentGroupIds.get(index))) exportStudents.add(allStudents.get(index));
        }
        Set<String> selectedStudentExportIds = new LinkedHashSet<>();
        Set<String> selectedStudentNames = new LinkedHashSet<>();
        for (Object rawObj : exportStudents) {
            Map<String, Object> raw = asMap(rawObj);
            if (raw == null) continue;
            if (truthy(raw.get("exportId"))) selectedStudentExportIds.add(str(raw.get("exportId")));
            String name = str(raw.get("name")).trim();
            if (!name.isEmpty()) selectedStudentNames.add(name);
        }
        Predicate<Map<String, Object>> recordMatchesSelectedStudents = raw -> {
            if (raw == null) return false;
            List<?> ids = raw.get("studentExportIds") instanceof List<?> l && !l.isEmpty() ? l : null;
            if (ids != null) {
                for (Object id : ids) if (selectedStudentExportIds.contains(str(id))) return true;
                return false;
            }
            if (truthy(raw.get("studentExportId"))) return selectedStudentExportIds.contains(str(raw.get("studentExportId")));
            return selectedStudentNames.contains(str(raw.get("student")).trim());
        };

        List<Object> exportCards;
        if (!hasSelection) {
            exportCards = new ArrayList<>(allCards);
        } else if (explicitKeys.contains("cardIds")) {
            exportCards = new ArrayList<>();
            for (int index = 0; index < allCards.size(); index++) {
                if (selectedCardIds.contains(importGroupId(allCards.get(index), index, "card"))) exportCards.add(allCards.get(index));
            }
        } else {
            Set<String> wrongSourceIds = new LinkedHashSet<>();
            for (Object rawObj : allCards) {
                Map<String, Object> raw = asMap(rawObj);
                if (raw == null) continue;
                if (!"similar".equals(str(raw.get("type"))) && truthy(raw.get("studentExportId"))
                        && selectedStudentExportIds.contains(str(raw.get("studentExportId")))) {
                    wrongSourceIds.add(str(raw.get("sourceId")));
                }
            }
            exportCards = new ArrayList<>();
            for (Object rawObj : allCards) {
                Map<String, Object> raw = asMap(rawObj);
                if (raw == null) continue;
                boolean include;
                if ("similar".equals(str(raw.get("type")))) {
                    include = truthy(raw.get("studentExportId")) && selectedStudentExportIds.contains(str(raw.get("studentExportId")));
                    if (!include && raw.get("relatedWrongIds") instanceof List<?> related) {
                        for (Object id : related) if (wrongSourceIds.contains(str(id))) { include = true; break; }
                    }
                } else {
                    include = truthy(raw.get("studentExportId")) && selectedStudentExportIds.contains(str(raw.get("studentExportId")));
                }
                if (include) exportCards.add(rawObj);
            }
        }

        List<Object> exportPapers = filterByExplicitOrStudent(allPapers, hasSelection, explicitKeys.contains("paperIds"),
                selectedPaperIds, "paper", recordMatchesSelectedStudents);
        List<Object> exportReports = filterByExplicitOrStudent(allReports, hasSelection, explicitKeys.contains("reportIds"),
                selectedReportIds, "report", recordMatchesSelectedStudents);
        List<Object> exportOtherDocs = filterByExplicitOrStudent(allOtherDocs, hasSelection, explicitKeys.contains("documentIds"),
                selectedDocumentIds, "document", recordMatchesSelectedStudents);
        List<Object> exportImportedFiles = filterByExplicitOrStudent(allImportedFiles, hasSelection, explicitKeys.contains("importedFileIds"),
                selectedImportedFileIds, "import-file", recordMatchesSelectedStudents);
        if (hasSelection && exportStudents.isEmpty() && exportCards.isEmpty() && exportPapers.isEmpty()
                && exportReports.isEmpty() && exportOtherDocs.isEmpty() && exportImportedFiles.isEmpty()
                && selectedPdfFiles.isEmpty()) {
            throw new IllegalArgumentException("请至少选择一组要导入的内容");
        }

        // 学生：重名自动改名并建立 原姓名 → 新姓名 映射
        Set<String> usedNames = new LinkedHashSet<>();
        for (Document student : mongo.collection("students").find(Filters.eq("ownerId", ownerId))) {
            String name = str(student.get("name"));
            if (!name.isEmpty()) usedNames.add(name);
        }
        Map<String, String> studentMap = new LinkedHashMap<>();
        Map<String, String> importedStudentNames = new LinkedHashMap<>();
        List<Map<String, Object>> renamedStudents = new ArrayList<>();
        int studentCount = 0;
        for (Object rawObj : exportStudents) {
            Map<String, Object> raw = asMap(rawObj);
            if (raw == null) continue;
            String originalName = str(raw.get("name")).trim();
            if (originalName.isEmpty()) continue;
            String grade = str(raw.get("grade")).trim();
            if (grade.isEmpty()) grade = "未填写";
            String name = originalName;
            int suffix = 1;
            while (usedNames.contains(name)) {
                suffix++;
                name = originalName + "（导入" + (suffix == 2 ? "" : String.valueOf(suffix - 1)) + "）";
            }
            usedNames.add(name);
            String newId = "import_student_" + UUID.randomUUID();
            Map<String, Object> doc = copyWithout(raw, "ownerId");
            doc.put("_id", newId);
            doc.put("ownerId", ownerId);
            doc.put("name", name);
            doc.put("grade", grade);
            doc.put("group", truthy(raw.get("group")) ? str(raw.get("group")) : "");
            doc.put("class_name", truthy(raw.get("class_name")) ? str(raw.get("class_name")) : "");
            Map<String, Object> importedFrom = baseImportedFrom(exportId, manifest);
            importedFrom.put("sourceStudentExportId", truthy(raw.get("exportId")) ? raw.get("exportId") : "");
            importedFrom.put("sourceStudentId", truthy(raw.get("sourceId")) ? raw.get("sourceId") : "");
            importedFrom.put("originalName", originalName);
            doc.put("importedFrom", importedFrom);
            doc.put("importedAt", new Date());
            doc.remove("exportId");
            doc.remove("sourceId");
            mongo.collection("students").insertOne(BsonValues.toDocument(doc));
            studentCount++;
            if (!name.equals(originalName)) {
                Map<String, Object> renamed = new LinkedHashMap<>();
                renamed.put("from", originalName);
                renamed.put("to", name);
                renamedStudents.add(renamed);
            }
            importedStudentNames.put(originalName, name);
            if (truthy(raw.get("exportId"))) studentMap.put(str(raw.get("exportId")), name);
        }
        List<String[]> aliases = new ArrayList<>();
        List<String> originals = new ArrayList<>(importedStudentNames.keySet());
        originals.sort((a, b) -> Integer.compare(b.length(), a.length()));
        for (String from : originals) aliases.add(new String[]{from, importedStudentNames.get(from)});

        if (hasSelection) {
            for (Object rawObj : exportCards) {
                Map<String, Object> raw = asMap(rawObj);
                if (raw == null) continue;
                String studentExportId = str(raw.get("studentExportId"));
                if ((truthy(raw.get("student")) || !studentExportId.isEmpty()) && !studentMap.containsKey(studentExportId)) {
                    throw new IllegalArgumentException("所选题目缺少所属学生，请同时选择该学生后再导入");
                }
            }
        }

        Map<String, String> cardIdMap = new LinkedHashMap<>();
        for (Object rawObj : exportCards) {
            Map<String, Object> raw = asMap(rawObj);
            if (raw == null) continue;
            if (!truthy(raw.get("sourceId"))) continue;
            cardIdMap.put(str(raw.get("sourceId")), "import_card_" + UUID.randomUUID());
        }
        int cardCount = 0;
        List<Object> skippedCards = new ArrayList<>();
        for (Object rawObj : exportCards) {
            Map<String, Object> raw = asMap(rawObj);
            if (raw == null) continue;
            String mappedStudent = studentMap.get(str(raw.get("studentExportId")));
            boolean studentless = !truthy(raw.get("student")) && !truthy(raw.get("studentExportId"));
            if (mappedStudent == null && !studentless) {
                skippedCards.add(truthy(raw.get("exportId")) ? raw.get("exportId") : "");
                continue;
            }
            String studentName = mappedStudent == null ? "" : mappedStudent;
            String sourceId = str(raw.get("sourceId"));
            String newId = cardIdMap.get(sourceId);
            if (newId == null) continue;
            Map<String, Object> doc = copyWithout(raw, "ownerId");
            doc.put("_id", newId);
            doc.put("ownerId", ownerId);
            doc.put("relPath", newId);
            doc.put("student", studentName);
            Map<String, Object> importedFrom = baseImportedFrom(exportId, manifest);
            importedFrom.put("sourceCardId", sourceId);
            importedFrom.put("sourceCardExportId", truthy(raw.get("exportId")) ? raw.get("exportId") : "");
            importedFrom.put("originalStudent", truthy(raw.get("student")) ? raw.get("student") : "");
            doc.put("importedFrom", importedFrom);
            doc.put("importedAt", new Date());
            for (String key : List.of("exportId", "sourceId", "studentExportId", "legacyKey", "dir", "syncedAt")) doc.remove(key);
            if (doc.get("meta") instanceof Map<?, ?> metaRaw) {
                Map<String, Object> meta = new LinkedHashMap<>(asMap(metaRaw));
                meta.put("student", studentName);
                doc.put("meta", meta);
            }
            if (doc.get("images") instanceof List<?> imagesRaw) {
                List<Object> nextImages = new ArrayList<>();
                for (Object imageObj : imagesRaw) {
                    Map<String, Object> image = asMap(imageObj);
                    if (image == null) { nextImages.add(imageObj); continue; }
                    String pathName = str(image.get("path"));
                    if (!pathName.startsWith("images/")) { nextImages.add(imageObj); continue; }
                    byte[] data = zip.get(pathName);
                    if (data == null) { nextImages.add(imageObj); continue; }
                    String mime = truthy(image.get("mime")) ? str(image.get("mime")) : "image/png";
                    Map<String, Object> next = new LinkedHashMap<>(image);
                    next.put("path", "data:" + mime + ";base64," + Base64.getEncoder().encodeToString(data));
                    next.remove("mime");
                    nextImages.add(next);
                }
                doc.put("images", nextImages);
            }
            if (doc.get("relatedWrongIds") instanceof List<?> relatedRaw) {
                List<Object> mapped = new ArrayList<>();
                for (Object id : relatedRaw) {
                    String mappedId = cardIdMap.get(str(id));
                    if (mappedId != null && !mappedId.isEmpty()) mapped.add(mappedId);
                }
                doc.put("relatedWrongIds", mapped);
            }
            mongo.collection("cards").insertOne(BsonValues.toDocument(doc));
            cardCount++;
        }

        // 画像分析（仅导入所选学生名下的）
        int profileCount = 0;
        for (Object rawObj : allProfiles) {
            Map<String, Object> raw = asMap(rawObj);
            if (raw == null) continue;
            String originalStudent = str(raw.get("student")).trim();
            String mappedStudent = importedStudentNames.get(originalStudent);
            if (mappedStudent == null) continue;
            String newId = "import_profile_" + UUID.randomUUID();
            Map<String, Object> doc = asMap(applyImportNames(copyWithout(raw, "ownerId"), aliases));
            if (doc == null) continue;
            doc.put("_id", newId);
            doc.put("ownerId", ownerId);
            doc.put("type", "学生画像分析");
            doc.put("kind", "student_profile_analysis");
            doc.put("student", mappedStudent);
            doc.put("path", mappedStudent + "/画像分析/" + newId);
            for (String key : List.of("profileExportId", "exportId", "sourceId", "studentExportId", "studentExportIds")) doc.remove(key);
            Map<String, Object> importedFrom = baseImportedFrom(exportId, manifest);
            importedFrom.put("sourceProfileId", truthy(raw.get("_id")) ? raw.get("_id")
                    : (truthy(raw.get("sourceId")) ? raw.get("sourceId") : ""));
            importedFrom.put("originalStudent", originalStudent);
            doc.put("importedFrom", importedFrom);
            doc.put("importedAt", new Date());
            mongo.collection("documents").insertOne(BsonValues.toDocument(doc));
            profileCount++;
        }

        // 组卷（结构化）：条目与结果 id 重映射到新题卡
        Set<String> importedPaperRecordIds = new LinkedHashSet<>();
        int paperStructuredCount = 0;
        for (int index = 0; index < exportPapers.size(); index++) {
            Map<String, Object> raw = asMap(exportPapers.get(index));
            if (raw == null) continue;
            String originalStudent = str(raw.get("student")).trim();
            Map<String, Object> doc = asMap(applyImportNames(copyWithout(raw, "ownerId"), aliases));
            if (doc == null) continue;
            String sourceId = truthy(raw.get("sourceId")) ? str(raw.get("sourceId")) : str(raw.get("exportId"));
            Map<String, String> oldItemIdToNew = new LinkedHashMap<>();
            List<Object> items = new ArrayList<>();
            if (doc.get("items") instanceof List<?> rawItems) {
                for (Object itemObj : rawItems) {
                    Map<String, Object> item = asMap(itemObj);
                    if (item == null) continue;
                    String oldId = truthy(item.get("id")) ? str(item.get("id")) : str(item.get("file"));
                    String oldFile = truthy(item.get("file")) ? str(item.get("file")) : oldId;
                    int hash = oldFile.indexOf('#');
                    if (hash >= 0) oldFile = oldFile.substring(0, hash);
                    String mappedFile = cardIdMap.get(oldId);
                    if (mappedFile == null) mappedFile = cardIdMap.get(oldFile);
                    boolean mapped = mappedFile != null && !mappedFile.isEmpty();
                    String newItemId = mapped ? mappedFile : "import_paper_item_" + UUID.randomUUID();
                    oldItemIdToNew.put(oldId, newItemId);
                    Map<String, Object> next = new LinkedHashMap<>(item);
                    next.put("id", newItemId);
                    next.put("file", mapped ? mappedFile : newItemId);
                    items.add(next);
                }
            }
            doc.put("items", items);
            List<Object> results = new ArrayList<>();
            if (doc.get("results") instanceof List<?> rawResults) {
                for (Object resultObj : rawResults) {
                    Map<String, Object> result = asMap(resultObj);
                    if (result == null) continue;
                    String resultId = str(result.get("id"));
                    String newItemId = oldItemIdToNew.containsKey(resultId) ? oldItemIdToNew.get(resultId) : cardIdMap.get(resultId);
                    if (newItemId == null || newItemId.isEmpty()) continue;
                    Map<String, Object> next = new LinkedHashMap<>(result);
                    next.put("id", newItemId);
                    results.add(next);
                }
            }
            doc.put("results", results);
            String newId = "import_paper_" + UUID.randomUUID();
            doc.remove("_id");
            doc.remove("path");
            doc.put("_id", newId);
            doc.put("ownerId", ownerId);
            doc.put("path", newId);
            Map<String, Object> importedFrom = baseImportedFrom(exportId, manifest);
            importedFrom.put("sourcePaperId", sourceId);
            importedFrom.put("sourcePaperExportId", truthy(raw.get("exportId")) ? raw.get("exportId") : "");
            importedFrom.put("originalStudent", originalStudent);
            doc.put("importedFrom", importedFrom);
            doc.put("importedAt", new Date());
            for (String key : List.of("exportId", "sourceId", "studentExportId", "studentExportIds")) doc.remove(key);
            doc.put("createdAt", truthy(raw.get("createdAt")) ? raw.get("createdAt") : BsonValues.nowIso());
            doc.put("updatedAt", truthy(raw.get("updatedAt")) ? raw.get("updatedAt") : doc.get("createdAt"));
            mongo.collection("papers").insertOne(BsonValues.toDocument(doc));
            paperStructuredCount++;
            String recordId = truthy(raw.get("exportId")) ? str(raw.get("exportId")) : importGroupId(raw, index, "paper");
            if (!recordId.isEmpty()) importedPaperRecordIds.add(recordId);
        }

        // 学习报告
        Set<String> importedReportRecordIds = new LinkedHashSet<>();
        int reportStructuredCount = 0;
        for (int index = 0; index < exportReports.size(); index++) {
            Map<String, Object> raw = asMap(exportReports.get(index));
            if (raw == null) continue;
            String originalStudent = str(raw.get("student")).trim();
            String mappedStudent = importedStudentNames.get(originalStudent);
            if (!originalStudent.isEmpty() && mappedStudent == null) continue;
            Map<String, Object> doc = asMap(applyImportNames(copyWithout(raw, "ownerId"), aliases));
            if (doc == null) continue;
            String newId = "import_report_" + UUID.randomUUID();
            doc.remove("_id");
            doc.remove("path");
            doc.put("_id", newId);
            doc.put("ownerId", ownerId);
            doc.put("type", "学习报告");
            doc.put("kind", "learning_report");
            if (mappedStudent != null) doc.put("student", mappedStudent);
            List<Object> mappedCardIds = new ArrayList<>();
            if (raw.get("cardIds") instanceof List<?> cardIds) {
                for (Object id : cardIds) {
                    String mapped = cardIdMap.get(str(id));
                    if (mapped != null && !mapped.isEmpty()) mappedCardIds.add(mapped);
                }
            }
            doc.put("cardIds", mappedCardIds);
            doc.put("path", str(doc.get("student")) + "/学习报告/" + newId);
            doc.put("createdAt", truthy(raw.get("createdAt")) ? raw.get("createdAt") : BsonValues.nowIso());
            doc.put("updatedAt", truthy(raw.get("updatedAt")) ? raw.get("updatedAt") : doc.get("createdAt"));
            Map<String, Object> importedFrom = baseImportedFrom(exportId, manifest);
            importedFrom.put("sourceReportId", truthy(raw.get("_id")) ? raw.get("_id") : str(raw.get("sourceId")));
            importedFrom.put("sourceReportExportId", truthy(raw.get("exportId")) ? raw.get("exportId") : "");
            importedFrom.put("originalStudent", originalStudent);
            doc.put("importedFrom", importedFrom);
            doc.put("importedAt", new Date());
            for (String key : List.of("exportId", "sourceId", "studentExportId", "studentExportIds")) doc.remove(key);
            String recordId = truthy(raw.get("exportId")) ? str(raw.get("exportId")) : importGroupId(raw, index, "report");
            if (!recordId.isEmpty()) importedReportRecordIds.add(recordId);
            mongo.collection("documents").insertOne(BsonValues.toDocument(doc));
            reportStructuredCount++;
        }

        // 其他文档
        int otherDocumentCount = 0;
        for (Object rawObj : exportOtherDocs) {
            Map<String, Object> raw = asMap(rawObj);
            if (raw == null) continue;
            String originalStudent = str(raw.get("student")).trim();
            String mappedStudent = importedStudentNames.get(originalStudent);
            if (!originalStudent.isEmpty() && mappedStudent == null) continue;
            Map<String, Object> doc = asMap(applyImportNames(copyWithout(raw, "ownerId"), aliases));
            if (doc == null) continue;
            String newId = "import_document_" + UUID.randomUUID();
            doc.remove("_id");
            doc.remove("path");
            doc.put("_id", newId);
            doc.put("ownerId", ownerId);
            if (mappedStudent != null) doc.put("student", mappedStudent);
            if (doc.get("cardIds") instanceof List<?> cardIds) {
                List<Object> mappedCardIds = new ArrayList<>();
                for (Object id : cardIds) {
                    String mapped = cardIdMap.get(str(id));
                    if (mapped != null && !mapped.isEmpty()) mappedCardIds.add(mapped);
                }
                doc.put("cardIds", mappedCardIds);
            }
            if (truthy(doc.get("student"))) {
                String type = truthy(doc.get("type")) ? str(doc.get("type")) : "文档";
                doc.put("path", str(doc.get("student")) + "/" + type + "/" + newId);
            }
            Map<String, Object> importedFrom = baseImportedFrom(exportId, manifest);
            importedFrom.put("sourceDocumentId", truthy(raw.get("_id")) ? raw.get("_id") : str(raw.get("sourceId")));
            importedFrom.put("sourceDocumentExportId", truthy(raw.get("exportId")) ? raw.get("exportId") : "");
            importedFrom.put("originalStudent", originalStudent);
            doc.put("importedFrom", importedFrom);
            doc.put("importedAt", new Date());
            for (String key : List.of("exportId", "sourceId", "studentExportId", "studentExportIds")) doc.remove(key);
            mongo.collection("documents").insertOne(BsonValues.toDocument(doc));
            otherDocumentCount++;
        }

        // 随包导入的原导入文件（PDF 字节在 ZIP 内）
        int importedFileCount = 0;
        for (Object rawObj : exportImportedFiles) {
            Map<String, Object> raw = asMap(rawObj);
            if (raw == null) continue;
            String originalStudent = str(raw.get("student")).trim();
            String mappedStudent = importedStudentNames.get(originalStudent);
            if (!originalStudent.isEmpty() && mappedStudent == null) continue;
            String file = str(raw.get("file"));
            byte[] data = file.isEmpty() ? null : zip.get(file);
            if (data == null || data.length == 0) continue;
            Map<String, Object> doc = asMap(applyImportNames(copyWithout(raw, "ownerId"), aliases));
            if (doc == null) continue;
            String newId = "import_file_" + UUID.randomUUID();
            for (String key : List.of("_id", "file", "exportId", "sourceId", "importedFrom", "studentExportId", "studentExportIds")) doc.remove(key);
            doc.put("_id", newId);
            doc.put("ownerId", ownerId);
            if (mappedStudent != null) doc.put("student", mappedStudent);
            doc.put("kind", truthy(raw.get("kind")) ? raw.get("kind") : (truthy(doc.get("kind")) ? doc.get("kind") : ""));
            if (!truthy(doc.get("title"))) doc.put("title", truthy(doc.get("name")) ? doc.get("name") : "导入文件");
            if (!truthy(doc.get("name"))) doc.put("name", str(doc.get("title")) + ".pdf");
            doc.put("date", truthy(raw.get("date")) ? raw.get("date") : "");
            doc.put("period", raw.get("period") instanceof Map<?, ?> ? deepCopy(raw.get("period")) : new LinkedHashMap<>());
            doc.put("createdAt", truthy(raw.get("createdAt")) ? raw.get("createdAt") : new Date());
            doc.put("data", new Binary(data));
            Map<String, Object> importedFrom = baseImportedFrom(exportId, manifest);
            importedFrom.put("sourceImportedFileId", truthy(raw.get("sourceId")) ? raw.get("sourceId") : "");
            importedFrom.put("originalStudent", originalStudent);
            doc.put("importedFrom", importedFrom);
            doc.put("importedAt", new Date());
            mongo.collection("imported_files").insertOne(BsonValues.toDocument(doc));
            importedFileCount++;
        }

        // 只读 PDF（manifest.papers/reports 中引用的 PDF 文件）
        List<PdfEntry> pdfEntries = new ArrayList<>();
        for (String[] spec : new String[][]{{"papers", "paper_pdf"}, {"reports", "report_pdf"}}) {
            Object listObj = manifest.get(spec[0]);
            if (!(listObj instanceof List<?> list)) continue;
            for (Object metaObj : list) {
                Map<String, Object> meta = asMap(metaObj);
                if (meta == null) continue;
                String file = str(meta.get("file"));
                if (hasSelection && !selectedPdfFiles.contains(file)) continue;
                String recordId = str(meta.get("recordExportId"));
                if (Boolean.TRUE.equals(meta.get("companion")) && !recordId.isEmpty()) {
                    Set<String> importedIds = "paper_pdf".equals(spec[1]) ? importedPaperRecordIds : importedReportRecordIds;
                    if (importedIds.contains(recordId)) continue;
                }
                byte[] data = file.isEmpty() ? null : zip.get(file);
                if (!isPdf(data)) continue;
                pdfEntries.add(new PdfEntry(spec[1], data, meta));
            }
        }
        int paperPdfCount = 0;
        int reportPdfCount = 0;
        for (PdfEntry entry : pdfEntries) {
            String id = "import_file_" + UUID.randomUUID();
            String title = truthy(entry.meta().get("title")) ? str(entry.meta().get("title"))
                    : ("paper_pdf".equals(entry.kind()) ? "导入组卷" : "导入报告");
            title = str(applyImportNames(title, aliases));
            String rawStudent = str(entry.meta().get("student"));
            String student = rawStudent.isEmpty() ? ""
                    : (importedStudentNames.containsKey(rawStudent) ? importedStudentNames.get(rawStudent)
                    : str(applyImportNames(rawStudent, aliases)));
            Map<String, Object> doc = new LinkedHashMap<>();
            doc.put("_id", id);
            doc.put("ownerId", ownerId);
            doc.put("kind", entry.kind());
            doc.put("title", title);
            doc.put("name", title + ".pdf");
            doc.put("student", student);
            doc.put("date", truthy(entry.meta().get("date")) ? entry.meta().get("date") : "");
            doc.put("period", entry.meta().get("period") instanceof Map<?, ?> ? deepCopy(entry.meta().get("period")) : new LinkedHashMap<>());
            doc.put("createdAt", new Date());
            doc.put("data", new Binary(entry.data()));
            doc.put("importedFrom", baseImportedFrom(exportId, manifest));
            mongo.collection("imported_files").insertOne(BsonValues.toDocument(doc));
            if ("paper_pdf".equals(entry.kind())) paperPdfCount++;
            else reportPdfCount++;
            importedFileCount++;
        }

        Map<String, Object> counts = new LinkedHashMap<>();
        counts.put("students", studentCount);
        counts.put("cards", cardCount);
        counts.put("profiles", profileCount);
        counts.put("papers", paperStructuredCount + paperPdfCount);
        counts.put("reports", reportStructuredCount + reportPdfCount);
        counts.put("documents", otherDocumentCount);
        counts.put("importedFiles", importedFileCount);
        counts.put("pdfs", importedFileCount);
        counts.put("paperRecords", paperStructuredCount);
        counts.put("reportRecords", reportStructuredCount);

        Map<String, Object> importRecord = new LinkedHashMap<>();
        importRecord.put("ownerId", ownerId);
        importRecord.put("exportId", exportId);
        importRecord.put("importedAt", new Date());
        importRecord.put("counts", counts);
        importRecord.put("renamedStudents", renamedStudents);
        importRecord.put("skippedCards", skippedCards);
        String trimmedFileName = fileName == null ? "" : fileName.trim();
        importRecord.put("fileName", trimmedFileName.length() > 200 ? trimmedFileName.substring(0, 200) : trimmedFileName);
        importRecord.put("exportedAt", truthy(manifest.get("exportedAt")) ? manifest.get("exportedAt") : "");
        Map<String, Object> manifestSourceAccount = asMap(manifest.get("sourceAccount"));
        if (manifestSourceAccount != null) {
            Map<String, Object> source = new LinkedHashMap<>();
            source.put("accountId", manifestSourceAccount.get("accountId"));
            source.put("displayName", truthy(manifestSourceAccount.get("displayName")) ? manifestSourceAccount.get("displayName") : "");
            importRecord.put("sourceAccount", source);
        } else {
            importRecord.put("sourceAccount", null);
        }
        Map<String, Object> importedBy = new LinkedHashMap<>();
        importedBy.put("accountId", sourceAccount == null ? null : sourceAccount.get("accountId"));
        importedBy.put("displayName", sourceAccount == null ? "" : Values.text(sourceAccount.get("displayName")));
        importRecord.put("importedBy", importedBy);
        mongo.collection("data_imports").insertOne(BsonValues.toDocument(importRecord));

        Map<String, Object> auditDetails = new LinkedHashMap<>();
        auditDetails.put("exportId", exportId);
        auditDetails.put("counts", counts);
        auditDetails.put("renamedStudents", renamedStudents);
        logAudit("data_imported", sourceAccount, auditDetails);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("exportId", exportId);
        result.put("counts", counts);
        result.put("renamedStudents", renamedStudents);
        result.put("skippedCards", skippedCards);
        return result;
    }

    // ================= 直接复制给账号 =================

    public Map<String, Object> transferToAccount(String sourceOwnerId, Map<String, Object> selection,
                                                  String targetUserId, Map<String, Object> actor) {
        String requested = targetUserId == null ? "" : targetUserId;
        Document target = mongo.collection("users").find(Filters.and(Filters.eq("id", requested),
                Filters.eq("status", "active"))).first();
        if (target == null) throw new IllegalArgumentException("目标账号不存在或不是已启用状态");
        String targetId = str(target.get("id"));
        if (targetId.equals(sourceOwnerId)) throw new IllegalArgumentException("不能把数据复制给自己");
        Map<String, Object> selectionForExport = new LinkedHashMap<>(selection == null ? new LinkedHashMap<>() : selection);
        selectionForExport.remove("targetUserId");
        DataExportService.ExportResult pkg = exports.buildExportPackage(sourceOwnerId,
                BsonValues.toDocument(selectionForExport), actor);
        Map<String, Object> imported = importExportPackage(targetId, pkg.buffer(), actor, null, "");
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("exportId", pkg.manifest().get("exportId"));
        details.put("targetAccountId", target.get("accountId"));
        details.put("targetDisplayName", truthy(target.get("displayName")) ? target.get("displayName") : "");
        details.put("counts", imported.get("counts"));
        logAudit("data_transferred", actor, details);
        Map<String, Object> result = new LinkedHashMap<>(imported);
        result.put("targetAccountId", target.get("accountId"));
        result.put("targetDisplayName", truthy(target.get("displayName")) ? target.get("displayName") : "");
        return result;
    }

    // ================= 辅助 =================

    private static List<Object> filterByExplicitOrStudent(List<Object> list, boolean hasSelection, boolean explicit,
                                                          Set<String> idSet, String prefix,
                                                          Predicate<Map<String, Object>> matchesSelectedStudents) {
        if (!hasSelection) return new ArrayList<>(list);
        List<Object> out = new ArrayList<>();
        if (explicit) {
            for (int index = 0; index < list.size(); index++) {
                if (idSet.contains(importGroupId(list.get(index), index, prefix))) out.add(list.get(index));
            }
            return out;
        }
        for (Object rawObj : list) {
            if (matchesSelectedStudents.test(asMap(rawObj))) out.add(rawObj);
        }
        return out;
    }

    private Map<String, Object> baseImportedFrom(String exportId, Map<String, Object> manifest) {
        Map<String, Object> importedFrom = new LinkedHashMap<>();
        importedFrom.put("exportId", exportId);
        importedFrom.put("exportedAt", truthy(manifest.get("exportedAt")) ? manifest.get("exportedAt") : "");
        Map<String, Object> sourceAccount = asMap(manifest.get("sourceAccount"));
        importedFrom.put("sourceAccountId", sourceAccount == null ? null : sourceAccount.get("accountId"));
        return importedFrom;
    }

    private void logAudit(String event, Map<String, Object> actor, Map<String, Object> details) {
        try {
            Map<String, Object> audit = new LinkedHashMap<>();
            audit.put("event", event);
            audit.put("actorId", actor != null && actor.get("id") != null ? Values.text(actor.get("id")) : "");
            audit.put("actorAccountId", actor == null ? null : actor.get("accountId"));
            audit.put("actorDisplayName", actor == null ? "" : Values.text(actor.get("displayName")));
            audit.put("details", details);
            audit.put("at", new Date());
            mongo.collection("data_audit_log").insertOne(BsonValues.toDocument(audit));
        } catch (Exception ignored) {
        }
    }

    private static Map<String, byte[]> readZip(byte[] buffer) {
        if (buffer == null || buffer.length == 0) throw new IllegalArgumentException("不是有效的导出包（找不到 ZIP 目录）");
        Map<String, byte[]> entries = new LinkedHashMap<>();
        try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(buffer))) {
            ZipEntry entry;
            while ((entry = zip.getNextEntry()) != null) {
                if (!entry.isDirectory()) entries.put(entry.getName(), zip.readAllBytes());
                zip.closeEntry();
            }
        } catch (IOException error) {
            throw new IllegalArgumentException("不是有效的导出包（找不到 ZIP 目录）");
        }
        if (entries.isEmpty()) throw new IllegalArgumentException("不是有效的导出包（找不到 ZIP 目录）");
        return entries;
    }

    private static Map<String, Object> readManifest(Map<String, byte[]> zip) {
        byte[] entry = zip.get("manifest.json");
        if (entry == null) throw new IllegalArgumentException("导出包缺少 manifest.json");
        Map<String, Object> manifest;
        try {
            manifest = asMap(MAPPER.readValue(entry, Object.class));
        } catch (Exception error) {
            throw new IllegalArgumentException("导出包 manifest.json 格式无效");
        }
        if (manifest == null || !"cuoti-export".equals(str(manifest.get("format"))) || !supportedVersion(manifest.get("version"))) {
            throw new IllegalArgumentException("不支持的导出包格式");
        }
        return manifest;
    }

    private static boolean supportedVersion(Object value) {
        if (value instanceof Number number) {
            double version = number.doubleValue();
            return version == 1 || version == 2;
        }
        if (value == null) return false;
        try {
            double version = Double.parseDouble(String.valueOf(value).trim());
            return version == 1 || version == 2;
        } catch (Exception ignored) {
            return false;
        }
    }

    private static List<Object> readJsonList(Map<String, byte[]> zip, String name) {
        byte[] entry = zip.get(name);
        if (entry == null) return new ArrayList<>();
        try {
            Object value = MAPPER.readValue(entry, Object.class);
            if (!(value instanceof List<?> list)) throw new IllegalArgumentException(name + " 格式无效");
            return new ArrayList<>(list);
        } catch (IllegalArgumentException error) {
            if (error.getMessage() != null && error.getMessage().endsWith("格式无效")) throw error;
            throw new IllegalArgumentException(name + " 格式无效");
        } catch (Exception error) {
            throw new IllegalArgumentException(name + " 格式无效");
        }
    }

    private static String importGroupId(Object rawObj, int index, String prefix) {
        Map<String, Object> raw = asMap(rawObj);
        if (raw != null) {
            if (truthy(raw.get("exportId"))) return str(raw.get("exportId"));
            if (truthy(raw.get("sourceId"))) return str(raw.get("sourceId"));
        }
        return prefix + "-" + (index + 1);
    }

    private static Object applyImportNames(Object value, List<String[]> aliases) {
        if (aliases.isEmpty()) return deepCopy(value);
        if (value instanceof String text) {
            String next = text;
            for (String[] alias : aliases) {
                if (!alias[0].isEmpty() && next.contains(alias[0])) next = next.replace(alias[0], alias[1]);
            }
            return next;
        }
        if (value instanceof List<?> list) {
            List<Object> out = new ArrayList<>();
            for (Object item : list) out.add(applyImportNames(item, aliases));
            return out;
        }
        if (value instanceof Map<?, ?> map) {
            Map<String, Object> out = new LinkedHashMap<>();
            for (Map.Entry<?, ?> entry : map.entrySet()) {
                out.put(String.valueOf(entry.getKey()), applyImportNames(entry.getValue(), aliases));
            }
            return out;
        }
        return value;
    }

    private static Map<String, Object> copyWithout(Map<String, Object> raw, String... removed) {
        Set<String> skip = Set.of(removed);
        Map<String, Object> out = new LinkedHashMap<>();
        for (Map.Entry<String, Object> entry : raw.entrySet()) {
            if (skip.contains(entry.getKey())) continue;
            out.put(entry.getKey(), deepCopy(entry.getValue()));
        }
        return out;
    }

    @SuppressWarnings("unchecked")
    private static Object deepCopy(Object value) {
        if (value instanceof Map<?, ?> map) {
            Map<String, Object> out = new LinkedHashMap<>();
            for (Map.Entry<?, ?> entry : map.entrySet()) out.put(String.valueOf(entry.getKey()), deepCopy(entry.getValue()));
            return out;
        }
        if (value instanceof List<?> list) {
            List<Object> out = new ArrayList<>();
            for (Object item : list) out.add(deepCopy(item));
            return out;
        }
        return value;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> asMap(Object value) {
        return value instanceof Map<?, ?> map ? (Map<String, Object>) map : null;
    }

    private static List<String> stringArray(Object value) {
        LinkedHashSet<String> out = new LinkedHashSet<>();
        if (value instanceof List<?> list) {
            for (Object item : list) {
                if (!truthy(item)) continue;
                String text = String.valueOf(item).trim();
                if (!text.isEmpty()) out.add(text);
            }
        }
        return new ArrayList<>(out);
    }

    private static String str(Object value) {
        return value == null ? "" : String.valueOf(value);
    }

    private static boolean truthy(Object value) {
        return Values.truthy(value);
    }

    private static boolean isPdf(byte[] data) {
        return data != null && data.length >= 5 && data[0] == '%' && data[1] == 'P' && data[2] == 'D' && data[3] == 'F' && data[4] == '-';
    }
}
