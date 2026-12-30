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
import java.text.Collator;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Comparator;
import java.util.Date;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 后台数据导出包（cuoti-export v2 ZIP）生成器。
 * <p>
 * 与 Node lib/data-transfer.js 的 buildExportPackage 对齐：学生、题卡、组卷、报告可任意混选，
 * 支持自定义导出字段（必填字段始终保留）、匿名学生名与隐藏字段（privacy），
 * 并生成 students.json、cards.json、profile-analyses.json、papers.json、reports.json、documents.json、
 * imported-files.json、随附组卷/报告 PDF、题卡图片、导入 PDF 及 manifest/README。
 * 导出包可由 Java 导入服务还原；无学生等结构化数据时退化为 PDF-only 包。
 */
@Service
public class DataExportService {

    public record ExportResult(byte[] buffer, Map<String, Object> manifest) {
    }

    private record ImageData(String mime, String ext, byte[] data) {
    }

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final Pattern DATA_URL = Pattern.compile("^data:([^;,]+)?;base64,([\\s\\S]*)$", Pattern.CASE_INSENSITIVE);
    private static final Pattern UNSAFE_IMAGE_EXT = Pattern.compile("[^a-z0-9.+-]");
    private static final String NOTE = "选择学生导出的完整资料包包含 students.json、cards.json、papers.json、reports.json、"
            + "profile-analyses.json、documents.json 和 imported-files.json，可导入还原为独立副本；"
            + "只单独选择组卷或报告时仍只导出 PDF，只读查看，不包含可编辑源数据。";

    private final MongoService mongo;
    private final PdfService pdfService;
    private final ExportFieldGroups exportFields;

    public DataExportService(MongoService mongo, PdfService pdfService, ExportFieldGroups exportFields) {
        this.mongo = mongo;
        this.pdfService = pdfService;
        this.exportFields = exportFields;
    }

    /**
     * 数据导出可选内容清单（Node data-transfer.js 的 exportCatalog）：
     * Vue 后台任务页用它列出学生与各类资料数量；Mongo 不可用时返回空清单（与 Node 一致）。
     */
    public Map<String, Object> exportCatalog(String ownerId) {
        Map<String, Object> out = new LinkedHashMap<>();
        List<Map<String, Object>> emptyStudents = new ArrayList<>();
        if (!mongo.ready()) {
            out.put("fields", exportFields.groups());
            out.put("students", emptyStudents);
            out.put("cards", new ArrayList<>());
            out.put("papers", new ArrayList<>());
            out.put("reports", new ArrayList<>());
            out.put("importedFiles", new ArrayList<>());
            out.put("profiles", new ArrayList<>());
            return out;
        }
        List<Document> students = new ArrayList<>();
        mongo.collection("students").find(Filters.eq("ownerId", ownerId)).sort(Sorts.ascending("name")).forEach(students::add);
        List<Document> cards = new ArrayList<>();
        mongo.collection("cards").find(Filters.eq("ownerId", ownerId))
                .sort(Sorts.orderBy(Sorts.descending("date"), Sorts.descending("createdAt"))).forEach(cards::add);
        List<Document> papers = new ArrayList<>();
        mongo.collection("papers").find(Filters.eq("ownerId", ownerId))
                .sort(Sorts.descending("createdAt")).forEach(papers::add);
        List<Document> reports = new ArrayList<>();
        mongo.collection("documents").find(Filters.and(Filters.eq("ownerId", ownerId), Filters.eq("type", "学习报告")))
                .sort(Sorts.descending("updatedAt")).forEach(reports::add);
        List<Document> importedFiles = new ArrayList<>();
        mongo.collection("imported_files").find(Filters.eq("ownerId", ownerId))
                .projection(new Document("data", 0)).sort(Sorts.descending("createdAt")).forEach(importedFiles::add);
        List<Document> profiles = new ArrayList<>();
        mongo.collection("documents").find(Filters.and(Filters.eq("ownerId", ownerId), Filters.eq("type", "学生画像分析")))
                .sort(Sorts.descending("createdAt")).forEach(profiles::add);
        List<Document> allDocuments = new ArrayList<>();
        mongo.collection("documents").find(Filters.eq("ownerId", ownerId))
                .sort(Sorts.orderBy(Sorts.descending("updatedAt"), Sorts.descending("createdAt")))
                .forEach(allDocuments::add);

        Map<String, Document> studentByName = new LinkedHashMap<>();
        for (Document student : students) {
            Object name = student.get("name");
            if (name != null && !studentByName.containsKey(String.valueOf(name))) {
                studentByName.put(String.valueOf(name), student);
            }
        }
        List<Document> profileDocs = new ArrayList<>();
        List<Document> otherStudentDocs = new ArrayList<>();
        for (Document doc : allDocuments) {
            String type = BsonValues.text(doc.get("type"));
            if ("学生画像分析".equals(type)) profileDocs.add(doc);
            else if (!BsonValues.text(doc.get("student")).isEmpty() && !"学习报告".equals(type)) otherStudentDocs.add(doc);
        }

        List<Map<String, Object>> studentViews = new ArrayList<>();
        for (Document student : students) {
            String name = BsonValues.text(student.get("name"));
            Set<String> wrongIds = new HashSet<>();
            int wrongCount = 0;
            for (Document card : cards) {
                if (name.equals(BsonValues.text(card.get("student"))) && !"similar".equals(card.get("type"))) {
                    wrongCount++;
                    wrongIds.add(BsonValues.idString(card.get("_id")));
                }
            }
            int similarCount = 0;
            for (Document card : cards) {
                if (!"similar".equals(card.get("type"))) continue;
                boolean linked = name.equals(BsonValues.text(card.get("student")));
                if (!linked && card.get("relatedWrongIds") instanceof List<?> related) {
                    for (Object id : related) {
                        if (wrongIds.contains(BsonValues.idString(id))) {
                            linked = true;
                            break;
                        }
                    }
                }
                if (linked) similarCount++;
            }
            int paperCount = 0;
            for (Document paper : papers) {
                if (relatedPaperNames(paper).contains(name)) paperCount++;
            }
            int reportCount = 0;
            for (Document report : reports) if (name.equals(BsonValues.text(report.get("student")))) reportCount++;
            int profileCount = 0;
            for (Document profile : profileDocs) if (name.equals(BsonValues.text(profile.get("student")))) profileCount++;
            int documentCount = 0;
            for (Document doc : otherStudentDocs) if (name.equals(BsonValues.text(doc.get("student")))) documentCount++;
            int importedCount = 0;
            for (Document file : importedFiles) if (name.equals(BsonValues.text(file.get("student")))) importedCount++;

            Map<String, Object> view = new LinkedHashMap<>();
            view.put("id", BsonValues.idString(student.get("_id")));
            view.put("name", name);
            view.put("grade", BsonValues.text(student.get("grade")));
            view.put("group", BsonValues.text(student.get("group")));
            view.put("cardCount", wrongCount);
            view.put("wrongCardCount", wrongCount);
            view.put("similarCardCount", similarCount);
            view.put("paperCount", paperCount);
            view.put("reportCount", reportCount);
            view.put("profileCount", profileCount);
            view.put("documentCount", documentCount);
            view.put("importedFileCount", importedCount);
            studentViews.add(view);
        }

        List<Map<String, Object>> cardViews = new ArrayList<>();
        for (Document card : cards) {
            String studentName = BsonValues.text(card.get("student"));
            String preview = firstNonEmpty(card.get("question"), card.get("body"), "");
            preview = preview.replaceAll("[#>*_`\\[\\]()!-]", " ").replaceAll("\\s+", " ").trim();
            if (preview.length() > 90) preview = preview.substring(0, 90);
            Map<String, Object> view = new LinkedHashMap<>();
            view.put("id", BsonValues.idString(card.get("_id")));
            view.put("student", studentName);
            view.put("date", BsonValues.text(card.get("date")));
            view.put("type", "similar".equals(card.get("type")) ? "similar" : "wrong");
            view.put("grade", gradeOf(studentByName, studentName, card.get("grade")));
            view.put("group", groupOf(studentByName, studentName));
            view.put("topic", BsonValues.text(card.get("topic")));
            view.put("point", BsonValues.text(card.get("point")));
            view.put("cause", BsonValues.text(card.get("cause")));
            view.put("difficulty", BsonValues.text(card.get("difficulty")));
            view.put("status", BsonValues.text(card.get("status")));
            view.put("tags", card.get("tags") instanceof List<?> tags ? tags : new ArrayList<>());
            Object meta = card.get("meta");
            String source = truthy(card.get("source")) ? BsonValues.text(card.get("source"))
                    : (meta instanceof Map<?, ?> map ? BsonValues.text(map.get("source")) : "");
            view.put("source", source);
            view.put("preview", preview);
            view.put("imageCount", card.get("images") instanceof List<?> images ? images.size() : 0);
            cardViews.add(view);
        }

        List<Map<String, Object>> paperViews = new ArrayList<>();
        for (Document paper : papers) {
            String student = BsonValues.text(paper.get("student"));
            Map<String, Object> view = new LinkedHashMap<>();
            view.put("id", BsonValues.idString(paper.get("_id")));
            view.put("title", firstNonEmpty(paper.get("title"), "未命名组卷"));
            view.put("date", BsonValues.text(paper.get("date")));
            view.put("student", student);
            view.put("grade", gradeOf(studentByName, student, null));
            view.put("group", groupOf(studentByName, student));
            view.put("itemCount", paper.get("items") instanceof List<?> items ? items.size() : 0);
            paperViews.add(view);
        }

        List<Map<String, Object>> reportViews = new ArrayList<>();
        for (Document report : reports) {
            Document data = report.get("data") instanceof Document d ? d : new Document();
            String student = BsonValues.text(report.get("student"));
            Map<String, Object> view = new LinkedHashMap<>();
            view.put("id", BsonValues.idString(report.get("_id")));
            view.put("title", firstNonEmpty(report.get("title"), data.get("title"), "学习报告"));
            view.put("student", student);
            view.put("grade", gradeOf(studentByName, student, null));
            view.put("group", groupOf(studentByName, student));
            view.put("period", jsDefaultValue(truthy(report.get("period")) ? report.get("period") : data.get("period"),
                    new LinkedHashMap<>()));
            view.put("createdAt", jsDefaultValue(report.get("createdAt"), ""));
            reportViews.add(view);
        }

        List<Map<String, Object>> importedViews = new ArrayList<>();
        for (Document file : importedFiles) {
            Map<String, Object> view = new LinkedHashMap<>();
            view.put("id", BsonValues.idString(file.get("_id")));
            view.put("kind", BsonValues.text(file.get("kind")));
            view.put("name", BsonValues.text(file.get("name")));
            view.put("title", BsonValues.text(file.get("title")));
            view.put("student", BsonValues.text(file.get("student")));
            view.put("createdAt", jsDefaultValue(file.get("createdAt"), ""));
            importedViews.add(view);
        }

        List<Map<String, Object>> profileViews = new ArrayList<>();
        for (Document profile : profiles) {
            Document result = profile.get("result") instanceof Document d ? d : new Document();
            String summary = firstNonEmpty(profile.get("summary"), result.get("summary"), "");
            if (summary.length() > 160) summary = summary.substring(0, 160);
            Map<String, Object> view = new LinkedHashMap<>();
            view.put("id", BsonValues.idString(profile.get("_id")));
            view.put("title", firstNonEmpty(profile.get("title"), "学生画像分析"));
            view.put("student", BsonValues.text(profile.get("student")));
            view.put("grade", BsonValues.text(profile.get("grade")));
            view.put("confidence", firstNonEmpty(profile.get("confidence"), result.get("confidence"), ""));
            view.put("summary", summary);
            view.put("createdAt", jsDefaultValue(profile.get("createdAt"), ""));
            view.put("updatedAt", jsDefaultValue(profile.get("updatedAt"), ""));
            profileViews.add(view);
        }

        out.put("fields", exportFields.groups());
        out.put("students", studentViews);
        out.put("cards", cardViews);
        out.put("papers", paperViews);
        out.put("reports", reportViews);
        out.put("importedFiles", importedViews);
        out.put("profiles", profileViews);
        return out;
    }

