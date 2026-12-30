package com.cuoti.web.service;

import com.cuoti.web.config.CuotiSettings;
import com.cuoti.web.config.MongoService;
import com.cuoti.web.web.ApiException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.ReplaceOptions;
import com.mongodb.client.model.UpdateOptions;
import com.mongodb.client.model.Updates;
import org.bson.Document;
import org.bson.conversions.Bson;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.security.MessageDigest;
import java.text.Collator;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

/**
 * 文件题库 → MongoDB 同步（Node lib/mongo-store.js 的 syncFromFiles 迁移，对应 POST /api/mongo/sync）。
 * <p>
 * 与 Node 对齐的行为：
 * <ul>
 *   <li>读取 CUOTI_HOME/config.json 的 root 与 students 列表（name/grade/group）；</li>
 *   <li>把已有题卡中历史误收的「周报_*.md / 重组卷_*.md」移到 documents（quarantineNonQuestionCards）；</li>
 *   <li>扫描每名学生的 &lt;root&gt;/[group/]name/&lt;YYYY-MM-DD&gt;/*.md（跳过同类题与非题卡文档），
 *       按 frontmatter 生成错题卡并整体替换该账号的非同类型题卡；</li>
 *   <li>重建该账号 students（含 dashboard 的统计/题卡摘要与同类题候选列表）；</li>
 *   <li>把题卡里内嵌的同类型题（similar 数组）拆成独立 similar 题卡（migrateEmbeddedSimilars），
 *       并把旧状态值规范化为「已分析 / 待分析」（normalizeLegacyCardStatuses）；</li>
 *   <li>返回 { cards: 题卡集合 estimatedDocumentCount, students: 配置中的学生数 }。</li>
 * </ul>
 * Java 版只支持 MongoDB（无文件模式回退）；启动时不会自动同步（仅显式调用本接口）。
 */
@Service
public class MongoSyncService {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final Pattern DATE_DIR = Pattern.compile("^\\d{4}-\\d{2}-\\d{2}$");
    private static final Pattern NON_QUESTION_MARKDOWN = Pattern.compile("^(?:周报|重组卷)_[^/]+\\.md$", Pattern.CASE_INSENSITIVE);
    private static final Pattern PAPER_PATH = Pattern.compile("(^|/)重组卷_", Pattern.CASE_INSENSITIVE);
    private static final Pattern DATE_VALUE = Pattern.compile("^(\\d{4})-(\\d{2})-(\\d{2})$");
    private static final Pattern H1_LINE = Pattern.compile("^#\\s+.*");
    private static final Pattern HEADING = Pattern.compile("^###\\s+(.+)$");
    private static final Pattern ITEM = Pattern.compile("^-\\s*([^：:]+)[：:]\\s*(.*)$");
    private static final Pattern BULLET = Pattern.compile("^-\\s+(.+)$");
    private static final Pattern ANSWER_IN_BULLET = Pattern.compile("^(.*?)答案[：:]\\s*(.*)$");
    private static final Pattern LEADING_INT = Pattern.compile("^[+-]?\\d+");
    private static final Set<String> IMAGE_EXT = Set.of(".png", ".jpg", ".jpeg", ".webp", ".gif");

    private final MongoService mongo;
    private final CuotiSettings settings;
    private final SimilarService similar;

    private volatile String lastSync = "";

    public MongoSyncService(MongoService mongo, CuotiSettings settings, SimilarService similar) {
        this.mongo = mongo;
        this.settings = settings;
        this.similar = similar;
    }

    /** 最近一次 API 同步时间（ISO 字符串），供 /api/mongo/status 返回。 */
    public String lastSync() {
        return lastSync;
    }

