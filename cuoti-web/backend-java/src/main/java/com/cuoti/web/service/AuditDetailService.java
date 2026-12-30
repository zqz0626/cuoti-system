package com.cuoti.web.service;

import com.cuoti.web.config.MongoService;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.Sorts;
import org.bson.Document;
import org.bson.conversions.Bson;
import org.springframework.stereotype.Service;

import java.text.Collator;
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
        out.put("available", pub != null);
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
            for (Object value : mongo.collection(collection).distinct(field, match, Object.class)) {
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
                Filters.or(Filters.in("grade", List.of("", null)), Filters.exists("grade", false))));
        long blankGroup = mongo.collection("students").countDocuments(Filters.and(match,
                Filters.or(Filters.in("group", List.of("", null)), Filters.exists("group", false),
                        Filters.in("class_name", List.of("", null)), Filters.exists("class_name", false))));
        long blankCardStudent = mongo.collection("cards").countDocuments(Filters.and(match,
                Filters.or(Filters.in("student", List.of("", null)), Filters.exists("student", false))));
        blanks.put("studentGrade", blankGrade > 0);
        blanks.put("studentGroup", blankGroup > 0);
        blanks.put("cardStudent", blankCardStudent > 0);
        facets.put("blanks", blanks);
        return facets;
    }
}