    private static Set<String> relatedPaperNames(Document paper) {
        Set<String> names = new LinkedHashSet<>();
        names.add(BsonValues.text(paper.get("student")).trim());
        if (paper.get("items") instanceof List<?> items) {
            for (Object raw : items) {
                if (raw instanceof Map<?, ?> item) names.add(BsonValues.text(item.get("student")).trim());
            }
        }
        names.remove("");
        return names;
    }

    private static String gradeOf(Map<String, Document> studentByName, String name, Object fallback) {
        if (truthy(fallback)) return BsonValues.text(fallback);
        Document student = studentByName.get(name);
        if (student == null) return "";
        return BsonValues.text(student.get("grade"));
    }

    private static String groupOf(Map<String, Document> studentByName, String name) {
        Document student = studentByName.get(name);
        return student == null ? "" : BsonValues.text(student.get("group"));
    }

    /**
     * 生成 cuoti-export v2 导出包（与 Node buildExportPackage 对齐）：
     * 学生/题卡/组卷/报告任意混选、自定义字段（必填字段保留）、隐私（匿名与隐藏字段）、
     * 匿名姓名改写、题卡正文按字段过滤、PDF 匿名、manifest 与 README 说明。
     */
    private static final Pattern BODY_FIRST = Pattern.compile("^##\\s+", Pattern.MULTILINE);
    private static final Pattern BODY_SECTION = Pattern.compile("^##\\s+([^\\n]+)\\n?", Pattern.MULTILINE);
    private static final Pattern BODY_ANSWER_REMOVE = Pattern.compile("\\*\\*答案：\\*\\*[^\\n]*\\n?");
    private static final Pattern BODY_SIGNAL_REMOVE = Pattern.compile("^- 识别信号：.*(?:\\n|$)", Pattern.MULTILINE);
    private static final Pattern BODY_IMAGE_REMOVE = Pattern.compile("!\\[[^\\]]*\\]\\([^)]*\\)\\n?");
    private static final Pattern MY_ANSWER_RE = Pattern.compile("\\*\\*我的答案：\\*\\*\\s*([\\s\\S]*?)(?=\\n\\s*\\n|\\n\\*\\*正确答案：\\*\\*|$)");
    private static final Pattern CORRECT_ANSWER_RE = Pattern.compile("\\*\\*正确答案：\\*\\*\\s*([\\s\\S]*?)$");
    private static final Pattern ANSWER_MARKER = Pattern.compile("\\*\\*我的答案：\\*\\*|\\*\\*正确答案：\\*\\*");

    private record CardBodyParts(String prefix, List<String[]> sections) {
    }

    /** Node selectedExportFields：未传 fields 时返回全部字段；必填字段总是保留；card.content 展开为四个内容字段。 */
    private Set<String> selectedExportFieldSet(Object value) {
        List<Map<String, Object>> list = exportFields.fieldList();
        LinkedHashSet<String> all = new LinkedHashSet<>();
        for (Map<String, Object> field : list) all.add(BsonValues.text(field.get("key")));
        if (!(value instanceof List<?> raw)) return all;
        LinkedHashSet<String> keys = new LinkedHashSet<>();
        for (Object item : raw) {
            String key = BsonValues.text(item).trim();
            if (!key.isEmpty()) keys.add(key);
        }
        if (keys.contains("card.content")) {
            keys.add("card.question");
            keys.add("card.myAnswer");
            keys.add("card.correctAnswer");
            keys.add("card.analysis");
        }
        LinkedHashSet<String> out = new LinkedHashSet<>();
        for (Map<String, Object> field : list) if (Boolean.TRUE.equals(field.get("required"))) out.add(BsonValues.text(field.get("key")));
        for (String key : keys) if (all.contains(key)) out.add(key);
        return out;
    }

    private Set<String> effectiveFields(Document sel) {
        Set<String> fields = selectedExportFieldSet(sel.get("fields"));
        LinkedHashSet<String> effective = new LinkedHashSet<>(fields);
        if (sel.get("privacy") instanceof Map<?, ?> privacy) {
            Map<String, String> hideMap = new LinkedHashMap<>();
            hideMap.put("hideGrade", "student.grade");
            hideMap.put("hideGroup", "student.group");
            hideMap.put("hideQuestion", "card.question");
            hideMap.put("hideMyAnswer", "card.myAnswer");
            hideMap.put("hideCorrectAnswer", "card.correctAnswer");
            hideMap.put("hideAnalysis", "card.analysis");
            hideMap.put("hideImages", "card.images");
            hideMap.put("hidePoint", "card.point");
            hideMap.put("hideCause", "card.cause");
            hideMap.put("hideDifficulty", "card.difficulty");
            hideMap.put("hideDate", "card.date");
            for (Map.Entry<String, String> entry : hideMap.entrySet()) {
                if (Boolean.TRUE.equals(privacy.get(entry.getKey()))) effective.remove(entry.getValue());
            }
        }
        return effective;
    }