    /** 对应 Node syncFromFiles（在指定 owner 的工作区上下文内执行）。 */
    public Map<String, Object> syncFromFiles(String ownerId) {
        if (!mongo.ready()) throw new ApiException(500, "MongoDB 未连接");
        JsonNode config = readConfig();
        String rootText = config != null && config.hasNonNull("root") && config.get("root").isTextual()
                ? config.get("root").asText("") : "";
        Path root = null;
        try {
            if (!rootText.isBlank()) root = Paths.get(rootText);
        } catch (Exception ignored) {
        }
        if (root == null || !Files.isDirectory(root)) {
            throw new ApiException(500, "错题库尚未配置，无法同步到 MongoDB");
        }

        quarantineNonQuestionCards(ownerId);

        List<Map<String, Object>> cfgStudents = new ArrayList<>();
        if (config.get("students") != null && config.get("students").isArray()) {
            for (JsonNode node : config.get("students")) {
                if (!node.isObject()) continue;
                Map<String, Object> student = new LinkedHashMap<>();
                student.put("name", node.path("name").isTextual() ? node.path("name").asText("") : "");
                student.put("grade", node.path("grade").isTextual() ? node.path("grade").asText("") : "");
                student.put("group", node.path("group").isTextual() ? node.path("group").asText("") : "");
                cfgStudents.add(student);
            }
        }

        List<Map<String, Object>> dashboardStudents = new ArrayList<>();
        List<Document> syncCards = new ArrayList<>();
        for (Map<String, Object> student : cfgStudents) {
            String name = text(student.get("name"));
            String grade = text(student.get("grade"));
            String group = text(student.get("group"));
            List<Map<String, Object>> cards = readStudentCards(root, name, grade, group);
            List<Map<String, Object>> similarCandidates = readStudentSimilar(root, name, grade, group);

            Map<String, Long> topicCounts = new LinkedHashMap<>();
            long unanalyzed = 0;
            long reviewTotal = 0;
            String lastDate = "";
            for (Map<String, Object> card : cards) {
                String topic = text(card.get("topic"));
                if (!topic.isEmpty()) topicCounts.merge(topic, 1L, Long::sum);
                if ("待分析".equals(text(card.get("status")))) unanalyzed++;
                reviewTotal += ((Number) card.get("reviewCount")).longValue();
                String date = text(card.get("date"));
                if (date.compareTo(lastDate) > 0) lastDate = date;
            }
            List<Map<String, Object>> sortedCards = new ArrayList<>(cards);
            sortedCards.sort((a, b) -> Long.compare(((Number) b.get("ts")).longValue(), ((Number) a.get("ts")).longValue()));

            Map<String, Object> out = new LinkedHashMap<>();
            out.put("name", name);
            out.put("grade", grade);
            out.put("group", group);
            out.put("count", cards.size());
            out.put("unanalyzed", unanalyzed);
            out.put("reviewTotal", reviewTotal);
            out.put("topics", sortedEntries(topicCounts, 4));
            out.put("lastDate", lastDate);
            out.put("cards", sortedCards);
            out.put("similar", similarCandidates);
            out.put("similarCount", similarCandidates.size());
            dashboardStudents.add(out);

            for (Map<String, Object> card : sortedCards) {
                String relPath = text(card.get("relPath"));
                Map<String, Object> detail = readCardDetail(root, relPath);
                if (detail == null) continue;
                Map<String, Object> meta = mapOf(detail.get("meta"));
                Document doc = new Document("_id", relPath);
                doc.put("relPath", relPath);
                doc.put("type", "wrong");
                doc.put("student", name);
                doc.put("grade", !text(meta.get("grade")).isEmpty() ? text(meta.get("grade")) : grade);
                doc.put("topicId", text(card.get("topicId")));
                doc.put("topic", !text(card.get("topic")).isEmpty() ? text(card.get("topic")) : "未分类");
                doc.put("point", text(card.get("point")));
                doc.put("cause", !text(card.get("cause")).isEmpty() ? text(card.get("cause")) : "待分析");
                doc.put("status", !text(card.get("status")).isEmpty() ? text(card.get("status")) : "待分析");
                doc.put("difficulty", text(card.get("difficulty")));
                doc.put("reviewCount", card.get("reviewCount"));
                doc.put("date", !text(card.get("date")).isEmpty() ? text(card.get("date")) : "");
                doc.put("dir", text(detail.get("dir")));
                doc.put("images", detail.get("images"));
                doc.put("meta", meta);
                doc.put("body", text(detail.get("body")));
                doc.put("similar", detail.get("similar"));
                doc.put("syncedAt", new Date());
                syncCards.add(doc);
            }
        }

        List<Object> ids = new ArrayList<>();
        for (Document card : syncCards) ids.add(card.get("_id"));
        Bson deleteFilter = ids.isEmpty()
                ? Filters.and(Filters.eq("ownerId", ownerId), Filters.ne("type", "similar"))
                : Filters.and(Filters.eq("ownerId", ownerId), Filters.nin("_id", ids), Filters.ne("type", "similar"));
        mongo.collection("cards").deleteMany(deleteFilter);
        for (Document card : syncCards) {
            Document replacement = new Document(card);
            replacement.put("ownerId", ownerId);
            mongo.collection("cards").replaceOne(
                    Filters.and(Filters.eq("ownerId", ownerId), Filters.eq("_id", card.get("_id"))),
                    replacement, new ReplaceOptions().upsert(true));
        }

        mongo.collection("students").deleteMany(Filters.eq("ownerId", ownerId));
        for (Map<String, Object> student : dashboardStudents) {
            Document doc = BsonValues.toDocument(student);
            doc.put("_id", ownerId + ":" + text(student.get("name")));
            doc.put("ownerId", ownerId);
            mongo.collection("students").insertOne(doc);
        }

        migrateEmbeddedSimilars(ownerId);
        normalizeLegacyCardStatuses(ownerId);

        lastSync = BsonValues.nowIso();
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("cards", mongo.collection("cards").estimatedDocumentCount());
        result.put("students", dashboardStudents.size());
        return result;
    }

