package com.cuoti.web.service;

import com.cuoti.web.config.MongoService;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.Sorts;
import org.bson.Document;
import org.bson.conversions.Bson;
import org.bson.types.ObjectId;
import org.springframework.stereotype.Service;

import java.text.Collator;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * 数据审计详细分栏（Node lib/data-audit.js 的 Java 迁移）：
 * - listAccountAuditSummariesPage：/api/superadmin/audit/accounts（筛选/排序/分页/汇总/可选值）
 * - listAllAuditLogs / listAccountAuditLogsFor：/api/superadmin/audit/logs 与账号/归档日志分栏
 * 合并 account_audit 与 data_audit_log 两类审计记录，补齐操作者/对象账号摘要与中文描述。
     * 账号详情各分栏（students/cards/papers/documents/importedFiles/ai）与归档分栏见后续批次。
 */
@Service
public class AuditDetailService {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final Map<String, String> EVENT_LABELS = eventLabels();
    private static final Pattern AUDIT_MARKUP = Pattern.compile("[#>*_`\\[\\]()!\\-]");
    private static final Pattern AUDIT_WHITESPACE = Pattern.compile("\\s+");

    private final MongoService mongo;
    private final DataAuditService dataAudit;
    private final AiConfigService aiConfig;

    public AuditDetailService(MongoService mongo, DataAuditService dataAudit, AiConfigService aiConfig) {
        this.mongo = mongo;
        this.dataAudit = dataAudit;
        this.aiConfig = aiConfig;
    }

    private static Map<String, String> eventLabels() {
        Map<String, String> labels = new LinkedHashMap<>();
        labels.put("registration_created", "提交注册申请");
        labels.put("registration_approved", "注册申请通过");
        labels.put("registration_rejected", "注册申请未通过");
        labels.put("profile_updated", "修改个人资料");
        labels.put("password_changed", "修改密码");
        labels.put("password_reset", "邮箱重置密码");
        labels.put("login_code", "验证码登录");
        labels.put("login_success", "密码登录成功");
        labels.put("logout", "退出登录");
        labels.put("email_verified", "验证邮箱");
        labels.put("verification_sent", "发送验证码");
        labels.put("verification_send_failed", "验证码发送失败");
        labels.put("account_request_created", "提交账号申请");
        labels.put("account_request_updated", "修改账号申请");
        labels.put("account_request_withdrawn", "撤回账号申请");
        labels.put("account_request_deleted", "删除账号申请");
        labels.put("account_request_deleted_batch", "批量删除账号申请");
        labels.put("account_request_rejected", "拒绝账号申请");
        labels.put("account_request_approved", "通过账号申请");
        labels.put("superadmin_user_updated", "管理员修改账号信息");
        labels.put("superadmin_user_deleted", "管理员注销账号并归档");
        labels.put("superadmin_users_deleted_batch", "管理员批量注销账号");
        labels.put("super_admin_promoted", "提升为超级管理员");
        labels.put("extra_super_admins_demoted", "调整超级管理员");
        labels.put("legacy_admin_demoted", "旧管理员角色降级");
        labels.put("admin_seeded", "创建初始管理员");
        labels.put("users_migrated_from_file", "迁移旧版账号");
        labels.put("data_exported", "导出数据包");
        labels.put("data_imported", "导入数据包");
        labels.put("data_transferred", "复制数据给账号");
        labels.put("account_deleted_archive", "注销账号并归档");
        return labels;
    }

    // ================= 分页辅助 =================

    private static int pageSize(Map<String, String> params, int fallback) {
        double number = parseNumber(params.get("pageSize"));
        if (number == 0) number = fallback;
        return (int) Math.min(100, Math.max(5, number));
    }

    private static int page(Map<String, String> params) {
        double number = parseNumber(params.get("page"));
        return (int) Math.max(1, number == 0 ? 1 : number);
    }

    private static double parseNumber(String raw) {
        if (raw == null || raw.isBlank()) return 0;
        try {
            return Double.parseDouble(raw.trim());
        } catch (Exception ignored) {
            return 0;
        }
    }