    private static String aliasForName(Map<String, String> aliases, Object nameValue) {
        String original = BsonValues.text(nameValue).trim();
        if (original.isEmpty()) return "";
        String existing = aliases.get(original);
        if (existing != null) return existing;
        String alias = "匿名学生" + (aliases.size() + 1);
        aliases.put(original, alias);
        return alias;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> mapCast(Object value) {
        return value instanceof Map<?, ?> map ? (Map<String, Object>) map : new LinkedHashMap<>();
    }

    private static Object replaceNamesDeep(Object value, Map<String, String> aliases) {
        if (value instanceof String text) {
            String next = text;
            for (Map.Entry<String, String> alias : aliases.entrySet()) {
                if (!alias.getKey().isEmpty() && next.contains(alias.getKey())) next = next.replace(alias.getKey(), alias.getValue());
            }
            return next;
        }
        if (value instanceof List<?> list) {
            List<Object> out = new ArrayList<>();
            for (Object item : list) out.add(replaceNamesDeep(item, aliases));
            return out;
        }
        if (value instanceof Map<?, ?> map) {
            Map<String, Object> out = new LinkedHashMap<>();
            for (Map.Entry<?, ?> entry : map.entrySet()) out.put(String.valueOf(entry.getKey()), replaceNamesDeep(entry.getValue(), aliases));
            return out;
        }
        return value;
    }

    private static String exportNameFor(Object rawName, Map<String, String> exportedNameBySource,
                                        Map<String, String> aliases, boolean showStudentName) {
        String original = BsonValues.text(rawName).trim();
        if (original.isEmpty()) return "";
        if (exportedNameBySource.containsKey(original)) return exportedNameBySource.get(original);
        return showStudentName ? original : aliasForName(aliases, original);
    }

    private static String addExportStudent(Document student, boolean synthetic, List<Map<String, Object>> exportStudents,
                                           Map<String, String> studentExportByName, Map<String, String> aliases,
                                           boolean showStudentName, boolean includeGrade, boolean includeGroup) {
        String sourceName = BsonValues.text(student.get("name")).trim();
        if (sourceName.isEmpty()) return "";
        if (studentExportByName.containsKey(sourceName)) return studentExportByName.get(sourceName);
        String name = showStudentName ? sourceName : aliasForName(aliases, sourceName);
        String exportId = "student-" + (exportStudents.size() + 1);
        Map<String, Object> record = new LinkedHashMap<>();
        record.put("exportId", exportId);
        if (showStudentName) record.put("sourceId", student.get("_id") != null ? BsonValues.idString(student.get("_id")) : "");
        record.put("name", name);
        if (includeGrade) record.put("grade", BsonValues.text(student.get("grade")));
        if (includeGroup) record.put("group", BsonValues.text(student.get("group")));
        if (!synthetic) {
            if (includeGroup) record.put("class_name", BsonValues.text(student.get("class_name")));
            record.put("created_at", jsDefaultValue(student.get("created_at"), ""));
        }
        exportStudents.add(record);
        studentExportByName.put(sourceName, exportId);
        return exportId;
    }

    private static CardBodyParts splitCardBody(String body) {
        String text = body == null ? "" : body;
        Matcher first = BODY_FIRST.matcher(text);
        if (!first.find()) return new CardBodyParts(text.trim(), new ArrayList<>());
        String prefix = text.substring(0, first.start()).trim();
        String rest = text.substring(first.start());
        List<String[]> sections = new ArrayList<>();
        Matcher matcher = BODY_SECTION.matcher(rest);
        String lastName = null;
        int lastStart = -1;
        while (matcher.find()) {
            if (lastName != null) sections.add(new String[]{lastName, rest.substring(lastStart, matcher.start()).trim()});
            lastName = matcher.group(1).trim();
            lastStart = matcher.end();
        }
        if (lastName != null) sections.add(new String[]{lastName, rest.substring(lastStart).trim()});
        return new CardBodyParts(prefix, sections);
    }

    private static String filterWrongCardBody(String body, Set<String> fields) {
        String text = body == null ? "" : body;
        if (text.isEmpty()) return "";
        boolean hasContent = false;
        for (String key : List.of("card.question", "card.myAnswer", "card.correctAnswer", "card.analysis")) {
            if (fields.contains(key)) hasContent = true;
        }
        if (!hasContent) return "";
        CardBodyParts bodyParts = splitCardBody(text);
        List<String> parts = new ArrayList<>();
        if (!bodyParts.prefix().isEmpty()) parts.add(bodyParts.prefix());
        for (String[] section : bodyParts.sections()) {
            String heading = section[0];
            String content = section[1];
            if ("原题".equals(heading)) {
                Matcher markerMatcher = ANSWER_MARKER.matcher(content);
                int marker = markerMatcher.find() ? markerMatcher.start() : -1;
                String questionPart = (marker >= 0 ? content.substring(0, marker) : content).trim();
                String myAnswer = "";
                String correctAnswer = "";
                Matcher my = MY_ANSWER_RE.matcher(content);
                if (my.find()) myAnswer = my.group(1);
                Matcher correct = CORRECT_ANSWER_RE.matcher(content);
                if (correct.find()) correctAnswer = correct.group(1);
                List<String> chunks = new ArrayList<>();
                if (fields.contains("card.question")) chunks.add(questionPart);
                if (fields.contains("card.myAnswer")) chunks.add("**我的答案：** " + myAnswer.trim());
                if (fields.contains("card.correctAnswer")) chunks.add("**正确答案：** " + correctAnswer.trim());
                List<String> nonEmpty = new ArrayList<>();
                for (String chunk : chunks) if (!chunk.isEmpty()) nonEmpty.add(chunk);
                if (!nonEmpty.isEmpty()) parts.add("## " + heading + "\n\n" + String.join("\n\n", nonEmpty));
                continue;
            }
            if ("解题过程".equals(heading)) {
                if (!fields.contains("card.analysis")) continue;
                if (!fields.contains("card.correctAnswer")) content = BODY_ANSWER_REMOVE.matcher(content).replaceAll("").trim();
                if (!content.isEmpty()) parts.add("## " + heading + "\n\n" + content);
                continue;
            }
            if ("补充备注".equals(heading)) {
                if (!fields.contains("card.analysis")) continue;
                if (!content.isEmpty()) parts.add("## " + heading + "\n\n" + content);
                continue;
            }
            if ("错因".equals(heading) && !fields.contains("card.cause")) continue;
            if ("来源".equals(heading) && !fields.contains("card.source")) continue;
            if ("总结".equals(heading) && (!fields.contains("card.point") || !fields.contains("card.topic"))) {
                content = BODY_SIGNAL_REMOVE.matcher(content).replaceAll("").trim();
            }
            if (!content.isEmpty()) parts.add("## " + heading + "\n\n" + content);
        }
        String result = String.join("\n\n", parts);
        if (!fields.contains("card.images")) result = BODY_IMAGE_REMOVE.matcher(result).replaceAll("");
        return result.trim();
    }

    private static String buildSimilarCardBody(Map<String, Object> record, Set<String> fields) {
        List<String> parts = new ArrayList<>();
        if (fields.contains("card.question")) {
            parts.add("## 原题\n\n" + (truthy(record.get("question")) ? BsonValues.text(record.get("question")) : "（见题图）"));
        }
        if (fields.contains("card.analysis")) {
            if (truthy(record.get("analysis"))) parts.add("## 解题过程\n\n" + BsonValues.text(record.get("analysis")));
            if (truthy(record.get("similarity"))) parts.add("## 相似点\n\n- " + BsonValues.text(record.get("similarity")));
            if (truthy(record.get("notes"))) parts.add("## 补充备注\n\n" + BsonValues.text(record.get("notes")));
        }
        if (fields.contains("card.correctAnswer") && truthy(record.get("answer"))) parts.add("## 答案\n\n" + BsonValues.text(record.get("answer")));
        if (fields.contains("card.source") && truthy(record.get("source"))) parts.add("## 来源\n\n" + BsonValues.text(record.get("source")));
        String result = String.join("\n\n", parts);
        if (!fields.contains("card.images")) result = BODY_IMAGE_REMOVE.matcher(result).replaceAll("");
        return result;
    }

    /**
     * 数据导出包（Node lib/data-transfer.js buildExportPackage 的完整 Java 迁移）：
     * 支持按学生/题卡/组卷/报告任意组合与混选、fields 自定义字段、privacy 匿名/隐藏字段；
     * 选择学生时导出可还原的结构化资料包（学生/题卡/画像/组卷/报告/文档/导入文件 + PDF），
     * 只选题卡或只选组卷/报告时不产生结构化数据（由调用方按 hasStructured 决定文件名/路由）。
     */
    public ExportResult buildExportPackage(String ownerId, Document selection, Map<String, Object> sourceAccount) {
        Document sel = selection == null ? new Document() : selection;
        List<String> selectedStudentIds = stringArray(sel.get("studentIds"));
        List<String> selectedCardIds = stringArray(sel.get("cardIds"));
        List<String> selectedPaperIds = stringArray(sel.get("paperIds"));
        List<String> selectedReportIds = stringArray(sel.get("reportIds"));
        Set<String> effectiveFields = effectiveFields(sel);
        Map<String, Object> privacyInput = sel.get("privacy") instanceof Map<?, ?> pm ? toStringMap(pm) : null;
        boolean showStudentName = privacyInput != null ? !Boolean.TRUE.equals(privacyInput.get("anonymizeName"))
                : effectiveFields.contains("student.name");
        boolean includeGrade = effectiveFields.contains("student.grade");
        boolean includeGroup = effectiveFields.contains("student.group");
        if (selectedStudentIds.isEmpty() && selectedCardIds.isEmpty() && selectedPaperIds.isEmpty() && selectedReportIds.isEmpty()) {
            throw new IllegalArgumentException("请至少选择一名学生、一道错题、一份组卷或一份报告");
        }
        boolean includeStudentCards = !Boolean.FALSE.equals(sel.get("includeStudentCards"));
        boolean includeRelatedStructured = hasValue(sel, "includeStudentRelated")
                ? !Boolean.FALSE.equals(sel.get("includeStudentRelated")) : includeStudentCards;
        boolean includeStudentProfiles = hasValue(sel, "includeStudentProfiles")
                ? !Boolean.FALSE.equals(sel.get("includeStudentProfiles")) : includeRelatedStructured;
        boolean includeStudentPapers = hasValue(sel, "includeStudentPapers")
                ? !Boolean.FALSE.equals(sel.get("includeStudentPapers")) : includeRelatedStructured;
        boolean includeStudentReports = hasValue(sel, "includeStudentReports")
                ? !Boolean.FALSE.equals(sel.get("includeStudentReports")) : includeRelatedStructured;
        boolean includeStudentDocuments = hasValue(sel, "includeStudentDocuments")
                ? !Boolean.FALSE.equals(sel.get("includeStudentDocuments")) : includeRelatedStructured;
        boolean includeStudentImportedFiles = hasValue(sel, "includeStudentImportedFiles")
                ? !Boolean.FALSE.equals(sel.get("includeStudentImportedFiles")) : includeRelatedStructured;
        boolean expandLinkedSimilar = !Boolean.FALSE.equals(sel.get("expandLinkedSimilar"));

        MongoCollection<Document> studentsCol = mongo.collection("students");
        MongoCollection<Document> cardsCol = mongo.collection("cards");
        MongoCollection<Document> papersCol = mongo.collection("papers");
        MongoCollection<Document> documentsCol = mongo.collection("documents");
        MongoCollection<Document> importedFilesCol = mongo.collection("imported_files");

        List<Document> students = new ArrayList<>();
        studentsCol.find(Filters.eq("ownerId", ownerId)).forEach(students::add);
        List<Document> cards = new ArrayList<>();
        cardsCol.find(Filters.eq("ownerId", ownerId)).forEach(cards::add);
        List<Document> papers = new ArrayList<>();
        papersCol.find(Filters.eq("ownerId", ownerId)).forEach(papers::add);
        List<Document> allDocuments = new ArrayList<>();
        documentsCol.find(Filters.eq("ownerId", ownerId)).forEach(allDocuments::add);

        List<Document> documents = new ArrayList<>();
        for (Document doc : allDocuments) if ("学习报告".equals(BsonValues.text(doc.get("type")))) documents.add(doc);
        List<Document> chosenStudents = new ArrayList<>();
        for (Document student : students) {
            if (selectedStudentIds.contains(BsonValues.idString(student.get("_id")))) chosenStudents.add(student);
        }
        List<String> chosenNames = new ArrayList<>();
        for (Document student : chosenStudents) {
            String name = BsonValues.text(student.get("name"));
            if (!name.isEmpty()) chosenNames.add(name);
        }
        Set<String> chosenNameSet = new LinkedHashSet<>(chosenNames);
        Set<String> chosenCardIds = new LinkedHashSet<>();
        for (Document card : cards) {
            if (chosenNameSet.contains(BsonValues.text(card.get("student")))) chosenCardIds.add(BsonValues.idString(card.get("_id")));
        }
        List<Document> chosenCards = collectExportCards(cards, selectedCardIds,
                includeStudentCards ? chosenNames : List.of(), expandLinkedSimilar);

        Map<String, Document> chosenPaperMap = new LinkedHashMap<>();
        for (Document paper : papers) {
            String pid = BsonValues.idString(paper.get("_id"));
            if (selectedPaperIds.contains(pid)
                    || (includeStudentPapers && !chosenNames.isEmpty() && paperMatchesChosenStudent(paper, chosenNameSet, chosenCardIds))) {
                chosenPaperMap.putIfAbsent(pid, paper);
            }
        }
        List<Document> chosenPapers = new ArrayList<>(chosenPaperMap.values());
        Map<String, Document> chosenReportMap = new LinkedHashMap<>();
        for (Document doc : documents) {
            String did = BsonValues.idString(doc.get("_id"));
            if (selectedReportIds.contains(did)
                    || (includeStudentReports && !chosenNames.isEmpty() && chosenNameSet.contains(BsonValues.text(doc.get("student"))))) {
                chosenReportMap.putIfAbsent(did, doc);
            }
        }
        List<Document> chosenReports = new ArrayList<>(chosenReportMap.values());
        chosenReports.sort(Comparator.comparingLong(doc ->
                BsonValues.sortMillis(truthy(doc.get("updatedAt")) ? doc.get("updatedAt") : doc.get("createdAt"))));

        List<Document> profileDocuments = new ArrayList<>();
        if (includeStudentProfiles && !chosenNames.isEmpty()) {
            for (Document doc : allDocuments) {
                if ("学生画像分析".equals(BsonValues.text(doc.get("type"))) && chosenNameSet.contains(BsonValues.text(doc.get("student")))) {
                    profileDocuments.add(doc);
                }
            }
            profileDocuments.sort((a, b) -> Long.compare(BsonValues.sortMillis(b.get("createdAt")), BsonValues.sortMillis(a.get("createdAt"))));
        }
        List<Document> otherStudentDocuments = new ArrayList<>();
        if (includeStudentDocuments && !chosenNames.isEmpty()) {
            for (Document doc : allDocuments) {
                String student = BsonValues.text(doc.get("student"));
                String type = BsonValues.text(doc.get("type"));
                if (!student.isEmpty() && chosenNameSet.contains(student) && !"学习报告".equals(type) && !"学生画像分析".equals(type)) {
                    otherStudentDocuments.add(doc);
                }
            }
            otherStudentDocuments.sort((a, b) -> Long.compare(
                    BsonValues.sortMillis(truthy(a.get("updatedAt")) ? a.get("updatedAt") : a.get("createdAt")),
                    BsonValues.sortMillis(truthy(b.get("updatedAt")) ? b.get("updatedAt") : b.get("createdAt"))));
        }
        List<Document> importedFileDocs = new ArrayList<>();
        if (includeStudentImportedFiles && !chosenNames.isEmpty()) {
            importedFilesCol.find(Filters.and(Filters.eq("ownerId", ownerId), Filters.in("student", chosenNames)))
                    .sort(Sorts.descending("createdAt")).forEach(importedFileDocs::add);
        }
        boolean selectedCardFound = false;
        for (Document card : chosenCards) if (selectedCardIds.contains(BsonValues.idString(card.get("_id")))) selectedCardFound = true;
        if ((!selectedStudentIds.isEmpty() && chosenStudents.isEmpty())
                || (!selectedCardIds.isEmpty() && !selectedCardFound)
                || (!selectedPaperIds.isEmpty() && chosenPapers.isEmpty())
                || (!selectedReportIds.isEmpty() && chosenReports.isEmpty())) {
            throw new IllegalArgumentException("所选数据不存在或不属于当前账号，请刷新页面后重试");
        }

        // 匿名映射：首次遇到某学生姓名时按顺序分配 匿名学生1、匿名学生2…
        Map<String, String> aliases = new LinkedHashMap<>();
        List<Map<String, Object>> exportStudents = new ArrayList<>();
        Map<String, String> studentExportByName = new LinkedHashMap<>();
        List<Document> sortedChosen = new ArrayList<>(chosenStudents);
        Collator collator = Collator.getInstance(Locale.CHINA);
        sortedChosen.sort((a, b) -> collator.compare(BsonValues.text(a.get("name")), BsonValues.text(b.get("name"))));
        for (Document student : sortedChosen) {
            addExportStudent(student, false, exportStudents, studentExportByName, aliases, showStudentName, includeGrade, includeGroup);
        }
        for (Document card : chosenCards) {
            String cardStudent = BsonValues.text(card.get("student"));
            if (cardStudent.isEmpty() || studentExportByName.containsKey(cardStudent)) continue;
            Document source = null;
            for (Document student : students) {
                if (cardStudent.equals(BsonValues.text(student.get("name")))) {
                    source = student;
                    break;
                }
            }
            if (source != null) {
                addExportStudent(source, false, exportStudents, studentExportByName, aliases, showStudentName, includeGrade, includeGroup);
            } else {
                Document meta = card.get("meta") instanceof Document d ? d : new Document();
                String grade = firstNonEmpty(BsonValues.text(card.get("grade")), BsonValues.text(meta.get("grade")), "未填写");
                Document synthetic = new Document("name", cardStudent).append("grade", grade);
                addExportStudent(synthetic, true, exportStudents, studentExportByName, aliases, showStudentName, includeGrade, includeGroup);
            }
        }
        Map<String, String> exportedNameBySource = new LinkedHashMap<>();
        for (Map.Entry<String, String> entry : studentExportByName.entrySet()) {
            for (Map<String, Object> record : exportStudents) {
                if (entry.getValue().equals(record.get("exportId"))) {
                    exportedNameBySource.put(entry.getKey(), BsonValues.text(record.get("name")));
                    break;
                }
            }
        }
        if (!showStudentName) {
            for (Document paper : chosenPapers) {
                aliasForName(aliases, paper.get("student"));
                if (paper.get("items") instanceof List<?> items) {
                    for (Object rawItem : items) if (rawItem instanceof Map<?, ?> item) aliasForName(aliases, item.get("student"));
                }
            }
            for (Document doc : chosenReports) aliasForName(aliases, doc.get("student"));
            for (Document doc : profileDocuments) aliasForName(aliases, doc.get("student"));
            for (Document doc : otherStudentDocuments) aliasForName(aliases, doc.get("student"));
            for (Document file : importedFileDocs) aliasForName(aliases, file.get("student"));
        }

        List<Map<String, Object>> exportProfiles = new ArrayList<>();
        for (Document doc : profileDocuments) {
            String originalStudent = BsonValues.text(doc.get("student")).trim();
            if (!exportedNameBySource.containsKey(originalStudent)) continue;
            Map<String, Object> copy = copyWithout(doc, Set.of("ownerId", "_id"));
            copy.put("student", exportedNameBySource.getOrDefault(originalStudent, BsonValues.text(copy.get("student"))));
            copy.put("profileExportId", "profile-" + (exportProfiles.size() + 1));
            if (!showStudentName) {
                for (String key : List.of("title", "summary", "result", "snapshot", "grade", "student")) {
                    if (copy.containsKey(key)) copy.put(key, replaceNamesDeep(copy.get(key), aliases));
                }
            }
            if (!includeGrade) copy.remove("grade");
            exportProfiles.add(copy);
        }

        List<Map<String, Object>> exportCards = new ArrayList<>();
        List<StoreZip.Entry> imageEntries = new ArrayList<>();
        for (int index = 0; index < chosenCards.size(); index++) {
            Document card = chosenCards.get(index);
            String exportId = "card-" + (index + 1);
            Map<String, Object> copy = copyWithout(card,
                    Set.of("ownerId", "_id", "relPath", "syncedAt", "legacyKey", "dir", "similar"));
            copy.put("exportId", exportId);
            copy.put("sourceId", BsonValues.idString(card.get("_id")));
            copy.put("studentExportId", studentExportByName.getOrDefault(BsonValues.text(card.get("student")), ""));
            if (!showStudentName) copy.put("student", aliasForName(aliases, card.get("student")));
            if (effectiveFields.contains("card.images")) {
                List<Object> nextImages = new ArrayList<>();
                if (card.get("images") instanceof List<?> images) {
                    for (int imageIndex = 0; imageIndex < images.size(); imageIndex++) {
                        Object rawImage = images.get(imageIndex);
                        Map<String, Object> imageMap = rawImage instanceof Map<?, ?> map ? toStringMap(map) : null;
                        ImageData parsed = imageMap == null ? null : imageDataUrl(imageMap.get("path"));
                        if (parsed == null) {
                            nextImages.add(BsonValues.jsonSafe(rawImage));
                            continue;
                        }
                        String fileName = "images/" + exportId + "-" + (imageIndex + 1) + "." + parsed.ext();
                        imageEntries.add(new StoreZip.Entry(fileName, parsed.data()));
                        Map<String, Object> nextImage = new LinkedHashMap<>();
                        for (Map.Entry<String, Object> entry : imageMap.entrySet()) nextImage.put(entry.getKey(), BsonValues.jsonSafe(entry.getValue()));
                        nextImage.put("path", fileName);
                        nextImage.put("mime", parsed.mime());
                        nextImages.add(nextImage);
                    }
                }
                copy.put("images", nextImages);
            } else {
                copy.remove("images");
            }
            Object metaRaw = copy.get("meta");
            Map<String, Object> meta = metaRaw instanceof Map<?, ?> mm ? toStringMap(mm) : null;
            if (!includeGrade) {
                copy.remove("grade");
                if (meta != null) meta.remove("grade");
            }
            if (!effectiveFields.contains("card.topic")) {
                copy.remove("topic");
                copy.remove("topicId");
                if (meta != null) { meta.remove("topic"); meta.remove("topic_id"); }
            }
            if (!effectiveFields.contains("card.point")) {
                copy.remove("point");
                if (meta != null) meta.remove("point");
            }
            if (!effectiveFields.contains("card.cause")) {
                copy.remove("cause");
                if (meta != null) { meta.remove("cause"); meta.remove("cause_2"); }
            }
            if (!effectiveFields.contains("card.difficulty")) {
                copy.remove("difficulty");
                if (meta != null) meta.remove("difficulty");
            }
            if (!effectiveFields.contains("card.date")) {
                copy.remove("date");
                if (meta != null) { meta.remove("date"); meta.remove("recorded_at"); }
            }
            if (!effectiveFields.contains("card.tags")) {
                copy.remove("tags");
                if (meta != null) meta.remove("tags");
            }
            if (!effectiveFields.contains("card.source")) {
                copy.remove("source");
                if (meta != null) meta.remove("source");
            }
            if (!effectiveFields.contains("card.status")) {
                copy.remove("status");
                if (meta != null) meta.remove("status");
            }
            boolean isSimilar = "similar".equals(BsonValues.text(copy.get("type")));
            copy.put("body", isSimilar ? buildSimilarCardBody(copy, effectiveFields)
                    : filterWrongCardBody(BsonValues.text(copy.get("body")), effectiveFields));
            if (!effectiveFields.contains("card.question")) {
                copy.remove("question");
                copy.remove("dedupeKey");
            }
            if (!effectiveFields.contains("card.myAnswer")) copy.remove("myAnswer");
            if (!effectiveFields.contains("card.correctAnswer")) copy.remove("answer");
            if (!effectiveFields.contains("card.analysis")) {
                copy.remove("analysis");
                copy.remove("similarity");
                copy.remove("notes");
            }
            if (BsonValues.text(copy.get("body")).isEmpty()) copy.remove("body");
            if (metaRaw == null) copy.remove("meta");
            else if (meta != null) copy.put("meta", meta);
            if (!showStudentName) {
                for (String key : List.of("student", "grade", "question", "answer", "analysis", "similarity", "topic", "topicId",
                        "point", "cause", "source", "date", "status", "difficulty", "tags", "body", "notes", "dedupeKey")) {
                    if (copy.containsKey(key)) copy.put(key, replaceNamesDeep(copy.get(key), aliases));
                }
                if (meta != null) copy.put("meta", replaceNamesDeep(meta, aliases));
            }
            exportCards.add(copy);
        }
        List<String> warnings = new ArrayList<>();
        for (Map<String, Object> card : exportCards) {
            boolean hasContent = truthy(card.get("question")) || truthy(card.get("body"))
                    || (card.get("images") instanceof List<?> list && !list.isEmpty());
            if (!hasContent) warnings.add(firstNonEmpty(card.get("sourceId"), card.get("exportId")) + " 缺少题目文字和图片");
        }

        boolean studentStructured = !chosenStudents.isEmpty();
        List<Map<String, Object>> exportPaperRecords = new ArrayList<>();
        List<Map<String, Object>> exportReportRecords = new ArrayList<>();
        List<Map<String, Object>> exportDocumentRecords = new ArrayList<>();
        List<Map<String, Object>> exportImportedFiles = new ArrayList<>();
        List<StoreZip.Entry> importedFileEntries = new ArrayList<>();
        if (studentStructured) {
            for (int index = 0; index < chosenPapers.size(); index++) {
                Document paper = chosenPapers.get(index);
                Map<String, Object> copy = copyWithout(paper, Set.of("ownerId", "_id", "path", "savedPath"));
                copy.put("exportId", "paper-" + (index + 1));
                copy.put("sourceId", BsonValues.idString(paper.get("_id")));
                copy.put("studentExportIds", paperRelatedStudentExportIds(paper, chosenNameSet, studentExportByName));
                copy.put("student", exportNameFor(paper.get("student"), exportedNameBySource, aliases, showStudentName));
                if (paper.get("items") instanceof List<?> items) {
                    List<Object> nextItems = new ArrayList<>();
                    for (Object rawItem : items) {
                        if (!(rawItem instanceof Map<?, ?> itemMap)) {
                            nextItems.add(BsonValues.jsonSafe(rawItem));
                            continue;
                        }
                        Map<String, Object> item = new LinkedHashMap<>();
                        for (Map.Entry<?, ?> entry : itemMap.entrySet()) item.put(String.valueOf(entry.getKey()), BsonValues.jsonSafe(entry.getValue()));
                        if (truthy(itemMap.get("student"))) {
                            item.put("student", exportNameFor(itemMap.get("student"), exportedNameBySource, aliases, showStudentName));
                        }
                        if (!effectiveFields.contains("card.question")) item.remove("question");
                        if (!effectiveFields.contains("card.correctAnswer")) item.remove("answer");
                        if (!effectiveFields.contains("card.date")) item.remove("date");
                        if (!effectiveFields.contains("card.topic")) item.remove("topic");
                        if (!effectiveFields.contains("card.point")) item.remove("point");
                        if (!effectiveFields.contains("card.analysis")) item.remove("similarity");
                        nextItems.add(item);
                    }
                    copy.put("items", nextItems);
                }
                if (!includeGrade) copy.remove("grade");
                if (!includeGroup) copy.remove("group");
                if (!showStudentName) copy = mapCast(replaceNamesDeep(copy, aliases));
                exportPaperRecords.add(copy);
            }
            for (int index = 0; index < chosenReports.size(); index++) {
                Document doc = chosenReports.get(index);
                Map<String, Object> copy = copyWithout(doc, Set.of("ownerId", "_id", "path"));
                String student = BsonValues.text(doc.get("student")).trim();
                String studentExportId = studentExportByName.get(student);
                copy.put("exportId", "report-" + (index + 1));
                copy.put("sourceId", BsonValues.idString(doc.get("_id")));
                copy.put("studentExportIds", studentExportId == null ? List.of() : List.of(studentExportId));
                copy.put("student", exportNameFor(doc.get("student"), exportedNameBySource, aliases, showStudentName));
                if (!includeGrade) copy.remove("grade");
                if (!includeGroup) copy.remove("group");
                if (!showStudentName) copy = mapCast(replaceNamesDeep(copy, aliases));
                exportReportRecords.add(copy);
            }
            for (int index = 0; index < otherStudentDocuments.size(); index++) {
                Document doc = otherStudentDocuments.get(index);
                Map<String, Object> copy = copyWithout(doc, Set.of("ownerId", "_id", "path"));
                String student = BsonValues.text(doc.get("student")).trim();
                String studentExportId = studentExportByName.get(student);
                copy.put("exportId", "document-" + (index + 1));
                copy.put("sourceId", BsonValues.idString(doc.get("_id")));
                copy.put("studentExportIds", studentExportId == null ? List.of() : List.of(studentExportId));
                copy.put("student", exportNameFor(doc.get("student"), exportedNameBySource, aliases, showStudentName));
                if (!includeGrade) copy.remove("grade");
                if (!includeGroup) copy.remove("group");
                if (!showStudentName) copy = mapCast(replaceNamesDeep(copy, aliases));
                exportDocumentRecords.add(copy);
            }
            for (int index = 0; index < importedFileDocs.size(); index++) {
                Document doc = importedFileDocs.get(index);
                byte[] binary = binaryBytes(doc.get("data"));
                if (binary == null || binary.length == 0) continue;
                int fileIndex = exportImportedFiles.size() + 1;
                Map<String, Object> copy = copyWithout(doc, Set.of("ownerId", "_id", "data", "importedFrom"));
                String file = "imports/import-file-" + fileIndex + ".pdf";
                String student = BsonValues.text(doc.get("student")).trim();
                String studentExportId = studentExportByName.get(student);
                copy.put("exportId", "import-file-" + fileIndex);
                copy.put("sourceId", BsonValues.idString(doc.get("_id")));
                copy.put("studentExportIds", studentExportId == null ? List.of() : List.of(studentExportId));
                copy.put("student", exportNameFor(doc.get("student"), exportedNameBySource, aliases, showStudentName));
                copy.put("file", file);
                if (!effectiveFields.contains("card.date")) copy.remove("date");
                if (!showStudentName) copy = mapCast(replaceNamesDeep(copy, aliases));
                copy.put("file", file);
                exportImportedFiles.add(copy);
                importedFileEntries.add(new StoreZip.Entry(file, binary));
            }
        }

        // 组卷 / 报告 PDF（匿名时同步替换 PDF 中的姓名）
        List<Map<String, Object>> papersManifest = new ArrayList<>();
        List<Map<String, Object>> reportsManifest = new ArrayList<>();
        List<StoreZip.Entry> pdfEntries = new ArrayList<>();
        int pdfCount = 0;
        for (int index = 0; index < chosenPapers.size(); index++) {
            Document paper = chosenPapers.get(index);
            Document paperForPdf = paper;
            if (!showStudentName) {
                aliasForName(aliases, paper.get("student"));
                if (paper.get("items") instanceof List<?> items) {
                    for (Object rawItem : items) if (rawItem instanceof Map<?, ?> item) aliasForName(aliases, item.get("student"));
                }
                Map<String, Object> anon = mapCast(replaceNamesDeep(BsonValues.jsonSafe(paper), aliases));
                anon.put("student", aliasForName(aliases, paper.get("student")));
                if (anon.get("items") instanceof List<?> itemList) {
                    List<Object> nextItems = new ArrayList<>();
                    for (Object rawItem : itemList) {
                        if (rawItem instanceof Map<?, ?> itemMap) {
                            Map<String, Object> item = mapCast(itemMap);
                            if (truthy(item.get("student"))) item.put("student", aliasForName(aliases, item.get("student")));
                            nextItems.add(item);
                        } else {
                            nextItems.add(rawItem);
                        }
                    }
                    anon.put("items", nextItems);
                }
                paperForPdf = BsonValues.toDocument(anon);
            }
            byte[] pdf = pdfService.printPdf(PdfHtml.paperPdfHtml(paperForPdf));
            if (!isPdf(pdf)) throw new IllegalStateException("组卷 PDF 生成失败");
            String file = "papers/paper-" + (index + 1) + ".pdf";
            pdfEntries.add(new StoreZip.Entry(file, pdf));
            pdfCount++;
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("file", file);
            item.put("title", firstNonEmpty(BsonValues.text(paper.get("title")), "错题重组卷"));
            String student = BsonValues.text(paper.get("student"));
            item.put("student", showStudentName ? student : aliasForName(aliases, paper.get("student")));
            item.put("date", jsDefaultValue(paper.get("date"), ""));
            item.put("itemCount", paper.get("items") instanceof List<?> items ? items.size() : 0);
            item.put("studentExportId", student.isEmpty() ? "" : studentExportByName.getOrDefault(student, ""));
            item.put("studentExportIds", paperRelatedStudentExportIds(paper, chosenNameSet, studentExportByName));
            item.put("companion", studentStructured);
            item.put("recordExportId", studentStructured ? "paper-" + (index + 1) : "");
            item.put("viewOnly", true);
            papersManifest.add(item);
        }
        for (int index = 0; index < chosenReports.size(); index++) {
            Document doc = chosenReports.get(index);
            Map<String, Object> data = doc.get("data") instanceof Map<?, ?> map ? toStringMap(map) : new LinkedHashMap<>();
            Document reportForPdf = doc;
            if (!showStudentName) {
                aliasForName(aliases, doc.get("student"));
                Map<String, Object> anon = mapCast(replaceNamesDeep(BsonValues.jsonSafe(doc), aliases));
                anon.put("student", aliasForName(aliases, doc.get("student")));
                reportForPdf = BsonValues.toDocument(anon);
            }
            byte[] pdf = pdfService.printPdf(PdfHtml.reportPdfHtml(reportForPdf));
            if (!isPdf(pdf)) throw new IllegalStateException("报告 PDF 生成失败");
            String file = "reports/report-" + (index + 1) + ".pdf";
            pdfEntries.add(new StoreZip.Entry(file, pdf));
            pdfCount++;
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("file", file);
            item.put("title", firstNonEmpty(BsonValues.text(data.get("title")), BsonValues.text(doc.get("title")), "学习报告"));
            String student = BsonValues.text(doc.get("student"));
            String studentExportId = studentExportByName.get(student.trim());
            item.put("student", showStudentName ? student : aliasForName(aliases, doc.get("student")));
            item.put("studentExportId", studentExportId == null ? "" : studentExportId);
            item.put("studentExportIds", studentExportId == null ? List.of() : List.of(studentExportId));
            item.put("companion", studentStructured);
            item.put("recordExportId", studentStructured ? "report-" + (index + 1) : "");
            item.put("period", jsDefaultValue(truthy(doc.get("period")) ? doc.get("period") : data.get("period"), new LinkedHashMap<>()));
            item.put("createdAt", jsDefaultValue(doc.get("createdAt"), ""));
            item.put("viewOnly", true);
            reportsManifest.add(item);
        }

        // manifest
        String exportedAt = BsonValues.nowIso();
        String exportId = Ids.exportId();
        Map<String, Object> counts = new LinkedHashMap<>();
        counts.put("students", exportStudents.size());
        counts.put("cards", exportCards.size());
        counts.put("profiles", exportProfiles.size());
        counts.put("images", imageEntries.size());
        counts.put("papers", studentStructured ? exportPaperRecords.size() : papersManifest.size());
        counts.put("reports", studentStructured ? exportReportRecords.size() : reportsManifest.size());
        counts.put("pdfs", pdfCount);
        counts.put("paperRecords", exportPaperRecords.size());
        counts.put("reportRecords", exportReportRecords.size());
        counts.put("paperPdfs", papersManifest.size());
        counts.put("reportPdfs", reportsManifest.size());
        counts.put("documents", exportDocumentRecords.size());
        counts.put("importedFiles", exportImportedFiles.size());

        Map<String, Object> sAccount = new LinkedHashMap<>();
        sAccount.put("accountId", sourceAccount == null ? null : BsonValues.jsonSafe(sourceAccount.get("accountId")));
        sAccount.put("displayName", sourceAccount == null ? "" : BsonValues.text(sourceAccount.get("displayName")));

        List<Map<String, Object>> selectedFieldList = new ArrayList<>();
        for (Map<String, Object> field : exportFields.fieldList()) {
            if (!effectiveFields.contains(BsonValues.text(field.get("key")))) continue;
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("key", field.get("key"));
            item.put("label", field.get("label"));
            selectedFieldList.add(item);
        }
        Map<String, Object> privacy = new LinkedHashMap<>();
        privacy.put("anonymizeName", !showStudentName);
        privacy.put("hideGrade", !includeGrade);
        privacy.put("hideGroup", !includeGroup);
        privacy.put("hideQuestion", !effectiveFields.contains("card.question"));
        privacy.put("hideMyAnswer", !effectiveFields.contains("card.myAnswer"));
        privacy.put("hideCorrectAnswer", !effectiveFields.contains("card.correctAnswer"));
        privacy.put("hideAnalysis", !effectiveFields.contains("card.analysis"));
        privacy.put("hideImages", !effectiveFields.contains("card.images"));
        privacy.put("hidePoint", !effectiveFields.contains("card.point"));
        privacy.put("hideCause", !effectiveFields.contains("card.cause"));
        privacy.put("hideDifficulty", !effectiveFields.contains("card.difficulty"));
        privacy.put("hideDate", !effectiveFields.contains("card.date"));

        boolean hasStructured = !exportStudents.isEmpty() || !exportCards.isEmpty() || !exportProfiles.isEmpty()
                || !exportPaperRecords.isEmpty() || !exportReportRecords.isEmpty() || !exportDocumentRecords.isEmpty()
                || !exportImportedFiles.isEmpty();
        Map<String, Object> manifest = new LinkedHashMap<>();
        manifest.put("format", "cuoti-export");
        manifest.put("version", 2);
        manifest.put("pdfOnly", !hasStructured);
        manifest.put("exportId", exportId);
        manifest.put("exportedAt", exportedAt);
        manifest.put("sourceAccount", sAccount);
        manifest.put("counts", counts);
        manifest.put("selectedFields", selectedFieldList);
        manifest.put("anonymous", !showStudentName);
        manifest.put("privacy", privacy);
        manifest.put("warnings", warnings);
        manifest.put("papers", papersManifest);
        manifest.put("reports", reportsManifest);

        List<Map<String, Object>> paperRecordManifest = new ArrayList<>();
        for (Map<String, Object> record : exportPaperRecords) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("exportId", record.get("exportId"));
            item.put("sourceId", record.get("sourceId"));
            item.put("title", firstNonEmpty(record.get("title"), "错题重组卷"));
            item.put("student", firstNonEmpty(record.get("student"), ""));
            item.put("studentExportIds", record.get("studentExportIds"));
            item.put("scope", firstNonEmpty(record.get("scope"), "student"));
            item.put("date", jsDefaultValue(record.get("date"), ""));
            item.put("itemCount", record.get("items") instanceof List<?> items ? items.size() : 0);
            paperRecordManifest.add(item);
        }
        manifest.put("paperRecords", paperRecordManifest);

        List<Map<String, Object>> reportRecordManifest = new ArrayList<>();
        for (Map<String, Object> record : exportReportRecords) {
            Map<String, Object> data = record.get("data") instanceof Map<?, ?> map ? toStringMap(map) : new LinkedHashMap<>();
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("exportId", record.get("exportId"));
            item.put("sourceId", record.get("sourceId"));
            item.put("title", firstNonEmpty(record.get("title"), data.get("title"), "学习报告"));
            item.put("student", firstNonEmpty(record.get("student"), ""));
            item.put("studentExportIds", record.get("studentExportIds"));
            item.put("createdAt", jsDefaultValue(record.get("createdAt"), ""));
            item.put("period", jsDefaultValue(truthy(record.get("period")) ? record.get("period") : data.get("period"), new LinkedHashMap<>()));
            reportRecordManifest.add(item);
        }
        manifest.put("reportRecords", reportRecordManifest);

        List<Map<String, Object>> documentManifest = new ArrayList<>();
        for (Map<String, Object> record : exportDocumentRecords) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("exportId", record.get("exportId"));
            item.put("sourceId", record.get("sourceId"));
            item.put("type", firstNonEmpty(record.get("type"), ""));
            item.put("kind", firstNonEmpty(record.get("kind"), ""));
            item.put("title", firstNonEmpty(record.get("title"), record.get("type"), "未命名文档"));
            item.put("student", firstNonEmpty(record.get("student"), ""));
            item.put("studentExportIds", record.get("studentExportIds"));
            item.put("createdAt", jsDefaultValue(truthy(record.get("createdAt")) ? record.get("createdAt") : record.get("created_at"), ""));
            documentManifest.add(item);
        }
        manifest.put("documents", documentManifest);