    private JsonNode readConfig() {
        try {
            Path file = settings.home().resolve("config.json");
            if (!Files.isRegularFile(file)) return null;
            return MAPPER.readTree(Files.readString(file, StandardCharsets.UTF_8));
        } catch (Exception ignored) {
            return null;
        }
    }

    // ================= 文件题库扫描（Node lib/data.js） =================

    private List<Map<String, Object>> readStudentCards(Path root, String name, String grade, String group) {
        List<Map<String, Object>> cards = new ArrayList<>();
        Path dir = studentDir(root, name, group);
        if (!Files.isDirectory(dir)) return cards;
        for (Path dayDir : listSorted(dir)) {
            String dayName = dayDir.getFileName().toString();
            if (!DATE_DIR.matcher(dayName).matches() || !Files.isDirectory(dayDir)) continue;
            for (Path file : listSorted(dayDir)) {
                String fileName = file.getFileName().toString();
                if (!Files.isRegularFile(file) || !fileName.endsWith(".md") || isNonQuestionMarkdown(fileName)) continue;
                String content = readText(file);
                if (content.isEmpty()) continue;
                Map<String, Object> meta = parseFrontmatter(content);
                if ("similar".equals(text(meta.get("type")))) continue;
                String date = !text(meta.get("date")).isEmpty() ? text(meta.get("date")) : dayName;
                LocalDate parsed = dateValue(date);
                if (parsed == null) continue;
                Map<String, Object> card = new LinkedHashMap<>();
                card.put("student", name);
                card.put("studentGrade", !text(meta.get("grade")).isEmpty() ? text(meta.get("grade")) : grade);
                card.put("group", group);
                card.put("date", date);
                card.put("ts", parsed.atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli());
                card.put("topicId", text(meta.get("topic_id")));
                String topic = !text(meta.get("topic")).isEmpty() ? text(meta.get("topic")) : text(meta.get("topic_id"));
                card.put("topic", topic.isEmpty() ? "未分类" : topic);
                card.put("point", text(meta.get("point")));
                card.put("cause", !text(meta.get("cause")).isEmpty() ? text(meta.get("cause")) : "未填写");
                card.put("difficulty", !text(meta.get("difficulty")).isEmpty() ? text(meta.get("difficulty")) : "未标定");
                card.put("status", !text(meta.get("status")).isEmpty() ? text(meta.get("status")) : "待分析");
                card.put("reviewCount", jsParseInt(meta.get("review_count")));
                card.put("source", text(meta.get("source")));
                card.put("relPath", relativePath(root, file));
                cards.add(card);
            }
        }
        return cards;
    }