    private static Map<String, Object> paged(List<?> items, long total, int page, int pageSize) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", items);
        out.put("total", total);
        out.put("page", page);
        out.put("pageSize", pageSize);
        out.put("totalPages", Math.max(1, (long) Math.ceil((double) total / pageSize)));
        return out;
    }

    private static List<String> uniqueSorted(List<String> values) {
        LinkedHashSet<String> set = new LinkedHashSet<>();
        for (String value : values) {
            if (value == null) continue;
            String trimmed = value.trim();
            if (!trimmed.isEmpty()) set.add(trimmed);
        }
        List<String> out = new ArrayList<>(set);
        Collator zh = Collator.getInstance(Locale.CHINA);
        out.sort(zh);
        return out;
    }

    private static String auditIso(Object value) {
        String iso = UserService.iso(value);
        if (value == null) return "";
        if (iso.isEmpty() && value != null) return String.valueOf(value);
        return iso;
    }

    private static String text(Object value) {
        return value == null ? "" : String.valueOf(value);
    }

    private static boolean truthy(Object value) {
        return Values.truthy(value);
    }

    private static Pattern regex(String q) {
        return Pattern.compile(Pattern.quote(q), Pattern.CASE_INSENSITIVE);
    }

    private static String clip(Object value, int max) {
        String text = AUDIT_MARKUP.matcher(text(value)).replaceAll(" ");
        text = AUDIT_WHITESPACE.matcher(text).replaceAll(" ").trim();
        return text.length() > max ? text.substring(0, max) + "…" : text;
    }

    private static String plainPreview(Object value, int max) {
        if (value == null) return "";
        if (value instanceof String s) return clip(s, max);
        try {
            return clip(MAPPER.writeValueAsString(BsonValues.jsonSafe(value)), max);
        } catch (Exception ignored) {
            return "";
        }
    }

    // ================= /api/superadmin/audit/accounts =================

    public Map<String, Object> listAccountAuditSummariesPage(Map<String, String> params) {
        List<Map<String, Object>> all = dataAudit.listAccountAuditSummaries();
        int pageSize = pageSize(params, 10);
        int page = page(params);
        String accountId = text(params.get("accountId")).trim();
        String keyword = text(params.get("keyword")).trim().toLowerCase(Locale.ROOT);
        String status = params.getOrDefault("status", "all");
        String role = params.getOrDefault("role", "all");
        String hasData = params.getOrDefault("hasData", "all");
        List<Map<String, Object>> items = new ArrayList<>();
        for (Map<String, Object> account : all) {
            String id = text(account.get("id"));
            Object accountNum = account.get("accountId");
            if (!accountId.isEmpty() && !String.valueOf(accountNum == null ? "" : accountNum).equals(accountId) && !id.equals(accountId)) continue;
            if (!"all".equals(status) && !status.equals(text(account.get("status")))) continue;
            if (!"all".equals(role) && !role.equals(text(account.get("role")).isEmpty() ? "user" : text(account.get("role")))) continue;
            if (!"all".equals(hasData)) {
                long total = 0;
                if (account.get("counts") instanceof Map<?, ?> counts) {
                    for (Object v : counts.values()) total += v instanceof Number n ? n.longValue() : 0;
                }
                if ("yes".equals(hasData) && total <= 0) continue;
                if ("no".equals(hasData) && total > 0) continue;
            }
            if (!keyword.isEmpty()) {
                String hay = (text(account.get("displayName")) + " " + text(account.get("email")) + " " + id + " "
                        + text(accountNum)).toLowerCase(Locale.ROOT);
                if (!hay.contains(keyword)) continue;
            }
            items.add(account);
        }
        String sort = params.getOrDefault("sort", "accountId");
        Collator zh = Collator.getInstance(Locale.CHINA);
        switch (sort) {
            case "lastLoginDesc" -> items.sort((a, b) -> text(b.get("lastLoginAt")).compareTo(text(a.get("lastLoginAt"))));
            case "createdDesc" -> items.sort((a, b) -> text(b.get("createdAt")).compareTo(text(a.get("createdAt"))));
            case "name" -> items.sort((a, b) -> zh.compare(text(a.get("displayName")), text(b.get("displayName"))));
            case "studentsDesc" -> items.sort((a, b) -> Long.compare(count(b, "students"), count(a, "students")));
            case "cardsDesc" -> items.sort((a, b) -> Long.compare(count(b, "cards"), count(a, "cards")));
            case "documentsDesc" -> items.sort((a, b) -> Long.compare(count(b, "documents"), count(a, "documents")));
            case "papersDesc" -> items.sort((a, b) -> Long.compare(count(b, "papers"), count(a, "papers")));
            default -> {
            }
        }
        long total = items.size();
        Map<String, Object> totals = new LinkedHashMap<>();
        totals.put("accounts", items.size());
        for (String key : List.of("students", "cards", "wrongCards", "similarCards", "papers", "documents", "reports", "profiles", "importedFiles")) {
            long sum = 0;
            for (Map<String, Object> account : items) {
                if (account.get("counts") instanceof Map<?, ?> counts && counts.get(key) instanceof Number n) sum += n.longValue();
            }
            totals.put(key, sum);
        }
        int from = Math.min(items.size(), (page - 1) * pageSize);
        int to = Math.min(items.size(), from + pageSize);
        List<Map<String, Object>> pageItems = new ArrayList<>(items.subList(from, to));
        Map<String, Object> out = paged(pageItems, total, page, pageSize);
        out.put("totalAll", all.size());
        out.put("totals", totals);
        Map<String, Object> facets = new LinkedHashMap<>();
        List<String> statuses = new ArrayList<>();
        List<String> roles = new ArrayList<>();
        for (Map<String, Object> account : all) {
            statuses.add(text(account.get("status")));
            roles.add(text(account.get("role")).isEmpty() ? "user" : text(account.get("role")));
        }
        facets.put("statuses", uniqueSorted(statuses));
        facets.put("roles", uniqueSorted(roles));
        out.put("facets", facets);
        return out;
    }

    private static long count(Map<String, Object> account, String key) {
        if (!(account.get("counts") instanceof Map<?, ?> counts)) return 0;
        Object value = counts.get(key);
        return value instanceof Number n ? n.longValue() : 0;
    }

    // ================= /api/superadmin/audit/logs 与合并日志 =================

    public Map<String, Object> listAllAuditLogs(Map<String, String> params) {
        int page = page(params);
        int pageSize = pageSize(params, 15);
        String accountRef = text(params.get("accountId")).trim();
        Document user = null;
        if (!accountRef.isEmpty()) {
            if (accountRef.matches("\\d+")) {
                try {
                    user = mongo.collection("users").find(Filters.eq("accountId", Long.parseLong(accountRef))).first();
                } catch (Exception ignored) {
                }
            } else {
                user = mongo.collection("users").find(Filters.eq("id", accountRef)).first();
            }
            if (user == null && accountRef.matches("\\d+")) {
                Document archive = mongo.collection("data_audits").find(Filters.and(
                        Filters.eq("type", "account_deleted"), Filters.eq("targetAccountId", Long.parseLong(accountRef))))
                        .sort(Sorts.descending("createdAt")).first();
                if (archive != null) {
                    user = new Document("id", archive.get("targetOwnerId")).append("accountId", archive.get("targetAccountId"))
                            .append("displayName", text(archive.get("targetDisplayName")));
                }
            }
            if (user == null) {
                Map<String, Object> empty = paged(new ArrayList<>(), 0, page, pageSize);
                empty.put("eventOptions", new ArrayList<>());
                return empty;
            }
        }
        List<Map<String, Object>> items = mergeLogs(user == null ? "" : text(user.get("id")),
                user == null ? null : (user.get("accountId") instanceof Number n ? n.longValue() : null));
        List<Map<String, Object>> filtered = filterLogItems(items, params);
        return logPage(filtered, page, pageSize);
    }

    public Map<String, Object> listAccountAuditLogsFor(String ownerId, Object accountId, Map<String, String> params) {
        int page = page(params);
        int pageSize = pageSize(params, 15);
        Long accountNumber = accountId instanceof Number n ? n.longValue() : null;
        List<Map<String, Object>> items = mergeLogs(ownerId == null ? "" : ownerId, accountNumber);
        List<Map<String, Object>> filtered = filterLogItems(items, params);
        return logPage(filtered, page, pageSize);
    }

    private static Map<String, Object> logPage(List<Map<String, Object>> items, int page, int pageSize) {
        int from = Math.min(items.size(), (page - 1) * pageSize);
        int to = Math.min(items.size(), from + pageSize);
        Map<String, Object> out = paged(new ArrayList<>(items.subList(from, to)), items.size(), page, pageSize);
        List<String> events = new ArrayList<>();
        for (Map<String, Object> item : items) events.add(text(item.get("event")));
        out.put("eventOptions", uniqueSorted(events));
        return out;
    }

    @SuppressWarnings("unchecked")
    private List<Map<String, Object>> mergeLogs(String ownerId, Long accountId) {
        List<Bson> accountClauses = new ArrayList<>();
        List<Bson> dataClauses = new ArrayList<>();
        boolean scoped = ownerId != null && !ownerId.isEmpty();
        if (scoped) {
            accountClauses.add(Filters.eq("userId", ownerId));
            accountClauses.add(Filters.eq("actorId", ownerId));
            dataClauses.add(Filters.eq("actorId", ownerId));
            if (accountId != null) dataClauses.add(Filters.eq("details.targetAccountId", accountId));
        }
        List<Document> accountDocs = mongo.collection("account_audit")
                .find(scoped ? Filters.or(accountClauses) : new Document())
                .sort(Sorts.descending("at")).limit(5000).into(new ArrayList<>());
        List<Document> dataDocs = mongo.collection("data_audit_log")
                .find(scoped ? Filters.or(dataClauses) : new Document())
                .sort(Sorts.descending("at")).limit(5000).into(new ArrayList<>());

        Set<String> ids = new LinkedHashSet<>();
        Set<Long> nums = new LinkedHashSet<>();
        for (Document doc : accountDocs) {
            if (doc.get("userId") != null) ids.add(text(doc.get("userId")));
            if (doc.get("actorId") != null) ids.add(text(doc.get("actorId")));
        }
        for (Document doc : dataDocs) {
            if (doc.get("actorId") != null) ids.add(text(doc.get("actorId")));
            if (doc.get("details") instanceof Document details && details.get("targetAccountId") instanceof Number n) {
                nums.add(n.longValue());
            }
        }
        Map<String, Document> userById = new LinkedHashMap<>();
        Map<String, Document> userByAccount = new LinkedHashMap<>();
        List<Bson> userClauses = new ArrayList<>();
        if (!ids.isEmpty()) userClauses.add(Filters.in("id", ids));
        if (!nums.isEmpty()) userClauses.add(Filters.in("accountId", nums));
        if (!userClauses.isEmpty()) {
            for (Document user : mongo.collection("users").find(Filters.or(userClauses)).into(new ArrayList<>())) {
                userById.put(text(user.get("id")), user);
                if (user.get("accountId") != null) userByAccount.put(text(user.get("accountId")), user);
            }
        }
        List<Map<String, Object>> items = new ArrayList<>();
        Set<String> seen = new LinkedHashSet<>();
        for (Document doc : accountDocs) {
            String at = auditIso(doc.get("at"));
            Document actor = resolveUser(userById, userByAccount, doc.get("actorId") != null ? text(doc.get("actorId")) : text(doc.get("userId")), null);
            Document subject = resolveUser(userById, userByAccount, text(doc.get("userId")), null);
            String key = "account:" + (doc.get("_id") != null ? text(doc.get("_id")) : at + ":" + text(doc.get("event")));
            if (!seen.add(key)) continue;
            String event = doc.get("event") == null ? "unknown" : text(doc.get("event"));
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("key", key);
            item.put("source", "account");
            item.put("event", event);
            item.put("eventLabel", EVENT_LABELS.getOrDefault(event, event));
            item.put("description", eventDescription("account", event, doc));
            item.put("at", at);
            item.put("actor", userSummary(actor));
            item.put("subject", userSummary(subject));
            item.put("direction", scoped ? (ownerId.equals(text(doc.get("actorId"))) ? "actor" : "subject") : "");
            Map<String, Object> details = new LinkedHashMap<>();
            details.put("type", doc.get("type") == null ? "" : doc.get("type"));
            details.put("status", doc.get("status") == null ? "" : doc.get("status"));
            details.put("count", doc.get("count") == null ? null : doc.get("count"));
            details.put("requestId", doc.get("requestId") == null ? "" : doc.get("requestId"));
            details.put("archiveId", doc.get("archiveId") == null ? "" : doc.get("archiveId"));
            item.put("details", BsonValues.jsonSafe(details));
            items.add(item);
        }
        for (Document doc : dataDocs) {
            String at = auditIso(doc.get("at"));
            Document actor = resolveUser(userById, userByAccount, text(doc.get("actorId")),
                    doc.get("actorAccountId") instanceof Number n ? n.longValue() : null);
            Document target = null;
            if (doc.get("details") instanceof Document details && details.get("targetAccountId") instanceof Number n) {
                target = resolveUser(userById, userByAccount, "", n.longValue());
            }
            String key = "data:" + (doc.get("_id") != null ? text(doc.get("_id")) : at + ":" + text(doc.get("event")));
            if (!seen.add(key)) continue;
            String event = doc.get("event") == null ? "unknown" : text(doc.get("event"));
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("key", key);
            item.put("source", "data");
            item.put("event", event);
            item.put("eventLabel", EVENT_LABELS.getOrDefault(event, event));
            item.put("description", eventDescription("data", event, doc));
            item.put("at", at);
            item.put("actor", userSummary(actor));
            item.put("subject", userSummary(target));
            item.put("direction", scoped ? (ownerId.equals(text(doc.get("actorId"))) ? "actor" : "subject") : "");
            item.put("details", doc.get("details") instanceof Document details ? BsonValues.jsonSafe(details) : new LinkedHashMap<>());
            items.add(item);
        }
        items.sort((a, b) -> text(b.get("at")).compareTo(text(a.get("at"))));
        return items;
    }

    private static Document resolveUser(Map<String, Document> byId, Map<String, Document> byAccount, String userId, Long accountNum) {
        if (userId != null && !userId.isEmpty() && byId.containsKey(userId)) return byId.get(userId);
        if (accountNum != null && byAccount.containsKey(String.valueOf(accountNum))) return byAccount.get(String.valueOf(accountNum));
        return null;
    }

    private static Map<String, Object> userSummary(Document user) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", user == null ? "" : text(user.get("id")));
        out.put("accountId", user == null || !(user.get("accountId") instanceof Number n) ? null : n.longValue());
        if (user == null) {
            out.put("displayName", "");
        } else {
            String name = text(user.get("displayName"));
            if (name.isEmpty()) name = text(user.get("username"));
            out.put("displayName", name);
        }
        return out;
    }

    private static String eventDescription(String source, String event, Document doc) {
        Document details = doc.get("details") instanceof Document d ? d : new Document();
        if ("data".equals(source)) {
            if ("data_transferred".equals(event)) {
                String target = text(details.get("targetDisplayName"));
                String suffix = "";
                if (details.get("counts") instanceof Document counts) {
                    List<String> parts = new ArrayList<>();
                    for (Map.Entry<String, Object> entry : counts.entrySet()) {
                        long value = entry.getValue() instanceof Number n ? n.longValue() : 0;
                        if (value != 0) parts.add(entry.getKey() + " " + value);
                    }
                    if (!parts.isEmpty()) suffix = "（" + String.join("，", parts) + "）";
                }
                return "把数据复制给 " + (target.isEmpty() ? "账号 " + text(details.get("targetAccountId")) : target) + suffix;
            }
            if ("account_deleted_archive".equals(event)) {
                String target = text(details.get("targetDisplayName"));
                return "注销账号并归档" + (target.isEmpty() ? "" : "：" + target);
            }
            if ("data_exported".equals(event)) {
                String exportId = text(details.get("exportId"));
                return "导出数据包" + (exportId.isEmpty() ? "" : "（" + exportId + "）");
            }
            if ("data_imported".equals(event)) {
                String exportId = text(details.get("exportId"));
                return "导入数据包" + (exportId.isEmpty() ? "" : "（" + exportId + "）");
            }
            return EVENT_LABELS.getOrDefault(event, event);
        }
        String label = EVENT_LABELS.getOrDefault(event, event == null ? "" : event);
        String type = text(doc.get("type"));
        String typeLabel = "email_change".equals(type) ? "邮箱修改" : "account_delete".equals(type) ? "注销账号" : (type.isEmpty() ? "账号" : type);
        if (List.of("account_request_created", "account_request_updated", "account_request_withdrawn",
                "account_request_rejected", "account_request_approved").contains(event)) {
            return label + "（" + typeLabel + "）";
        }
        if ("account_request_deleted".equals(event)) return "删除账号申请（" + typeLabel + "）";
        if ("account_request_deleted_batch".equals(event)) return "批量删除账号申请 " + numberText(doc.get("count")) + " 条";
        if ("superadmin_user_updated".equals(event)) {
            String status = text(doc.get("status"));
            return "管理员更新账号信息" + (status.isEmpty() ? "" : "（状态 " + status + "）");
        }
        if ("superadmin_user_deleted".equals(event)) return "管理员注销账号并归档";
        if ("superadmin_users_deleted_batch".equals(event)) return "管理员批量注销账号 " + numberText(doc.get("count")) + " 个";
        if ("login_code".equals(event)) return "使用邮箱验证码登录";
        if ("login_success".equals(event)) return "使用密码登录成功";
        if ("email_verified".equals(event)) return "验证邮箱成功";
        if ("verification_sent".equals(event)) return "发送了邮箱验证码";
        if ("verification_send_failed".equals(event)) return "发送邮箱验证码失败";
        if ("admin_seeded".equals(event)) return "创建初始超级管理员";
        if ("super_admin_promoted".equals(event)) return "提升为超级管理员";
        if ("extra_super_admins_demoted".equals(event)) return "调整多余的超级管理员 " + numberText(doc.get("count")) + " 个";
        if ("legacy_admin_demoted".equals(event)) return "旧管理员角色降级 " + numberText(doc.get("count")) + " 个";
        if ("users_migrated_from_file".equals(event)) return "从旧版文件迁移账号 " + numberText(doc.get("count")) + " 个";
        return label;
    }

    private static String numberText(Object value) {
        if (value instanceof Number n) return String.valueOf(n.longValue());
        try {
            return String.valueOf((long) Double.parseDouble(text(value)));
        } catch (Exception ignored) {
            return "0";
        }
    }

    private static List<Map<String, Object>> filterLogItems(List<Map<String, Object>> items, Map<String, String> params) {
        String category = params.getOrDefault("category", "all");
        String event = text(params.get("event")).trim();
        String q = text(params.get("q")).trim().toLowerCase(Locale.ROOT);
        String direction = params.getOrDefault("direction", "all");
        String from = text(params.get("dateFrom")).trim();
        String to = text(params.get("dateTo")).trim();
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> item : items) {
            if (!"all".equals(category) && !category.equals(text(item.get("source")))) continue;
            if (!event.isEmpty() && !event.equals(text(item.get("event")))) continue;
            if (!"all".equals(direction) && !direction.equals(text(item.get("direction")))) continue;
            String at = text(item.get("at"));
            String atDate = at.length() >= 10 ? at.substring(0, 10) : at;
            if (!from.isEmpty() && atDate.compareTo(from) < 0) continue;
            if (!to.isEmpty() && atDate.compareTo(to) > 0) continue;
            if (!q.isEmpty()) {
                Map<String, Object> actor = item.get("actor") instanceof Map<?, ?> a ? castMap(a) : Map.of();
                Map<String, Object> subject = item.get("subject") instanceof Map<?, ?> s ? castMap(s) : Map.of();
                Object details = item.get("details");
                Map<String, Object> detailMap = details instanceof Map<?, ?> d ? castMap(d) : Map.of();
                String hay;
                try {
                    hay = (text(item.get("event")) + " " + text(item.get("eventLabel")) + " " + text(item.get("description")) + " "
                            + text(actor.get("displayName")) + " " + text(subject.get("displayName")) + " " + text(detailMap.get("type"))
                            + " " + text(detailMap.get("status")) + " " + text(detailMap.get("title")) + " " + MAPPER.writeValueAsString(detailMap))
                            .toLowerCase(Locale.ROOT);
                } catch (Exception ignored) {
                    hay = "";
                }
                if (!hay.contains(q)) continue;
            }
            out.add(item);
        }
        return out;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> castMap(Map<?, ?> map) {
        return (Map<String, Object>) map;
    }

    // ================= AI 审计摘要（后续账号详情用） =================

    public Map<String, Object> aiAuditSummary(String ownerId) {
        Map<String, Object> out = new LinkedHashMap<>();
        Map<String, Object> pub = null;
        try {
            pub = aiConfig.publicAiConfig(ownerId);
        } catch (Exception ignored) {
        }
        List<Map<String, Object>> configs = new ArrayList<>();
        if (pub != null && pub.get("configs") instanceof List<?> list) {
            for (Object item : list) {
                if (!(item instanceof Map<?, ?> raw)) continue;
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("id", text(raw.get("id")));
                row.put("name", text(raw.get("name")).isEmpty() ? "未命名配置" : text(raw.get("name")));
                row.put("baseUrl", text(raw.get("baseUrl")));
                row.put("model", text(raw.get("model")));
                row.put("hasKey", Boolean.TRUE.equals(raw.get("hasKey")));
                configs.add(row);
            }
        }
        boolean available = false;
        try {
            available = Files.exists(aiConfig.ownerSettingsFile(ownerId));
        } catch (Exception ignored) {
        }
        out.put("available", available);
        out.put("configs", configs);
        String active = pub == null ? "" : text(pub.get("activeConfigId"));
        if (active.isEmpty() && !configs.isEmpty()) active = text(configs.get(0).get("id"));
        out.put("activeConfigId", active);
        out.put("prompts", pub == null ? null : pub.get("prompts"));
        return out;
    }

    /**
     * 账号详情需要的审计摘要（Node getAccountAuditOverview 的 Java 移植）；后续批次接入 /api/superadmin/audit/account。
     */
    public Map<String, Object> accountAuditOverview(String ownerId) {
        String id = text(ownerId).trim();
        if (id.isEmpty()) return null;
        Document user = mongo.collection("users").find(Filters.eq("id", id)).first();
        if (user == null) return null;
        long students = mongo.collection("students").countDocuments(Filters.eq("ownerId", id));
        long cards = mongo.collection("cards").countDocuments(Filters.eq("ownerId", id));
        long similar = mongo.collection("cards").countDocuments(Filters.and(Filters.eq("ownerId", id), Filters.eq("type", "similar")));
        long papers = mongo.collection("papers").countDocuments(Filters.eq("ownerId", id));
        long documents = mongo.collection("documents").countDocuments(Filters.eq("ownerId", id));
        long reports = mongo.collection("documents").countDocuments(Filters.and(Filters.eq("ownerId", id), Filters.eq("type", "学习报告")));
        long profiles = mongo.collection("documents").countDocuments(Filters.and(Filters.eq("ownerId", id), Filters.eq("type", "学生画像分析")));
        long importedFiles = mongo.collection("imported_files").countDocuments(Filters.eq("ownerId", id));
        long accountLogs = mongo.collection("account_audit").countDocuments(Filters.or(Filters.eq("userId", id), Filters.eq("actorId", id)));
        List<Bson> dataClauses = new ArrayList<>();
        dataClauses.add(Filters.eq("actorId", id));
        if (user.get("accountId") instanceof Number n) dataClauses.add(Filters.eq("details.targetAccountId", n));
        long dataLogs = mongo.collection("data_audit_log").countDocuments(Filters.or(dataClauses));
        Map<String, Object> ai = aiAuditSummary(id);
        Map<String, Object> counts = new LinkedHashMap<>();
        counts.put("students", students);
        counts.put("cards", cards);
        counts.put("wrongCards", Math.max(0, cards - similar));
        counts.put("similarCards", similar);
        counts.put("papers", papers);
        counts.put("documents", documents);
        counts.put("reports", reports);
        counts.put("profiles", profiles);
        counts.put("importedFiles", importedFiles);
        counts.put("accountLogs", accountLogs);
        counts.put("dataLogs", dataLogs);
        counts.put("logs", accountLogs + dataLogs);
        counts.put("aiConfigs", ai.get("configs") instanceof List<?> l ? l.size() : 0);
        Long accountNumber = user.get("accountId") instanceof Number n ? n.longValue() : null;
        Map<String, Object> recentLogs = listAccountAuditLogsFor(id, accountNumber, Map.of("page", "1", "pageSize", "6"));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("kind", "account");
        out.put("id", user.get("id"));
        out.put("accountId", accountNumber);
        String displayName = text(user.get("displayName"));
        if (displayName.isEmpty()) displayName = text(user.get("username"));
        if (displayName.isEmpty()) displayName = "未命名账号";
        out.put("displayName", displayName);
        out.put("email", text(user.get("email")));
        out.put("status", text(user.get("status")).isEmpty() ? "active" : text(user.get("status")));
        out.put("role", "super_admin".equals(text(user.get("role"))) ? "super_admin" : "user");
        out.put("createdAt", auditIso(user.get("createdAt")));
        out.put("updatedAt", auditIso(user.get("updatedAt")));
        out.put("lastLoginAt", auditIso(user.get("lastLoginAt")));
        out.put("profile", safeProfile(user.get("profile")));
        out.put("counts", counts);
        Map<String, Object> aiOut = new LinkedHashMap<>();
        aiOut.put("available", ai.get("available"));
        aiOut.put("configs", ai.get("configs"));
        aiOut.put("activeConfigId", text(ai.get("activeConfigId")));
        out.put("ai", aiOut);
        out.put("recentLogs", recentLogs.get("items"));
        out.put("facets", accountAuditFacets(id));
        return out;
    }

    private Map<String, Object> safeProfile(Object raw) {
        Document profile = raw instanceof Document d ? d : new Document();
        Map<String, Object> out = new LinkedHashMap<>();
        for (String key : List.of("school", "subject", "contact", "bio", "birthday")) out.put(key, text(profile.get(key)));
        out.put("hasAvatar", profile.get("avatar") != null && !text(profile.get("avatar")).isEmpty());
        out.put("avatarCrop", BsonValues.jsonSafe(profile.get("avatarCrop")));
        return out;
    }

    private List<String> distinctSorted(String collection, String field, Bson match) {
        try {
            LinkedHashSet<String> values = new LinkedHashSet<>();
            for (Document doc : mongo.collection(collection).find(match).into(new ArrayList<>())) {
                Object value = doc.get(field);
                if (value instanceof List<?> list) {
                    for (Object item : list) {
                        String text = text(item).trim();
                        if (!text.isEmpty()) values.add(text);
                    }
                } else {
                    String text = text(value).trim();
                    if (!text.isEmpty()) values.add(text);
                }
            }
            List<String> out = new ArrayList<>(values);
            Collator zh = Collator.getInstance(Locale.CHINA);
            out.sort(zh);
            return out;
        } catch (Exception ignored) {
            return new ArrayList<>();
        }
    }

    private Map<String, Object> accountAuditFacets(String ownerId) {
        Bson match = Filters.eq("ownerId", ownerId);
        List<String> groupFields = distinctSorted("students", "group", match);
        groupFields.addAll(distinctSorted("students", "class_name", match));
        Map<String, Object> facets = new LinkedHashMap<>();
        facets.put("studentGrades", distinctSorted("students", "grade", match));
        facets.put("studentGroups", uniqueSorted(groupFields));
        facets.put("cardStudents", distinctSorted("cards", "student", match));
        facets.put("cardGrades", distinctSorted("cards", "grade", match));
        facets.put("cardTopics", distinctSorted("cards", "topic", match));
        facets.put("cardPoints", distinctSorted("cards", "point", match));
        facets.put("cardCauses", distinctSorted("cards", "cause", match));
        facets.put("cardDifficulties", distinctSorted("cards", "difficulty", match));
        facets.put("cardStatuses", distinctSorted("cards", "status", match));
        facets.put("cardSources", distinctSorted("cards", "source", match));
        facets.put("cardTags", distinctSorted("cards", "tags", match));
        facets.put("paperStudents", distinctSorted("papers", "student", match));
        facets.put("documentTypes", distinctSorted("documents", "type", match));
        facets.put("documentStudents", distinctSorted("documents", "student", match));
        facets.put("importedKinds", distinctSorted("imported_files", "kind", match));
        facets.put("importedStudents", distinctSorted("imported_files", "student", match));
        facets.put("importedNames", distinctSorted("imported_files", "name", match));
        Map<String, Object> blanks = new LinkedHashMap<>();
        long blankGrade = mongo.collection("students").countDocuments(Filters.and(match,
                Filters.or(Filters.eq("grade", ""), Filters.eq("grade", null), Filters.exists("grade", false))));
        long blankGroup = mongo.collection("students").countDocuments(Filters.and(match,
                Filters.or(Filters.eq("group", ""), Filters.eq("group", null), Filters.exists("group", false),
                        Filters.eq("class_name", ""), Filters.eq("class_name", null), Filters.exists("class_name", false))));
        long blankCardStudent = mongo.collection("cards").countDocuments(Filters.and(match,
                Filters.or(Filters.eq("student", ""), Filters.eq("student", null), Filters.exists("student", false))));
        blanks.put("studentGrade", blankGrade > 0);
        blanks.put("studentGroup", blankGroup > 0);
        blanks.put("cardStudent", blankCardStudent > 0);
        facets.put("blanks", blanks);
        return facets;
    }

    // ================= 审计详情：账号分栏 =================

    public Map<String, Object> queryAccountAuditSection(String ownerId, Map<String, String> params) {
        String id = text(ownerId).trim();
        if (id.isEmpty()) return null;
        Document user = mongo.collection("users").find(Filters.eq("id", id)).first();
        if (user == null) return null;
        String section = params.getOrDefault("section", "overview");
        if (!List.of("overview", "students", "cards", "papers", "documents", "importedFiles", "logs", "ai").contains(section)) section = "overview";
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("section", section);
        if ("overview".equals(section)) {
            out.put("overview", accountAuditOverview(id));
            return out;
        }
        if ("ai".equals(section)) {
            Map<String, Object> ai = aiAuditSummary(id);
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", "ai");
            item.putAll(ai);
            out.put("items", List.of(item));
            out.put("total", 1);
            out.put("page", 1);
            out.put("pageSize", 1);
            out.put("totalPages", 1);
            return out;
        }
        if ("logs".equals(section)) {
            out.putAll(listAccountAuditLogsFor(id, user.get("accountId") instanceof Number n ? n.longValue() : null, params));
            return out;
        }
        Map<String, Object> result = switch (section) {
            case "students" -> studentsSection(id, params);
            case "cards" -> cardsSection(id, params);
            case "papers" -> papersSection(id, params);
            case "documents" -> documentsSection(id, params);
            default -> importedSection(id, params);
        };
        out.putAll(result);
        return out;
    }

    private static int skipOf(int page, int pageSize) {
        return (page - 1) * pageSize;
    }

    private Map<String, Object> studentsSection(String ownerId, Map<String, String> params) {
        int page = page(params), pageSize = pageSize(params, 10);
        List<Bson> conditions = new ArrayList<>();
        conditions.add(Filters.eq("ownerId", ownerId));
        String grade = text(params.get("grade"));
        if (!grade.isEmpty() && !"all".equals(grade)) conditions.add(Filters.eq("grade", grade));
        String group = text(params.get("group"));
        if (!group.isEmpty() && !"all".equals(group)) {
            if ("__none__".equals(group)) {
                conditions.add(Filters.or(Filters.eq("group", ""), Filters.eq("group", null), Filters.exists("group", false),
                        Filters.eq("class_name", ""), Filters.eq("class_name", null), Filters.exists("class_name", false)));
            } else {
                conditions.add(Filters.or(Filters.eq("group", group), Filters.eq("class_name", group)));
            }
        }
        String q = text(params.get("q")).trim();
        if (!q.isEmpty()) {
            Pattern rx = regex(q);
            conditions.add(Filters.or(Filters.regex("name", rx), Filters.regex("grade", rx),
                    Filters.regex("group", rx), Filters.regex("class_name", rx)));
        }
        Bson query = Filters.and(conditions);
        long total = mongo.collection("students").countDocuments(query);
        String sort = text(params.get("sort"));
        Bson sortBson = switch (sort) {
            case "newest" -> Sorts.descending("created_at");
            case "oldest" -> Sorts.ascending("created_at");
            case "nameDesc" -> Sorts.descending("name");
            default -> Sorts.ascending("name");
        };
        List<Map<String, Object>> items = new ArrayList<>();
        mongo.collection("students").find(query).sort(sortBson).skip(skipOf(page, pageSize)).limit(pageSize)
                .forEach(doc -> items.add(studentSummary(doc)));
        return paged(items, total, page, pageSize);
    }

    private Map<String, Object> cardsSection(String ownerId, Map<String, String> params) {
        int page = page(params), pageSize = pageSize(params, 10);
        List<Bson> conditions = new ArrayList<>();
        conditions.add(Filters.eq("ownerId", ownerId));
        String cardType = text(params.get("cardType"));
        if ("similar".equals(cardType)) conditions.add(Filters.eq("type", "similar"));
        else if ("wrong".equals(cardType)) conditions.add(Filters.ne("type", "similar"));
        String student = text(params.get("student"));
        if (!student.isEmpty() && !"all".equals(student)) {
            if ("__none__".equals(student)) conditions.add(Filters.or(Filters.eq("student", ""), Filters.eq("student", null), Filters.exists("student", false)));
            else conditions.add(Filters.eq("student", student));
        }
        for (String field : List.of("grade", "topic", "point", "cause", "difficulty", "status", "source")) {
            String value = text(params.get(field));
            if (!value.isEmpty() && !"all".equals(value)) conditions.add(Filters.eq(field, value));
        }
        String tag = text(params.get("tag"));
        if (!tag.isEmpty()) conditions.add(Filters.eq("tags", tag));
        String hasImages = text(params.get("hasImages"));
        if ("yes".equals(hasImages)) conditions.add(Filters.exists("images.0", true));
        else if ("no".equals(hasImages)) conditions.add(Filters.or(Filters.exists("images", false), Filters.size("images", 0)));
        String dateFrom = text(params.get("dateFrom")), dateTo = text(params.get("dateTo"));
        if (!dateFrom.isEmpty()) conditions.add(Filters.gte("date", dateFrom));
        if (!dateTo.isEmpty()) conditions.add(Filters.lte("date", dateTo));
        String q = text(params.get("q")).trim();
        if (!q.isEmpty()) {
            Pattern rx = regex(q);
            List<Bson> ors = new ArrayList<>();
            for (String field : List.of("question", "body", "myAnswer", "correctAnswer", "answer", "analysis", "student", "topic", "point", "cause", "tags", "source", "note")) {
                ors.add(Filters.regex(field, rx));
            }
            conditions.add(Filters.or(ors));
        }
        Bson query = Filters.and(conditions);
        long total = mongo.collection("cards").countDocuments(query);
        String sort = text(params.get("sort"));
        Bson sortBson = switch (sort) {
            case "dateAsc" -> Sorts.orderBy(Sorts.ascending("date"), Sorts.ascending("createdAt"));
            case "reviewCountDesc" -> Sorts.orderBy(Sorts.descending("reviewCount"), Sorts.descending("date"));
            case "updatedDesc" -> Sorts.orderBy(Sorts.descending("updatedAt"), Sorts.descending("date"));
            default -> Sorts.orderBy(Sorts.descending("date"), Sorts.descending("createdAt"));
        };
        List<Map<String, Object>> items = new ArrayList<>();
        mongo.collection("cards").find(query).sort(sortBson).skip(skipOf(page, pageSize)).limit(pageSize)
                .forEach(doc -> items.add(cardSummary(doc)));
        return paged(items, total, page, pageSize);
    }

    private Map<String, Object> papersSection(String ownerId, Map<String, String> params) {
        int page = page(params), pageSize = pageSize(params, 10);
        List<Bson> conditions = new ArrayList<>();
        conditions.add(Filters.eq("ownerId", ownerId));
        String student = text(params.get("student"));
        if (!student.isEmpty() && !"all".equals(student)) conditions.add(Filters.eq("student", student));
        String scope = text(params.get("scope"));
        if (!scope.isEmpty() && !"all".equals(scope)) conditions.add(Filters.eq("scope", scope));
        String dateFrom = text(params.get("dateFrom")), dateTo = text(params.get("dateTo"));
        if (!dateFrom.isEmpty()) conditions.add(Filters.gte("date", dateFrom));
        if (!dateTo.isEmpty()) conditions.add(Filters.lte("date", dateTo));
        String q = text(params.get("q")).trim();
        if (!q.isEmpty()) {
            Pattern rx = regex(q);
            List<Bson> ors = new ArrayList<>();
            for (String field : List.of("title", "student", "items.question", "items.label", "items.topic", "items.point", "items.answer")) {
                ors.add(Filters.regex(field, rx));
            }
            conditions.add(Filters.or(ors));
        }
        Bson query = Filters.and(conditions);
        long total = mongo.collection("papers").countDocuments(query);
        String sort = text(params.get("sort"));
        Bson sortBson = switch (sort) {
            case "dateAsc" -> Sorts.orderBy(Sorts.ascending("date"), Sorts.ascending("createdAt"));
            case "createdAsc" -> Sorts.ascending("createdAt");
            case "title" -> Sorts.ascending("title");
            default -> Sorts.orderBy(Sorts.descending("date"), Sorts.descending("createdAt"));
        };
        List<Map<String, Object>> items = new ArrayList<>();
        mongo.collection("papers").find(query).sort(sortBson).skip(skipOf(page, pageSize)).limit(pageSize)
                .forEach(doc -> items.add(paperSummary(doc)));
        return paged(items, total, page, pageSize);
    }

    private Map<String, Object> documentsSection(String ownerId, Map<String, String> params) {
        int page = page(params), pageSize = pageSize(params, 10);
        List<Bson> conditions = new ArrayList<>();
        conditions.add(Filters.eq("ownerId", ownerId));
        String type = text(params.get("type"));
        if (!type.isEmpty() && !"all".equals(type)) conditions.add(Filters.eq("type", type));
        String student = text(params.get("student"));
        if (!student.isEmpty() && !"all".equals(student)) conditions.add(Filters.eq("student", student));
        String dateFrom = text(params.get("dateFrom")), dateTo = text(params.get("dateTo"));
        if (!dateFrom.isEmpty()) conditions.add(Filters.gte("createdAt", dateFrom));
        if (!dateTo.isEmpty()) conditions.add(Filters.lte("createdAt", dateTo + "T23:59:59.999Z"));
        String q = text(params.get("q")).trim();
        if (!q.isEmpty()) {
            Pattern rx = regex(q);
            List<Bson> ors = new ArrayList<>();
            for (String field : List.of("title", "student", "type", "summary", "content", "result.summary", "data.summary", "kind")) {
                ors.add(Filters.regex(field, rx));
            }
            conditions.add(Filters.or(ors));
        }
        Bson query = Filters.and(conditions);
        long total = mongo.collection("documents").countDocuments(query);
        String sort = text(params.get("sort"));
        Bson sortBson = switch (sort) {
            case "dateAsc", "createdAsc" -> Sorts.ascending("createdAt");
            case "updatedDesc" -> Sorts.orderBy(Sorts.descending("updatedAt"), Sorts.descending("createdAt"));
            default -> Sorts.orderBy(Sorts.descending("createdAt"), Sorts.descending("updatedAt"));
        };
        List<Map<String, Object>> items = new ArrayList<>();
        mongo.collection("documents").find(query).sort(sortBson).skip(skipOf(page, pageSize)).limit(pageSize)
                .forEach(doc -> items.add(documentSummary(doc)));
        return paged(items, total, page, pageSize);
    }

    private Map<String, Object> importedSection(String ownerId, Map<String, String> params) {
        int page = page(params), pageSize = pageSize(params, 10);
        List<Bson> conditions = new ArrayList<>();
        conditions.add(Filters.eq("ownerId", ownerId));
        String kind = text(params.get("kind"));
        if (!kind.isEmpty() && !"all".equals(kind)) conditions.add(Filters.eq("kind", kind));
        String student = text(params.get("student"));
        if (!student.isEmpty() && !"all".equals(student)) conditions.add(Filters.eq("student", student));
        String dateFrom = text(params.get("dateFrom")), dateTo = text(params.get("dateTo"));
        if (!dateFrom.isEmpty()) conditions.add(Filters.gte("createdAt", dateFrom));
        if (!dateTo.isEmpty()) conditions.add(Filters.lte("createdAt", dateTo + "T23:59:59.999Z"));
        String q = text(params.get("q")).trim();
        if (!q.isEmpty()) {
            Pattern rx = regex(q);
            conditions.add(Filters.or(Filters.regex("title", rx), Filters.regex("name", rx),
                    Filters.regex("student", rx), Filters.regex("kind", rx)));
        }
        Bson query = Filters.and(conditions);
        long total = mongo.collection("imported_files").countDocuments(query);
        List<Map<String, Object>> items = new ArrayList<>();
        mongo.collection("imported_files").find(query).projection(new Document("data", 0)).sort(Sorts.descending("createdAt"))
                .skip(skipOf(page, pageSize)).limit(pageSize).forEach(doc -> items.add(importedSummary(doc)));
        return paged(items, total, page, pageSize);
    }

    public Map<String, Object> getAccountAuditItem(String ownerId, String section, String itemId) {
        String id = text(ownerId).trim();
        String item = text(itemId).trim();
        if (id.isEmpty() || item.isEmpty()) return null;
        if (List.of("students", "cards", "papers", "documents").contains(section)) {
            Document doc = mongo.collection(section).find(Filters.and(Filters.eq("_id", item), Filters.eq("ownerId", id))).first();
            if (doc == null) return null;
            Map<String, Object> out = castMap((Map<?, ?>) BsonValues.jsonSafe(doc));
            out.remove("ownerId");
            return out;
        }
        if ("importedFiles".equals(section)) {
            Document doc = mongo.collection("imported_files").find(Filters.and(Filters.eq("_id", item), Filters.eq("ownerId", id)))
                    .projection(new Document("data", 0)).first();
            if (doc == null) return null;
            Map<String, Object> out = castMap((Map<?, ?>) BsonValues.jsonSafe(doc));
            out.remove("ownerId");
            return out;
        }
        return null;
    }

    // ================= 审计详情：记录摘要 =================

    private static Map<String, Object> cardPreviewMap(Document doc) {
        String raw = truthy(doc.get("question")) ? text(doc.get("question")) : text(doc.get("body"));
        String text = AUDIT_MARKUP.matcher(raw).replaceAll(" ");
        text = AUDIT_WHITESPACE.matcher(text).replaceAll(" ").trim();
        if (text.length() > 140) text = text.substring(0, 140);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("originalId", text(doc.get("_id")));
        out.put("student", text(doc.get("student")));
        out.put("date", text(doc.get("date")));
        out.put("type", "similar".equals(text(doc.get("type"))) ? "similar" : "wrong");
        out.put("topic", text(doc.get("topic")));
        out.put("point", text(doc.get("point")));
        out.put("cause", text(doc.get("cause")));
        out.put("difficulty", text(doc.get("difficulty")));
        out.put("status", text(doc.get("status")));
        out.put("text", text);
        out.put("imageCount", doc.get("images") instanceof List<?> images ? images.size() : 0);
        return out;
    }

    private static Map<String, Object> studentSummary(Document doc) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", text(doc.get("_id")));
        out.put("name", text(doc.get("name")));
        out.put("grade", text(doc.get("grade")));
        out.put("group", truthy(doc.get("group")) ? text(doc.get("group")) : text(doc.get("class_name")));
        out.put("class_name", text(doc.get("class_name")));
        out.put("createdAt", auditIso(truthy(doc.get("created_at")) ? doc.get("created_at") : doc.get("createdAt")));
        return out;
    }

    private static Map<String, Object> cardSummary(Document doc) {
        Map<String, Object> out = new LinkedHashMap<>(cardPreviewMap(doc));
        out.put("id", text(doc.get("_id")));
        out.put("reviewCount", doc.get("reviewCount") instanceof Number n ? n.longValue() : 0);
        out.put("tags", doc.get("tags") instanceof List<?> list ? BsonValues.jsonSafe(list) : new ArrayList<>());
        out.put("source", text(doc.get("source")));
        out.put("hasQuestion", truthy(doc.get("question")));
        out.put("hasAnswer", truthy(doc.get("answer")) || truthy(doc.get("correctAnswer")) || truthy(doc.get("myAnswer")));
        out.put("hasAnalysis", truthy(doc.get("analysis")));
        out.put("updatedAt", auditIso(truthy(doc.get("updatedAt")) ? doc.get("updatedAt") : doc.get("createdAt")));
        return out;
    }

    private static Map<String, Object> paperSummary(Document doc) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", truthy(doc.get("_id")) ? text(doc.get("_id")) : text(doc.get("path")));
        out.put("title", truthy(doc.get("title")) ? text(doc.get("title")) : "未命名组卷");
        out.put("student", text(doc.get("student")));
        out.put("scope", truthy(doc.get("scope")) ? text(doc.get("scope")) : "student");
        out.put("date", text(doc.get("date")));
        out.put("itemCount", doc.get("items") instanceof List<?> l ? l.size() : 0);
        out.put("resultCount", doc.get("results") instanceof List<?> l ? l.size() : 0);
        out.put("answerMode", text(doc.get("answerMode")));
        out.put("createdAt", auditIso(doc.get("createdAt")));
        out.put("completedAt", auditIso(doc.get("completedAt")));
        out.put("hasResults", doc.get("results") instanceof List<?> l && !l.isEmpty());
        return out;
    }

    private static String docPreview(Document doc) {
        Object value = null;
        if (truthy(doc.get("content"))) value = doc.get("content");
        else if (truthy(doc.get("summary"))) value = doc.get("summary");
        else if (doc.get("result") instanceof Map<?, ?> r && truthy(r.get("summary"))) value = r.get("summary");
        else if (doc.get("data") instanceof Map<?, ?> d && truthy(d.get("summary"))) value = d.get("summary");
        else if (truthy(doc.get("result"))) value = doc.get("result");
        else if (truthy(doc.get("data"))) value = doc.get("data");
        else if (truthy(doc.get("body"))) value = doc.get("body");
        return plainPreview(value, 180);
    }

    private static int jsonLength(Document doc) {
        try {
            return MAPPER.writeValueAsString(BsonValues.jsonSafe(doc)).length();
        } catch (Exception ignored) {
            return 0;
        }
    }

    private static Map<String, Object> documentSummary(Document doc) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", text(doc.get("_id")));
        out.put("title", truthy(doc.get("title")) ? text(doc.get("title")) : (truthy(doc.get("type")) ? text(doc.get("type")) : "未命名文档"));
        out.put("type", text(doc.get("type")));
        out.put("kind", text(doc.get("kind")));
        out.put("student", text(doc.get("student")));
        out.put("grade", text(doc.get("grade")));
        out.put("model", text(doc.get("model")));
        out.put("confidence", text(doc.get("confidence")));
        out.put("excerpt", docPreview(doc));
        out.put("size", jsonLength(doc));
        out.put("createdAt", auditIso(truthy(doc.get("createdAt")) ? doc.get("createdAt") : doc.get("created_at")));
        out.put("updatedAt", auditIso(truthy(doc.get("updatedAt")) ? doc.get("updatedAt") : doc.get("updated_at")));
        return out;
    }

    private static Object numberOrZero(Object value) {
        if (value instanceof Number n) return n;
        try {
            double d = Double.parseDouble(text(value));
            return d == Math.rint(d) ? (Object) (long) d : (Object) d;
        } catch (Exception ignored) {
            return 0;
        }
    }

    private static Map<String, Object> importedSummary(Document doc) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", text(doc.get("_id")));
        out.put("kind", text(doc.get("kind")));
        out.put("name", text(doc.get("name")));
        out.put("title", text(doc.get("title")));
        out.put("student", text(doc.get("student")));
        out.put("size", numberOrZero(doc.get("size")));
        out.put("createdAt", auditIso(doc.get("createdAt")));
        return out;
    }

    // ================= 审计详情：归档分栏 =================

    public Map<String, Object> queryArchiveAuditSection(String archiveId, Map<String, String> params) {
        String id = text(archiveId).trim();
        if (id.isEmpty()) return null;
        Document meta = mongo.collection("data_audits").find(Filters.and(Filters.eq("_id", id), Filters.eq("type", "account_deleted"))).first();
        if (meta == null) return null;
        String section = params.getOrDefault("section", "overview");
        if (!List.of("overview", "students", "cards", "papers", "documents", "logs").contains(section)) section = "overview";
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("section", section);
        if ("overview".equals(section)) {
            out.put("overview", archiveOverview(id, meta));
            return out;
        }
        if ("logs".equals(section)) {
            out.putAll(listAccountAuditLogsFor(text(meta.get("targetOwnerId")),
                    meta.get("targetAccountId") instanceof Number n ? n.longValue() : null, params));
            return out;
        }
        int page = page(params), pageSize = pageSize(params, 10);
        Bson query = archiveQuery(id, section, params);
        Bson sort = archiveSort(section, params);
        long total = mongo.collection("data_audit_records").countDocuments(query);
        List<Map<String, Object>> items = new ArrayList<>();
        final String archiveSection = section;
        mongo.collection("data_audit_records").find(query).sort(sort).skip(skipOf(page, pageSize)).limit(pageSize)
                .forEach(record -> items.add(archiveSummary(record, archiveSection)));
        out.putAll(paged(items, total, page, pageSize));
        return out;
    }

    private static long rawNumber(Object value) {
        if (value instanceof Number n) return n.longValue();
        try {
            return (long) Double.parseDouble(text(value));
        } catch (Exception ignored) {
            return 0;
        }
    }

    public Map<String, Object> archiveOverview(String archiveId, Document meta) {
        String id = text(archiveId);
        long reports = mongo.collection("data_audit_records").countDocuments(Filters.and(Filters.eq("archiveId", id),
                Filters.eq("collection", "documents"), Filters.eq("data.type", "学习报告")));
        long profiles = mongo.collection("data_audit_records").countDocuments(Filters.and(Filters.eq("archiveId", id),
                Filters.eq("collection", "documents"), Filters.eq("data.type", "学生画像分析")));
        String targetOwnerId = text(meta.get("targetOwnerId"));
        Long targetAccountId = meta.get("targetAccountId") instanceof Number n ? n.longValue() : null;
        long accountLogs = mongo.collection("account_audit").countDocuments(Filters.or(
                Filters.eq("userId", targetOwnerId), Filters.eq("actorId", targetOwnerId)));
        List<Bson> dataClauses = new ArrayList<>();
        dataClauses.add(Filters.eq("actorId", targetOwnerId));
        if (targetAccountId != null) dataClauses.add(Filters.eq("details.targetAccountId", targetAccountId));
        long dataLogs = mongo.collection("data_audit_log").countDocuments(Filters.or(dataClauses));
        Document rawCounts = meta.get("counts") instanceof Document d ? d : new Document();
        long cards = rawNumber(rawCounts.get("cards"));
        Map<String, Object> counts = new LinkedHashMap<>();
        counts.put("students", rawNumber(rawCounts.get("students")));
        counts.put("cards", cards);
        counts.put("wrongCards", Math.max(0, cards));
        counts.put("similarCards", 0);
        counts.put("papers", rawNumber(rawCounts.get("papers")));
        counts.put("documents", rawNumber(rawCounts.get("documents")));
        counts.put("reports", reports);
        counts.put("profiles", profiles);
        counts.put("importedFiles", 0);
        counts.put("logs", accountLogs + dataLogs);
        counts.put("aiConfigs", 0);
        Map<String, Object> recent = listAccountAuditLogsFor(targetOwnerId, targetAccountId, Map.of("page", "1", "pageSize", "6"));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("kind", "archive");
        out.put("id", id);
        out.put("accountId", targetAccountId);
        out.put("displayName", truthy(meta.get("targetDisplayName")) ? text(meta.get("targetDisplayName")) : "未命名账号");
        out.put("email", text(meta.get("targetEmail")));
        out.put("status", "deleted");
        out.put("role", "user");
        out.put("createdAt", "");
        out.put("updatedAt", "");
        out.put("lastLoginAt", "");
        out.put("archivedAt", auditIso(meta.get("createdAt")));
        Map<String, Object> by = new LinkedHashMap<>();
        by.put("id", text(meta.get("hostOwnerId")));
        by.put("accountId", meta.get("hostAccountId") instanceof Number n ? n.longValue() : null);
        by.put("displayName", truthy(meta.get("hostDisplayName")) ? text(meta.get("hostDisplayName")) : "超级管理员");
        out.put("archivedBy", by);
        out.put("profile", null);
        out.put("counts", counts);
        out.put("recentLogs", recent.get("items"));
        out.put("facets", archiveFacets(id));
        return out;
    }

    private List<String> archiveDistinct(String archiveId, String collection, String field) {
        try {
            LinkedHashSet<String> values = new LinkedHashSet<>();
            Bson match = Filters.and(Filters.eq("archiveId", archiveId), Filters.eq("collection", collection));
            for (Document record : mongo.collection("data_audit_records").find(match).into(new ArrayList<>())) {
                Document data = record.get("data") instanceof Document d ? d : new Document();
                Object value = data.get(field);
                if (value instanceof List<?> list) {
                    for (Object item : list) {
                        String s = text(item).trim();
                        if (!s.isEmpty()) values.add(s);
                    }
                } else {
                    String s = text(value).trim();
                    if (!s.isEmpty()) values.add(s);
                }
            }
            List<String> out = new ArrayList<>(values);
            out.sort(Collator.getInstance(Locale.CHINA));
            return out;
        } catch (Exception ignored) {
            return new ArrayList<>();
        }
    }

    private Map<String, Object> archiveFacets(String archiveId) {
        List<String> groups = archiveDistinct(archiveId, "students", "group");
        groups.addAll(archiveDistinct(archiveId, "students", "class_name"));
        Map<String, Object> facets = new LinkedHashMap<>();
        facets.put("studentGrades", archiveDistinct(archiveId, "students", "grade"));
        facets.put("studentGroups", uniqueSorted(groups));
        facets.put("cardStudents", archiveDistinct(archiveId, "cards", "student"));
        facets.put("cardGrades", archiveDistinct(archiveId, "cards", "grade"));
        facets.put("cardTopics", archiveDistinct(archiveId, "cards", "topic"));
        facets.put("cardPoints", archiveDistinct(archiveId, "cards", "point"));
        facets.put("cardCauses", archiveDistinct(archiveId, "cards", "cause"));
        facets.put("cardDifficulties", archiveDistinct(archiveId, "cards", "difficulty"));
        facets.put("cardStatuses", archiveDistinct(archiveId, "cards", "status"));
        facets.put("cardSources", archiveDistinct(archiveId, "cards", "source"));
        facets.put("cardTags", archiveDistinct(archiveId, "cards", "tags"));
        facets.put("paperStudents", archiveDistinct(archiveId, "papers", "student"));
        facets.put("documentTypes", archiveDistinct(archiveId, "documents", "type"));
        facets.put("documentStudents", archiveDistinct(archiveId, "documents", "student"));
        facets.put("importedKinds", new ArrayList<>());
        facets.put("importedStudents", new ArrayList<>());
        facets.put("importedNames", new ArrayList<>());
        facets.put("postKinds", new ArrayList<>());
        facets.put("postStatuses", new ArrayList<>());
        facets.put("blanks", new LinkedHashMap<>());
        return facets;
    }

    private Bson archiveQuery(String archiveId, String section, Map<String, String> params) {
        String prefix = "data.";
        List<Bson> conditions = new ArrayList<>();
        conditions.add(Filters.eq("archiveId", archiveId));
        conditions.add(Filters.eq("collection", section));
        String q = text(params.get("q")).trim();
        Pattern rx = q.isEmpty() ? null : regex(q);
        if ("students".equals(section)) {
            String grade = text(params.get("grade"));
            if (!grade.isEmpty() && !"all".equals(grade)) conditions.add(Filters.eq(prefix + "grade", grade));
            String group = text(params.get("group"));
            if (!group.isEmpty() && !"all".equals(group)) {
                if ("__none__".equals(group)) {
                    conditions.add(Filters.or(Filters.eq(prefix + "group", ""), Filters.eq(prefix + "group", null), Filters.exists(prefix + "group", false),
                            Filters.eq(prefix + "class_name", ""), Filters.eq(prefix + "class_name", null), Filters.exists(prefix + "class_name", false)));
                } else {
                    conditions.add(Filters.or(Filters.eq(prefix + "group", group), Filters.eq(prefix + "class_name", group)));
                }
            }
            if (rx != null) {
                conditions.add(Filters.or(Filters.regex(prefix + "name", rx), Filters.regex(prefix + "grade", rx),
                        Filters.regex(prefix + "group", rx), Filters.regex(prefix + "class_name", rx)));
            }
        } else if ("cards".equals(section)) {
            String type = params.getOrDefault("cardType", "all");
            if ("similar".equals(type)) conditions.add(Filters.eq(prefix + "type", "similar"));
            else if ("wrong".equals(type)) conditions.add(Filters.ne(prefix + "type", "similar"));
            String student = text(params.get("student"));
            if (!student.isEmpty() && !"all".equals(student)) {
                if ("__none__".equals(student)) conditions.add(Filters.or(Filters.eq(prefix + "student", ""), Filters.eq(prefix + "student", null), Filters.exists(prefix + "student", false)));
                else conditions.add(Filters.eq(prefix + "student", student));
            }
            for (String field : List.of("grade", "topic", "point", "cause", "difficulty", "status", "source")) {
                String value = text(params.get(field));
                if (!value.isEmpty() && !"all".equals(value)) conditions.add(Filters.eq(prefix + field, value));
            }
            String tag = text(params.get("tag"));
            if (!tag.isEmpty()) conditions.add(Filters.eq(prefix + "tags", tag));
            String hasImages = text(params.get("hasImages"));
            if ("yes".equals(hasImages)) conditions.add(Filters.exists(prefix + "images.0", true));
            else if ("no".equals(hasImages)) conditions.add(Filters.or(Filters.exists(prefix + "images", false), Filters.size(prefix + "images", 0)));
            String dateFrom = text(params.get("dateFrom")), dateTo = text(params.get("dateTo"));
            if (!dateFrom.isEmpty()) conditions.add(Filters.gte(prefix + "date", dateFrom));
            if (!dateTo.isEmpty()) conditions.add(Filters.lte(prefix + "date", dateTo));
            if (rx != null) {
                List<Bson> ors = new ArrayList<>();
                for (String field : List.of("question", "body", "myAnswer", "correctAnswer", "answer", "analysis", "student", "topic", "point", "cause", "tags", "source", "note")) {
                    ors.add(Filters.regex(prefix + field, rx));
                }
                conditions.add(Filters.or(ors));
            }
        } else if ("papers".equals(section)) {
            String student = text(params.get("student"));
            if (!student.isEmpty() && !"all".equals(student)) conditions.add(Filters.eq(prefix + "student", student));
            String scope = text(params.get("scope"));
            if (!scope.isEmpty() && !"all".equals(scope)) conditions.add(Filters.eq(prefix + "scope", scope));
            String dateFrom = text(params.get("dateFrom")), dateTo = text(params.get("dateTo"));
            if (!dateFrom.isEmpty()) conditions.add(Filters.gte(prefix + "date", dateFrom));
            if (!dateTo.isEmpty()) conditions.add(Filters.lte(prefix + "date", dateTo));
            if (rx != null) {
                List<Bson> ors = new ArrayList<>();
                for (String field : List.of("title", "student", "items.question", "items.label", "items.topic", "items.point", "items.answer")) {
                    ors.add(Filters.regex(prefix + field, rx));
                }
                conditions.add(Filters.or(ors));
            }
        } else if ("documents".equals(section)) {
            String type = text(params.get("type"));
            if (!type.isEmpty() && !"all".equals(type)) conditions.add(Filters.eq(prefix + "type", type));
            String student = text(params.get("student"));
            if (!student.isEmpty() && !"all".equals(student)) conditions.add(Filters.eq(prefix + "student", student));
            String dateFrom = text(params.get("dateFrom")), dateTo = text(params.get("dateTo"));
            if (!dateFrom.isEmpty()) conditions.add(Filters.gte(prefix + "createdAt", dateFrom));
            if (!dateTo.isEmpty()) conditions.add(Filters.lte(prefix + "createdAt", dateTo + "T23:59:59.999Z"));
            if (rx != null) {
                List<Bson> ors = new ArrayList<>();
                for (String field : List.of("title", "student", "type", "summary", "content", "result.summary", "data.summary", "kind")) {
                    ors.add(Filters.regex(prefix + field, rx));
                }
                conditions.add(Filters.or(ors));
            }
        }
        return Filters.and(conditions);
    }

    private Bson archiveSort(String section, Map<String, String> params) {
        String prefix = "data.";
        String sort = text(params.get("sort"));
        return switch (section) {
            case "students" -> switch (sort) {
                case "newest" -> Sorts.descending(prefix + "created_at");
                case "oldest" -> Sorts.ascending(prefix + "created_at");
                case "nameDesc" -> Sorts.descending(prefix + "name");
                default -> Sorts.ascending(prefix + "name");
            };
            case "cards" -> switch (sort) {
                case "dateAsc" -> Sorts.ascending(prefix + "date");
                case "reviewCountDesc" -> Sorts.orderBy(Sorts.descending(prefix + "reviewCount"), Sorts.descending(prefix + "date"));
                default -> Sorts.descending(prefix + "date");
            };
            case "papers" -> switch (sort) {
                case "dateAsc" -> Sorts.ascending(prefix + "date");
                case "title" -> Sorts.ascending(prefix + "title");
                default -> Sorts.descending(prefix + "date");
            };
            case "documents" -> (sort.equals("dateAsc") || sort.equals("createdAsc"))
                    ? Sorts.ascending(prefix + "createdAt") : Sorts.descending(prefix + "createdAt");
            default -> Sorts.ascending("_id");
        };
    }

    private static Map<String, Object> archiveSummary(Document record, String section) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", text(record.get("_id")));
        Document doc = record.get("data") instanceof Document d ? d : new Document();
        out.put("originalId", doc.get("_id") == null ? "" : text(doc.get("_id")));
        switch (section) {
            case "students" -> out.putAll(studentSummary(doc));
            case "cards" -> out.putAll(cardSummary(doc));
            case "papers" -> out.putAll(paperSummary(doc));
            case "documents" -> out.putAll(documentSummary(doc));
            default -> {
            }
        }
        return out;
    }

    public Map<String, Object> getArchiveAuditItem(String archiveId, String section, String itemId) {
        String id = text(archiveId).trim();
        String item = text(itemId).trim();
        if (id.isEmpty() || item.isEmpty() || !List.of("students", "cards", "papers", "documents").contains(section)) return null;
        List<Bson> clauses = new ArrayList<>();
        clauses.add(Filters.eq("archiveId", id));
        clauses.add(Filters.eq("collection", section));
        if (ObjectId.isValid(item)) {
            clauses.add(Filters.eq("_id", new ObjectId(item)));
        } else {
            clauses.add(Filters.eq("data._id", item));
        }
        Document record = mongo.collection("data_audit_records").find(Filters.and(clauses)).first();
        if (record == null) return null;
        Object data = record.get("data");
        return data instanceof Map<?, ?> map ? castMap((Map<?, ?>) BsonValues.jsonSafe(map)) : null;
    }
}