        List<Map<String, Object>> importedManifest = new ArrayList<>();
        for (Map<String, Object> record : exportImportedFiles) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("exportId", record.get("exportId"));
            item.put("sourceId", record.get("sourceId"));
            item.put("kind", firstNonEmpty(record.get("kind"), ""));
            item.put("title", firstNonEmpty(record.get("title"), record.get("name"), "导入文件"));
            item.put("name", firstNonEmpty(record.get("name"), ""));
            item.put("student", firstNonEmpty(record.get("student"), ""));
            item.put("studentExportIds", record.get("studentExportIds"));
            item.put("date", jsDefaultValue(record.get("date"), ""));
            item.put("createdAt", jsDefaultValue(record.get("createdAt"), ""));
            item.put("file", firstNonEmpty(record.get("file"), ""));
            importedManifest.add(item);
        }
        manifest.put("importedFiles", importedManifest);

        List<Map<String, Object>> profileManifest = new ArrayList<>();
        for (Map<String, Object> doc : exportProfiles) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("title", firstNonEmpty(doc.get("title"), "学生画像分析"));
            item.put("student", firstNonEmpty(doc.get("student"), ""));
            item.put("grade", firstNonEmpty(doc.get("grade"), ""));
            item.put("confidence", firstNonEmpty(doc.get("confidence"), ""));
            item.put("createdAt", jsDefaultValue(doc.get("createdAt"), ""));
            item.put("updatedAt", jsDefaultValue(doc.get("updatedAt"), ""));
            profileManifest.add(item);
        }
        manifest.put("profiles", profileManifest);
        manifest.put("note", NOTE);

        // README 与 ZIP 条目（顺序与 Node 一致；仅结构化资料包才包含 README/JSON 文件）
        List<String> privacyNotes = new ArrayList<>();
        if (!showStudentName) privacyNotes.add("学生姓名：已按匿名编号导出（匿名学生1、匿名学生2…），PDF 中的学生姓名也已同步替换。");
        List<String> hiddenLabels = new ArrayList<>();
        if (!includeGrade) hiddenLabels.add("年级");
        if (!includeGroup) hiddenLabels.add("分组/班级");
        if (!effectiveFields.contains("card.question")) hiddenLabels.add("题目");
        if (!effectiveFields.contains("card.myAnswer")) hiddenLabels.add("学生答案");
        if (!effectiveFields.contains("card.correctAnswer")) hiddenLabels.add("正确答案");
        if (!effectiveFields.contains("card.analysis")) hiddenLabels.add("解析/过程");
        if (!effectiveFields.contains("card.images")) hiddenLabels.add("图片");
        if (!effectiveFields.contains("card.point")) hiddenLabels.add("知识点");
        if (!effectiveFields.contains("card.cause")) hiddenLabels.add("错因");
        if (!effectiveFields.contains("card.difficulty")) hiddenLabels.add("难度");
        if (!effectiveFields.contains("card.date")) hiddenLabels.add("日期");
        if (!hiddenLabels.isEmpty()) privacyNotes.add("已隐藏：" + String.join("、", hiddenLabels) + "。");

        List<String> readme = new ArrayList<>();
        readme.add("cuoti-web 数据导出包");
        readme.add("导出时间：" + exportedAt);
        readme.add("学生与关联资料：students.json、cards.json（含图片 images/）以及随学生导出的 papers.json、reports.json、profile-analyses.json、documents.json，导入后是独立副本，可继续编辑。");
        if (!exportProfiles.isEmpty()) readme.add("学生画像分析：profile-analyses.json，随所选学生一并导出并可按学生导入。");
        if (!exportImportedFiles.isEmpty()) readme.add("原导入 PDF：imported-files.json 和 imports/ 目录随学生一并导出。");
        readme.add("只单独导出组卷或报告时仍为 PDF，可查看或下载，不能在导入后重新编辑；选择学生导出的组卷/报告另附结构化数据和 PDF。");
        List<String> labels = new ArrayList<>();
        for (Map<String, Object> field : selectedFieldList) labels.add(BsonValues.text(field.get("label")));
        readme.add("导出字段：" + String.join("、", labels));
        readme.addAll(privacyNotes);
        readme.add("本包不包含账号密码、邮箱验证码、模型 API Key、审计日志或未选中的数据。");
        String readmeText = String.join("\n", readme);

        List<StoreZip.Entry> entries = new ArrayList<>();
        entries.add(new StoreZip.Entry("manifest.json", prettyJson(manifest)));
        if (hasStructured) {
            entries.add(new StoreZip.Entry("README.txt", readmeText.getBytes(StandardCharsets.UTF_8)));
            entries.add(new StoreZip.Entry("students.json", prettyJson(exportStudents)));
            entries.add(new StoreZip.Entry("cards.json", prettyJson(exportCards)));
            if (!exportProfiles.isEmpty()) entries.add(new StoreZip.Entry("profile-analyses.json", prettyJson(exportProfiles)));
            if (!exportPaperRecords.isEmpty()) entries.add(new StoreZip.Entry("papers.json", prettyJson(exportPaperRecords)));
            if (!exportReportRecords.isEmpty()) entries.add(new StoreZip.Entry("reports.json", prettyJson(exportReportRecords)));
            if (!exportDocumentRecords.isEmpty()) entries.add(new StoreZip.Entry("documents.json", prettyJson(exportDocumentRecords)));
            if (!exportImportedFiles.isEmpty()) entries.add(new StoreZip.Entry("imported-files.json", prettyJson(exportImportedFiles)));
        }
        entries.addAll(pdfEntries);
        entries.addAll(imageEntries);
        entries.addAll(importedFileEntries);
        byte[] buffer = StoreZip.create(entries);

        try {
            Map<String, Object> audit = new LinkedHashMap<>();
            audit.put("event", "data_exported");
            audit.put("actorId", sourceAccount != null && sourceAccount.get("id") != null ? BsonValues.text(sourceAccount.get("id")) : "");
            audit.put("actorAccountId", sourceAccount == null ? null : BsonValues.jsonSafe(sourceAccount.get("accountId")));
            audit.put("actorDisplayName", sourceAccount == null ? "" : BsonValues.text(sourceAccount.get("displayName")));
            Map<String, Object> details = new LinkedHashMap<>();
            details.put("exportId", exportId);
            details.put("counts", counts);
            details.put("anonymous", !showStudentName);
            List<Object> studentNames = new ArrayList<>();
            if (showStudentName) for (Map<String, Object> student : exportStudents) studentNames.add(student.get("name"));
            details.put("studentNames", studentNames);
            audit.put("details", details);
            audit.put("at", new Date());
            mongo.collection("data_audit_log").insertOne(BsonValues.toDocument(audit));
        } catch (Exception ignored) {
        }
        return new ExportResult(buffer, manifest);
    }

    /** 导出是否包含结构化数据（学生/题卡/画像/组卷/报告/文档/导入文件）——决定 sync 导出文件名（cuoti-export vs PDF-only）。 */
    public static boolean manifestHasStructured(Map<String, Object> manifest) {
        if (manifest == null) return false;
        return !Boolean.TRUE.equals(manifest.get("pdfOnly"));
    }

    /** 写入导出历史 data_exports（Node 的 recordExportHistory）。失败不抛出，与 Node 行为一致。 */
    public void recordExportHistory(String ownerId, Map<String, Object> manifest, String fileName) {
        try {
            Map<String, Object> record = new LinkedHashMap<>();
            record.put("ownerId", ownerId == null ? "" : ownerId);
            record.put("exportId", firstNonEmpty(manifest == null ? null : manifest.get("exportId"), ""));
            String trimmed = fileName == null ? "" : fileName.trim();
            record.put("fileName", trimmed.length() > 200 ? trimmed.substring(0, 200) : trimmed);
            record.put("kind", manifest != null && "cuoti-profile-export".equals(manifest.get("format"))
                    ? "profiles" : "data");
            record.put("counts", manifest != null && manifest.get("counts") instanceof Map<?, ?>
                    ? manifest.get("counts") : new LinkedHashMap<>());
            record.put("exportedAt", firstNonEmpty(manifest == null ? null : manifest.get("exportedAt"), ""));
            record.put("createdAt", new Date());
            mongo.collection("data_exports").insertOne(BsonValues.toDocument(record));
        } catch (Exception ignored) {
        }
    }

    // ------------------------------------------------------------------ 辅助逻辑

    private static void addStudent(Document student, boolean synthetic,
                                   List<Map<String, Object>> exportStudents,
                                   Map<String, String> studentExportByName) {
        String sourceName = BsonValues.text(student.get("name")).trim();
        if (sourceName.isEmpty() || studentExportByName.containsKey(sourceName)) return;
        String exportId = "student-" + (exportStudents.size() + 1);
        Map<String, Object> record = new LinkedHashMap<>();
        record.put("exportId", exportId);
        record.put("sourceId", BsonValues.idString(student.get("_id")));
        record.put("name", sourceName);
        record.put("grade", BsonValues.text(student.get("grade")));
        record.put("group", BsonValues.text(student.get("group")));
        if (!synthetic) {
            record.put("class_name", BsonValues.text(student.get("class_name")));
            record.put("created_at", jsDefaultValue(student.get("created_at"), ""));
        }
        exportStudents.add(record);
        studentExportByName.put(sourceName, exportId);
    }

    private static List<Document> collectExportCards(List<Document> cards, List<String> selectedCards,
                                                    List<String> selectedStudentNames, boolean expandLinkedSimilar) {
        Set<String> selectedIds = new HashSet<>(selectedCards);
        Set<String> selectedNames = new HashSet<>(selectedStudentNames);
        List<Document> seed = new ArrayList<>();
        for (Document card : cards) {
            if (selectedIds.contains(BsonValues.idString(card.get("_id")))
                    || selectedNames.contains(BsonValues.text(card.get("student")))) {
                seed.add(card);
            }
        }
        Set<String> seedWrongIds = new HashSet<>();
        for (Document card : seed) {
            if (!"similar".equals(card.get("type"))) seedWrongIds.add(BsonValues.idString(card.get("_id")));
        }
        List<Document> linkedSimilar = new ArrayList<>();
        if (expandLinkedSimilar) {
            for (Document card : cards) {
                if (!"similar".equals(card.get("type"))) continue;
                Object related = card.get("relatedWrongIds");
                if (related instanceof List<?> ids) {
                    for (Object id : ids) {
                        if (seedWrongIds.contains(BsonValues.idString(id))) {
                            linkedSimilar.add(card);
                            break;
                        }
                    }
                }
            }
        }
        Map<String, Document> map = new LinkedHashMap<>();
        for (Document card : seed) map.put(BsonValues.idString(card.get("_id")), card);
        for (Document card : linkedSimilar) map.putIfAbsent(BsonValues.idString(card.get("_id")), card);
        return new ArrayList<>(map.values());
    }

    private static boolean paperMatchesChosenStudent(Document paper, Set<String> chosenNameSet, Set<String> chosenCardIds) {
        if (chosenNameSet.contains(BsonValues.text(paper.get("student")))) return true;
        if (paper.get("items") instanceof List<?> items) {
            for (Object raw : items) {
                if (!(raw instanceof Map<?, ?> item)) continue;
                if (chosenNameSet.contains(BsonValues.text(item.get("student")))) return true;
                Object idValue = item.get("id");
                if (idValue == null || (idValue instanceof String text && text.isEmpty())) idValue = item.get("file");
                String rawId = BsonValues.text(idValue);
                int hash = rawId.indexOf('#');
                if (hash >= 0) rawId = rawId.substring(0, hash);
                if (chosenCardIds.contains(rawId)) return true;
            }
        }
        return false;
    }

    private static List<String> paperRelatedStudentExportIds(Document paper, Set<String> chosenNameSet,
                                                            Map<String, String> studentExportByName) {
        LinkedHashSet<String> ids = new LinkedHashSet<>();
        List<String> names = new ArrayList<>();
        names.add(BsonValues.text(paper.get("student")).trim());
        if (paper.get("items") instanceof List<?> items) {
            for (Object raw : items) {
                if (raw instanceof Map<?, ?> item) names.add(BsonValues.text(item.get("student")).trim());
            }
        }
        for (String name : names) {
            if (chosenNameSet.contains(name)) {
                String id = studentExportByName.get(name);
                if (id != null) ids.add(id);
            }
        }
        return new ArrayList<>(ids);
    }

    /** 复制文档并删除指定字段；值递归转换为 JSON 安全形态（Date → ISO、ObjectId → hex）。 */
    private static Map<String, Object> copyWithout(Document doc, Set<String> removed) {
        Map<String, Object> copy = new LinkedHashMap<>();
        for (Map.Entry<String, Object> entry : doc.entrySet()) {
            if (removed.contains(entry.getKey())) continue;
            copy.put(entry.getKey(), BsonValues.jsonSafe(entry.getValue()));
        }
        return copy;
    }

    private static ImageData imageDataUrl(Object path) {
        String value = path == null ? "" : String.valueOf(path);
        Matcher matcher = DATA_URL.matcher(value);
        if (!matcher.find()) return null;
        String mime = matcher.group(1);
        if (mime == null || mime.isEmpty()) mime = "image/png";
        String ext = mime.contains("/") ? mime.substring(mime.indexOf('/') + 1) : "png";
        ext = UNSAFE_IMAGE_EXT.matcher(ext).replaceAll("").replace("svg+xml", "svg");
        if (ext.isEmpty()) ext = "png";
        byte[] data;
        try {
            data = Base64.getMimeDecoder().decode(matcher.group(2));
        } catch (IllegalArgumentException error) {
            data = new byte[0];
        }
        return new ImageData(mime, ext, data);
    }

    private static byte[] binaryBytes(Object data) {
        if (data instanceof Binary binary) return binary.getData();
        if (data instanceof byte[] bytes) return bytes;
        return null;
    }

    private static boolean isPdf(byte[] data) {
        return data != null && data.length >= 5 && data[0] == '%' && data[1] == 'P'
                && data[2] == 'D' && data[3] == 'F' && data[4] == '-';
    }

    private static byte[] prettyJson(Object value) {
        try {
            return MAPPER.writerWithDefaultPrettyPrinter().writeValueAsBytes(value);
        } catch (Exception error) {
            throw new IllegalStateException("生成导出 JSON 失败：" + error.getMessage(), error);
        }
    }

    private static List<String> stringArray(Object value) {
        LinkedHashSet<String> out = new LinkedHashSet<>();
        if (value instanceof List<?> list) {
            for (Object item : list) {
                String text = BsonValues.text(item).trim();
                if (!text.isEmpty()) out.add(text);
            }
        }
        return new ArrayList<>(out);
    }

    private static boolean hasValue(Document document, String key) {
        return document.containsKey(key) && document.get(key) != null;
    }

    /** JS 真值语义：null/false/0/空字符串/NaN 为假，其余（含空对象、空数组）为真。 */
    private static boolean truthy(Object value) {
        if (value == null) return false;
        if (value instanceof Boolean bool) return bool;
        if (value instanceof String text) return !text.isEmpty();
        if (value instanceof Number number) return number.doubleValue() != 0 && !Double.isNaN(number.doubleValue());
        return true;
    }

    /** JS 的 `value || fallback`，并把值转换为 JSON 安全形态。 */
    private static Object jsDefaultValue(Object value, Object fallback) {
        if (!truthy(value)) return fallback;
        return BsonValues.jsonSafe(value);
    }

    /** JS 的 `a || b || ...`，默认返回空字符串。 */
    private static String firstNonEmpty(Object... values) {
        for (Object value : values) {
            if (!truthy(value)) continue;
            return String.valueOf(value);
        }
        return "";
    }

    private static Map<String, Object> toStringMap(Map<?, ?> map) {
        Map<String, Object> out = new LinkedHashMap<>();
        for (Map.Entry<?, ?> entry : map.entrySet()) out.put(String.valueOf(entry.getKey()), entry.getValue());
        return out;
    }
}