    private List<Map<String, Object>> readStudentSimilar(Path root, String name, String grade, String group) {
        List<Map<String, Object>> result = new ArrayList<>();
        Path dir = studentDir(root, name, group);
        if (!Files.isDirectory(dir)) return result;
        for (Path dayDir : listSorted(dir)) {
            String dayName = dayDir.getFileName().toString();
            if (!DATE_DIR.matcher(dayName).matches() || !Files.isDirectory(dayDir)) continue;
            for (Path file : listSorted(dayDir)) {
                String fileName = file.getFileName().toString();
                if (!Files.isRegularFile(file) || !fileName.endsWith(".md") || !fileName.startsWith("同类题_")) continue;
                String content = readText(file);
                Map<String, Object> meta = parseFrontmatter(content);
                if (!"similar".equals(text(meta.get("type")))) continue;
                String relPath = relativePath(root, file);
                List<Map<String, Object>> candidates = parseLegacySimilarCandidates(bodyAfterFrontmatter(content));
                for (int index = 0; index < candidates.size(); index++) {
                    Map<String, Object> candidate = candidates.get(index);
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("id", relPath + "#" + (index + 1));
                    item.put("kind", "similar");
                    item.put("relPath", relPath);
                    item.put("parentCard", text(meta.get("source_card")));
                    item.put("date", !text(meta.get("date")).isEmpty() ? text(meta.get("date")) : dayName);
                    item.put("topic", text(meta.get("topic")));
                    item.put("topicId", text(meta.get("topic_id")));
                    item.put("point", text(meta.get("point")));
                    item.put("cause", text(meta.get("cause")));
                    item.put("student", name);
                    item.put("grade", grade);
                    item.put("status", !text(meta.get("status")).isEmpty() ? text(meta.get("status")) : "候选");
                    String candidateDifficulty = text(candidate.get("difficulty"));
                    item.put("difficulty", !candidateDifficulty.isEmpty() ? candidateDifficulty
                            : (!text(meta.get("difficulty")).isEmpty() ? text(meta.get("difficulty")) : ""));
                    item.put("reviewCount", jsParseInt(meta.get("review_count")));
                    String candidateSource = text(candidate.get("source"));
                    item.put("source", !candidateSource.isEmpty() ? candidateSource : text(meta.get("source")));
                    item.put("similarity", text(candidate.get("similarity")));
                    item.put("title", text(candidate.get("title")));
                    item.put("question", text(candidate.get("question")));
                    item.put("answer", text(candidate.get("answer")));
                    result.add(item);
                }
            }
        }
        return result;
    }

    private Map<String, Object> readCardDetail(Path root, String rel) {
        Path full = resolveInside(root, rel);
        if (full == null || !rel.toLowerCase(Locale.ROOT).endsWith(".md") || !Files.isRegularFile(full)) return null;
        String content = readText(full);
        Map<String, Object> meta = parseFrontmatter(content);
        String body = bodyAfterFrontmatter(content);
        Path dir = full.getParent();
        String dirRel = dir == null ? "" : relativePath(root, dir);
        String cardName = full.getFileName().toString();
        List<Map<String, Object>> images = imageFiles(root, dir);
        List<Map<String, Object>> similarList = new ArrayList<>();
        if (dir != null && Files.isDirectory(dir)) {
            for (Path file : listSorted(dir)) {
                String fileName = file.getFileName().toString();
                if (!Files.isRegularFile(file) || !fileName.endsWith(".md") || !fileName.startsWith("同类题_")) continue;
                String simText = readText(file);
                Map<String, Object> simMeta = parseFrontmatter(simText);
                String simType = text(simMeta.get("type"));
                if (!simType.isEmpty() && !"similar".equals(simType)) continue;
                String source = text(simMeta.get("source_card"));
                String sourceBase = source.isEmpty() ? "" : source.replace('\\', '/');
                int slash = sourceBase.lastIndexOf('/');
                if (slash >= 0) sourceBase = sourceBase.substring(slash + 1);
                if (!source.isEmpty() && !sourceBase.equals(cardName) && !source.contains(cardName)) continue;
                Map<String, Object> sim = new LinkedHashMap<>();
                sim.put("name", fileName);
                sim.put("relPath", relativePath(root, file));
                sim.put("meta", simMeta);
                sim.put("body", bodyAfterFrontmatter(simText));
                sim.put("dir", dirRel);
                sim.put("images", imageFiles(root, dir));
                similarList.add(sim);
            }
            Collator collator = Collator.getInstance(Locale.CHINA);
            similarList.sort((a, b) -> collator.compare(text(a.get("name")), text(b.get("name"))));
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("relPath", relativePath(root, full));
        out.put("dir", dirRel);
        out.put("images", images);
        out.put("meta", meta);
        out.put("body", body);
        out.put("similar", similarList);
        return out;
    }

    private List<Map<String, Object>> imageFiles(Path root, Path dir) {
        List<Map<String, Object>> images = new ArrayList<>();
        if (dir == null || !Files.isDirectory(dir)) return images;
        for (Path file : listSorted(dir)) {
            String fileName = file.getFileName().toString();
            int dot = fileName.lastIndexOf('.');
            String ext = dot < 0 ? "" : fileName.substring(dot).toLowerCase(Locale.ROOT);
            if (!Files.isRegularFile(file) || !IMAGE_EXT.contains(ext)) continue;
            Map<String, Object> image = new LinkedHashMap<>();
            image.put("name", fileName);
            image.put("path", relativePath(root, file));
            images.add(image);
        }
        return images;
    }

    private static List<Path> listSorted(Path dir) {
        List<Path> out = new ArrayList<>();
        try (Stream<Path> stream = Files.list(dir)) {
            stream.forEach(out::add);
        } catch (Exception ignored) {
        }
        Collator collator = Collator.getInstance(Locale.CHINA);
        out.sort((a, b) -> collator.compare(a.getFileName().toString(), b.getFileName().toString()));
        return out;
    }

    private static Path studentDir(Path root, String name, String group) {
        return group == null || group.isEmpty() ? root.resolve(name) : root.resolve(group).resolve(name);
    }

    private static Path resolveInside(Path root, String rel) {
        try {
            Path rootAbs = root.toAbsolutePath().normalize();
            Path full = rootAbs.resolve(rel == null ? "" : rel).normalize();
            if (!full.startsWith(rootAbs)) return null;
            return full;
        } catch (Exception ignored) {
            return null;
        }
    }

    private static String relativePath(Path root, Path full) {
        try {
            return root.toAbsolutePath().normalize().relativize(full.toAbsolutePath().normalize())
                    .toString().replace('\\', '/');
        } catch (Exception ignored) {
            return "";
        }
    }

    private static String readText(Path file) {
        try {
            String value = Files.readString(file, StandardCharsets.UTF_8);
            return value.startsWith("\uFEFF") ? value.substring(1) : value;
        } catch (Exception ignored) {
            return "";
        }
    }

    /** Node lib/data.js parseFrontmatter：只支持简单的 key: value 行与成对引号。 */
    static Map<String, Object> parseFrontmatter(String text) {
        Map<String, Object> meta = new LinkedHashMap<>();
        String value = text == null ? "" : text;
        if (!value.startsWith("---")) return meta;
        int end = value.indexOf("\n---", 3);
        if (end < 0) return meta;
        String inner = value.substring(3, end);
        for (String raw : inner.split("\\r?\\n", -1)) {
            String line = raw.trim();
            if (line.isEmpty() || line.startsWith("#")) continue;
            int at = line.indexOf(':');
            if (at < 0) continue;
            String key = line.substring(0, at).trim();
            String val = line.substring(at + 1).trim();
            if (val.length() >= 2 && val.charAt(0) == val.charAt(val.length() - 1)
                    && (val.charAt(0) == '"' || val.charAt(0) == '\'')) {
                val = val.substring(1, val.length() - 1);
            }
            if (!key.isEmpty()) meta.put(key, val);
        }
        return meta;
    }

    /** Node lib/data.js bodyAfterFrontmatter。 */
    static String bodyAfterFrontmatter(String text) {
        String value = text == null ? "" : text;
        if (!value.startsWith("---")) return value;
        int end = value.indexOf("\n---", 3);
        if (end < 0) return value;
        String rest = value.substring(end + 4);
        if (rest.startsWith("\r\n")) return rest.substring(2);
        if (rest.startsWith("\n")) return rest.substring(1);
        return rest;
    }

    static boolean isNonQuestionMarkdown(String value) {
        String text = value == null ? "" : value.replace('\\', '/');
        int slash = text.lastIndexOf('/');
        String base = slash >= 0 ? text.substring(slash + 1) : text;
        return NON_QUESTION_MARKDOWN.matcher(base).matches();
    }

    /** Node lib/data.js dateValue：必须是 YYYY-MM-DD；按本地日期解析（允许 JS 式日期溢出归并）。 */
    static LocalDate dateValue(String value) {
        if (value == null) return null;
        Matcher matcher = DATE_VALUE.matcher(value);
        if (!matcher.matches()) return null;
        try {
            int year = Integer.parseInt(matcher.group(1));
            int month = Integer.parseInt(matcher.group(2));
            int day = Integer.parseInt(matcher.group(3));
            return LocalDate.of(year, 1, 1).plusMonths(month - 1L).plusDays(day - 1L);
        } catch (Exception ignored) {
            return null;
        }
    }

    private static List<Map<String, Object>> sortedEntries(Map<String, Long> counts, int limit) {
        List<Map.Entry<String, Long>> entries = new ArrayList<>(counts.entrySet());
        Collator collator = Collator.getInstance(Locale.CHINA);
        entries.sort((a, b) -> {
            int byCount = Long.compare(b.getValue(), a.getValue());
            return byCount != 0 ? byCount : collator.compare(a.getKey(), b.getKey());
        });
        List<Map<String, Object>> out = new ArrayList<>();
        for (int index = 0; index < entries.size() && index < limit; index++) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("name", entries.get(index).getKey());
            item.put("count", entries.get(index).getValue());
            out.add(item);
        }
        return out;
    }

    /** Node lib/similar.js parseLegacySimilarCandidates。 */
    static List<Map<String, Object>> parseLegacySimilarCandidates(String body) {
        List<Map<String, Object>> candidates = new ArrayList<>();
        Map<String, Object> current = null;
        String text = body == null ? "" : body.replace("\r\n", "\n");
        for (String raw : text.split("\n", -1)) {
            String line = raw.trim();
            Matcher heading = HEADING.matcher(line);
            if (heading.matches()) {
                if (current != null && !text(current.get("question")).isEmpty()) candidates.add(current);
                current = new LinkedHashMap<>();
                current.put("title", heading.group(1).trim());
                current.put("question", "");
                current.put("answer", "");
                current.put("difficulty", "");
                current.put("source", "");
                current.put("similarity", "");
                continue;
            }
            if (current == null) continue;
            Matcher item = ITEM.matcher(line);
            if (item.matches()) {
                String key = item.group(1).trim();
                String value = item.group(2).trim();
                if ("题目摘录".equals(key)) current.put("question", value);
                else if ("答案/提示".equals(key)) current.put("answer", value);
                else if ("难度".equals(key)) current.put("difficulty", value);
                else if ("来源".equals(key)) current.put("source", value);
                else if ("相似点".equals(key)) current.put("similarity", value);
                continue;
            }
            Matcher bullet = BULLET.matcher(line);
            if (bullet.matches() && text(current.get("question")).isEmpty()) {
                String value = bullet.group(1).trim();
                Matcher answer = ANSWER_IN_BULLET.matcher(value);
                if (answer.matches()) {
                    current.put("question", answer.group(1).trim());
                    current.put("answer", answer.group(2).trim());
                } else {
                    current.put("question", value);
                    current.put("answer", "");
                }
            }
        }
        if (current != null && !text(current.get("question")).isEmpty()) candidates.add(current);
        return candidates;
    }

    // ================= 迁移与清理（Node lib/mongo-store.js） =================

    /** 把历史误收为错题的 周报_/重组卷_ 文档移到 documents（幂等，先于文件扫描执行）。 */
    private int quarantineNonQuestionCards(String ownerId) {
        List<Document> docs = mongo.collection("cards").find(Filters.eq("ownerId", ownerId)).into(new ArrayList<>());
        int moved = 0;
        for (Document card : docs) {
            if ("similar".equals(text(card.get("type")))) continue;
            String relPath = !text(card.get("relPath")).isEmpty() ? text(card.get("relPath")) : text(card.get("_id"));
            if (!isNonQuestionMarkdown(relPath)) continue;
            String bodyText = text(card.get("body"));
            String heading = "";
            for (String line : bodyText.split("\\r?\\n", -1)) {
                if (H1_LINE.matcher(line).matches()) {
                    heading = line;
                    break;
                }
            }
            String title = heading.replaceFirst("^#\\s+", "").trim();
            if (title.isEmpty()) {
                String name = relPath.replace('\\', '/');
                int slash = name.lastIndexOf('/');
                title = slash >= 0 ? name.substring(slash + 1) : name;
            }
            if (title.isEmpty()) title = relPath;
            boolean isPaper = PAPER_PATH.matcher(relPath).find();
            String docId = "source:" + relPath;
            Document setOnInsert = new Document("_id", docId)
                    .append("ownerId", ownerId)
                    .append("type", isPaper ? "组卷快照" : "学情周报")
                    .append("student", text(card.get("student")))
                    .append("title", title)
                    .append("path", relPath)
                    .append("date", text(card.get("date")))
                    .append("content", bodyText)
                    .append("source", "从错题卡片中移出的非题卡文档")
                    .append("createdAt", new Date())
                    .append("updatedAt", new Date());
            mongo.collection("documents").updateOne(
                    Filters.and(Filters.eq("ownerId", ownerId), Filters.eq("_id", docId)),
                    new Document("$setOnInsert", setOnInsert), new UpdateOptions().upsert(true));
            mongo.collection("cards").deleteOne(Filters.and(Filters.eq("ownerId", ownerId),
                    Filters.eq("_id", card.get("_id")), Filters.ne("type", "similar")));
            moved++;
        }
        return moved;
    }

    /** 把旧状态值（拓展/其它）规范化为「已分析 / 待分析」，并同步 meta.status。 */
    private int normalizeLegacyCardStatuses(String ownerId) {
        List<Document> docs = mongo.collection("cards").find(Filters.and(Filters.eq("ownerId", ownerId),
                Filters.nin("status", List.of("待分析", "已分析")))).into(new ArrayList<>());
        int normalized = 0;
        for (Document card : docs) {
            String status = text(card.get("status"));
            String next = "已分析".equals(status) || "拓展".equals(status) ? "已分析" : "待分析";
            Document patch = new Document("status", next).append("updatedAt", new Date());
            if (card.get("meta") instanceof Document meta) patch.append("meta.status", next);
            mongo.collection("cards").updateOne(Filters.and(Filters.eq("ownerId", ownerId),
                    Filters.eq("_id", card.get("_id"))), new Document("$set", patch));
            normalized++;
        }
        return normalized;
    }

    /** 把题卡内嵌的同类型题（similar 数组）拆成独立 similar 题卡；重复题只合并 relatedWrongIds。 */
    private int migrateEmbeddedSimilars(String ownerId) {
        List<Document> parents = mongo.collection("cards").find(Filters.and(Filters.eq("ownerId", ownerId),
                Filters.exists("similar.0"))).into(new ArrayList<>());
        int migrated = 0;
        for (Document parent : parents) {
            String parentId = BsonValues.idString(parent.get("_id"));
            Map<String, Object> parentMeta = mapOf(parent.get("meta"));
            List<?> embeddedList = parent.get("similar") instanceof List<?> list ? list : List.of();
            for (int embeddedIndex = 0; embeddedIndex < embeddedList.size(); embeddedIndex++) {
                Map<String, Object> embedded = mapOf(embeddedList.get(embeddedIndex));
                List<Map<String, Object>> candidates = parseLegacySimilarCandidates(text(embedded.get("body")));
                int index = 0;
                for (Map<String, Object> candidate : candidates) {
                    String rel = text(embedded.get("relPath"));
                    String name = text(embedded.get("name"));
                    String keyPart = !rel.isEmpty() ? rel : (!name.isEmpty() ? name : String.valueOf(embeddedIndex));
                    String legacyKey = parentId + "|" + keyPart + "|" + index;
                    index++;
                    String id = "similar_legacy_" + sha1Hex(legacyKey).substring(0, 20);
                    Document existing = mongo.collection("cards").find(Filters.and(Filters.eq("ownerId", ownerId),
                            Filters.eq("_id", id))).first();
                    if (existing != null) {
                        mergeRelatedWrong(ownerId, existing, parentId);
                        continue;
                    }
                    Map<String, Object> embeddedMeta = mapOf(embedded.get("meta"));
                    Map<String, Object> raw = new LinkedHashMap<>(candidate);
                    raw.put("topic", parent.get("topic"));
                    raw.put("topicId", !text(parent.get("topicId")).isEmpty() ? parent.get("topicId")
                            : parentMeta.get("topic_id"));
                    raw.put("point", parent.get("point"));
                    raw.put("cause", parent.get("cause"));
                    raw.put("difficulty", !text(candidate.get("difficulty")).isEmpty() ? candidate.get("difficulty")
                            : parent.get("difficulty"));
                    raw.put("source", !text(candidate.get("source")).isEmpty() ? candidate.get("source")
                            : "历史同类型题");
                    raw.put("relatedWrongIds", List.of(parentId));
                    raw.put("reviewCount", embeddedMeta.get("review_count"));
                    raw.put("status", "已分析".equals(text(embeddedMeta.get("status"))) ? "已分析" : "待分析");
                    raw.put("tags", embeddedMeta.get("tags") instanceof List<?> tags ? tags : List.of());
                    raw.put("images", embedded.get("images") instanceof List<?> images ? images : List.of());
                    Map<String, Object> record = similar.normalizeSimilarItem(raw, parentId, parent);
                    if (record == null) continue;
                    String dedupeKey = SimilarService.similarDedupeKey(record);
                    record.put("dedupeKey", dedupeKey);
                    Document duplicate = mongo.collection("cards").find(Filters.and(Filters.eq("ownerId", ownerId),
                            Filters.eq("type", "similar"), Filters.eq("dedupeKey", dedupeKey))).first();
                    if (duplicate != null) {
                        mergeRelatedWrong(ownerId, duplicate, parentId);
                        continue;
                    }
                    String studentName = !text(embeddedMeta.get("student")).isEmpty()
                            ? text(embeddedMeta.get("student")) : text(parent.get("student"));
                    String date = !text(embeddedMeta.get("date")).isEmpty()
                            ? text(embeddedMeta.get("date")) : text(parent.get("date"));
                    String grade = firstNonEmpty(text(parent.get("grade")), text(parentMeta.get("grade")));
                    Document doc = similar.buildLegacySimilarDocument(id, record, grade, studentName, date, legacyKey);
                    doc.put("ownerId", ownerId);
                    mongo.collection("cards").insertOne(doc);
                    migrated++;
                }
            }
        }
        return migrated;
    }

    private void mergeRelatedWrong(String ownerId, Document existing, String parentId) {
        List<String> oldIds = Values.stringList(existing.get("relatedWrongIds"));
        if (oldIds.contains(parentId)) return;
        LinkedHashSet<String> next = new LinkedHashSet<>(oldIds);
        next.add(parentId);
        mongo.collection("cards").updateOne(Filters.and(Filters.eq("ownerId", ownerId),
                        Filters.eq("_id", existing.get("_id"))),
                Updates.combine(Updates.set("relatedWrongIds", new ArrayList<>(next)),
                        Updates.set("updatedAt", new Date())));
    }

    // ================= 小工具 =================

    private static String text(Object value) {
        return value == null ? "" : String.valueOf(value);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> mapOf(Object value) {
        if (value instanceof Map<?, ?> map) {
            Map<String, Object> out = new LinkedHashMap<>();
            for (Map.Entry<?, ?> entry : map.entrySet()) out.put(String.valueOf(entry.getKey()), entry.getValue());
            return out;
        }
        return new LinkedHashMap<>();
    }

    private static String firstNonEmpty(String... values) {
        for (String value : values) {
            if (value != null && !value.isEmpty()) return value;
        }
        return "";
    }

    /** Node 的 Number.parseInt(x || '0', 10) 取非负整数（前导数字，非法为 0）。 */
    private static long jsParseInt(Object value) {
        String text = value == null ? "" : String.valueOf(value).trim();
        if (text.isEmpty()) return 0;
        Matcher matcher = LEADING_INT.matcher(text);
        if (!matcher.find()) return 0;
        try {
            return Math.max(0, Long.parseLong(matcher.group()));
        } catch (Exception ignored) {
            try {
                return Math.max(0, (long) Double.parseDouble(matcher.group()));
            } catch (Exception again) {
                return 0;
            }
        }
    }

    private static String sha1Hex(String value) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-1");
            byte[] bytes = digest.digest(value.getBytes(StandardCharsets.UTF_8));
            StringBuilder out = new StringBuilder(bytes.length * 2);
            for (byte b : bytes) out.append(String.format("%02x", b));
            return out.toString();
        } catch (Exception error) {
            throw new IllegalStateException(error);
        }
    }
}
