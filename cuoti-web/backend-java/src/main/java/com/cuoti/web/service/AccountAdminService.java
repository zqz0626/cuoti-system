package com.cuoti.web.service;

import com.cuoti.web.config.CuotiSettings;
import com.cuoti.web.config.MongoService;
import com.cuoti.web.web.ApiException;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.FindOneAndUpdateOptions;
import com.mongodb.client.model.ReturnDocument;
import com.mongodb.client.model.Sorts;
import com.mongodb.client.model.Updates;
import com.mongodb.client.result.DeleteResult;
import com.mongodb.client.result.UpdateResult;
import org.bson.Document;
import org.bson.conversions.Bson;
import org.bson.types.ObjectId;
import org.springframework.stereotype.Service;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * 超级管理员账号管理与账号申请（Node lib/accounts.js 的 Java 迁移）：
 * - /api/admin/users、/api/admin/users/review（注册审批）
 * - /api/superadmin/users 列表/分页筛选、修改、冻结/恢复、注销与批量注销（注销前归档工作区）
 * - /api/account/requests* 用户提交/修改/撤回账号申请；/api/superadmin/account-requests* 超管分页查看、审批与删除
 * 角色判断与错误文案与 Node 对齐；账号审计写入 account_audit（{at, event, ...data}）。
 */
@Service
public class AccountAdminService {

    private static final int DISPLAY_NAME_LIMIT = 40;
    private static final Pattern EMAIL = Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");
    private static final Pattern AVATAR_URL = Pattern.compile("^/api/account/avatar/([a-f0-9]{24})$", Pattern.CASE_INSENSITIVE);
    private static final List<String> DATA_COLLECTIONS = List.of("students", "cards", "papers", "documents", "snapshots");

    private final MongoService mongo;
    private final UserService users;
    private final DataAuditService dataAudit;
    private final CuotiSettings settings;

    public AccountAdminService(MongoService mongo, UserService users, DataAuditService dataAudit, CuotiSettings settings) {
        this.mongo = mongo;
        this.users = users;
        this.dataAudit = dataAudit;
        this.settings = settings;
    }

    private MongoCollection<Document> usersCollection() {
        return mongo.collection("users");
    }

    private MongoCollection<Document> requestsCollection() {
        return mongo.collection("account_requests");
    }

    // ================= 通用 =================

    private void audit(String event, Map<String, Object> data) {
        try {
            Map<String, Object> doc = new LinkedHashMap<>();
            doc.put("at", new Date());
            doc.put("event", event);
            if (data != null) doc.putAll(data);
            mongo.collection("account_audit").insertOne(BsonValues.toDocument(doc));
        } catch (Exception ignored) {
        }
    }

    private Document requireSuperAdmin(String actorId) {
        Document actor = usersCollection().find(Filters.and(Filters.eq("id", str(actorId)), Filters.eq("status", "active"))).first();
        if (actor == null || !"super_admin".equals(str(actor.get("role")))) {
            throw new ApiException(403, "需要超级管理员权限");
        }
        return actor;
    }

    private static Map<String, Object> actorMap(Document actor) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", actor.get("id"));
        out.put("accountId", actor.get("accountId"));
        out.put("displayName", actor.get("displayName"));
        out.put("role", actor.get("role"));
        return out;
    }

    private static String str(Object value) {
        return value == null ? "" : String.valueOf(value);
    }

    private static boolean truthy(Object value) {
        return Values.truthy(value);
    }

    private static String cleanText(Object value, int max) {
        String text = str(value).trim();
        return text.length() > max ? text.substring(0, max) : text;
    }

    private static String normalizeEmail(Object value) {
        String email = str(value).trim().toLowerCase(Locale.ROOT);
        if (email.isEmpty() || email.length() > 254 || !EMAIL.matcher(email).matches()) {
            throw new ApiException(400, "邮箱格式不正确");
        }
        return email;
    }

    private static int clampPageSize(String raw) {
        double number = 0;
        if (raw != null && !raw.isBlank()) {
            try {
                number = Double.parseDouble(raw.trim());
            } catch (Exception ignored) {
            }
        }
        if (number == 0) number = 10;
        return (int) Math.min(50, Math.max(5, number));
    }

    private static int clampPage(String raw, int totalPages) {
        double number = 0;
        if (raw != null && !raw.isBlank()) {
            try {
                number = Double.parseDouble(raw.trim());
            } catch (Exception ignored) {
            }
        }
        if (number == 0) number = 1;
        return (int) Math.min(Math.max(1, number), Math.max(1, totalPages));
    }

    private static Object accountIdValue(String raw) {
        String value = raw == null ? "" : raw.trim();
        if (value.isEmpty()) return null;
        if (value.matches("\\d+")) {
            try {
                return Long.parseLong(value);
            } catch (Exception ignored) {
            }
        }
        return value;
    }

    private static Date dayStart(String text, ZoneId zone) {
        try {
            return Date.from(LocalDate.parse(text.trim()).atStartOfDay(zone).toInstant());
        } catch (Exception ignored) {
            return null;
        }
    }

    private static Date dayEnd(String text, ZoneId zone) {
        try {
            return Date.from(LocalDate.parse(text.trim()).atTime(23, 59, 59, 999_000_000).atZone(zone).toInstant());
        } catch (Exception ignored) {
            return null;
        }
    }

    // ================= 用户列表 =================

    public List<Map<String, Object>> listUsers() {
        List<Map<String, Object>> out = new ArrayList<>();
        usersCollection().find().sort(Sorts.ascending("status", "createdAt"))
                .forEach(doc -> out.add(users.publicUser(doc)));
        return out;
    }

    public Map<String, Object> listUsersAdmin(Map<String, String> params) {
        String accountId = cleanText(params.get("accountId"), 100);
        String legacyApprovalAccountId = cleanText(params.get("approvalAccountId"), 100);
        String pendingAccountId = cleanText(params.get("pendingAccountId"), 100);
        if (pendingAccountId.isEmpty()) pendingAccountId = legacyApprovalAccountId;
        String rejectedAccountId = cleanText(params.get("rejectedAccountId"), 100);
        if (rejectedAccountId.isEmpty()) rejectedAccountId = legacyApprovalAccountId;
        String approvalStatus = List.of("pending", "rejected").contains(str(params.get("approvalStatus")))
                ? str(params.get("approvalStatus")) : "all";
        String status = List.of("active", "disabled").contains(str(params.get("status")))
                ? str(params.get("status")) : "all";
        int pageSize = clampPageSize(params.get("pageSize"));
        ZoneId zone = ZoneOffset.ofHours(8);

        List<Bson> registeredClauses = new ArrayList<>();
        registeredClauses.add("all".equals(status) ? Filters.in("status", List.of("active", "disabled")) : Filters.eq("status", status));
        Object accountIdFilter = accountIdValue(accountId);
        if (accountIdFilter != null) registeredClauses.add(Filters.eq("accountId", accountIdFilter));
        String regFrom = firstNonEmpty(params.get("registeredFrom"), params.get("createdFrom"));
        String regTo = firstNonEmpty(params.get("registeredTo"), params.get("createdTo"));
        Date fromDate = regFrom.isEmpty() ? null : dayStart(regFrom, zone);
        Date toDate = regTo.isEmpty() ? null : dayEnd(regTo, zone);
        if (fromDate == null && toDate == null) {
            fromDate = null;
            toDate = null;
        } else {
            List<Bson> range = new ArrayList<>();
            if (fromDate != null) range.add(Filters.gte("createdAt", fromDate));
            if (toDate != null) range.add(Filters.lte("createdAt", toDate));
            registeredClauses.add(Filters.and(range));
        }
        long total = usersCollection().countDocuments(Filters.and(registeredClauses));
        int totalPages = (int) Math.max(1, Math.ceil((double) total / pageSize));
        int page = clampPage(params.get("page"), totalPages);
        List<Document> registered = new ArrayList<>();
        int registeredSkip = (int) (((long) (page - 1)) * pageSize);
        usersCollection().find(Filters.and(registeredClauses)).sort(Sorts.ascending("accountId"))
                .skip(registeredSkip).limit(pageSize).forEach(registered::add);

        boolean pendingAllowed = "all".equals(approvalStatus) || "pending".equals(approvalStatus);
        boolean rejectedAllowed = "all".equals(approvalStatus) || "rejected".equals(approvalStatus);

        List<Bson> pendingClauses = new ArrayList<>();
        pendingClauses.add(Filters.eq("status", "pending"));
        Object pendingAccount = accountIdValue(pendingAccountId);
        if (pendingAccount != null) pendingClauses.add(Filters.eq("accountId", pendingAccount));
        Date pendingFromDate = firstNonEmpty(params.get("pendingFrom")).isEmpty() ? null : dayStart(params.get("pendingFrom"), zone);
        Date pendingToDate = firstNonEmpty(params.get("pendingTo")).isEmpty() ? null : dayEnd(params.get("pendingTo"), zone);
        if (pendingFromDate != null || pendingToDate != null) {
            List<Bson> range = new ArrayList<>();
            if (pendingFromDate != null) range.add(Filters.gte("createdAt", pendingFromDate));
            if (pendingToDate != null) range.add(Filters.lte("createdAt", pendingToDate));
            pendingClauses.add(Filters.and(range));
        }

        List<Bson> rejectedClauses = new ArrayList<>();
        rejectedClauses.add(Filters.eq("status", "rejected"));
        Object rejectedAccount = accountIdValue(rejectedAccountId);
        if (rejectedAccount != null) rejectedClauses.add(Filters.eq("accountId", rejectedAccount));
        Date rejectedFromDate = firstNonEmpty(params.get("rejectedFrom")).isEmpty() ? null : dayStart(params.get("rejectedFrom"), zone);
        Date rejectedToDate = firstNonEmpty(params.get("rejectedTo")).isEmpty() ? null : dayEnd(params.get("rejectedTo"), zone);
        if (rejectedFromDate != null || rejectedToDate != null) {
            List<Bson> range = new ArrayList<>();
            if (rejectedFromDate != null) range.add(Filters.gte("createdAt", rejectedFromDate));
            if (rejectedToDate != null) range.add(Filters.lte("createdAt", rejectedToDate));
            rejectedClauses.add(Filters.and(range));
        }

        long pendingTotal = pendingAllowed ? usersCollection().countDocuments(Filters.and(pendingClauses)) : 0;
        long rejectedTotal = rejectedAllowed ? usersCollection().countDocuments(Filters.and(rejectedClauses)) : 0;
        long registeredTotal = usersCollection().countDocuments(Filters.in("status", List.of("active", "disabled")));
        List<Document> pending = pendingAllowed ? usersCollection().find(Filters.and(pendingClauses))
                .sort(Sorts.ascending("createdAt", "accountId")).limit(100).into(new ArrayList<>()) : new ArrayList<>();
        List<Document> rejected = rejectedAllowed ? usersCollection().find(Filters.and(rejectedClauses))
                .sort(Sorts.descending("createdAt")).limit(50).into(new ArrayList<>()) : new ArrayList<>();

        List<Map<String, Object>> userRows = new ArrayList<>();
        for (Document doc : registered) userRows.add(users.publicUser(doc));
        List<Map<String, Object>> pendingRows = new ArrayList<>();
        for (Document doc : pending) pendingRows.add(users.publicUser(doc));
        List<Map<String, Object>> rejectedRows = new ArrayList<>();
        for (Document doc : rejected) rejectedRows.add(users.publicUser(doc));

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("users", userRows);
        out.put("total", total);
        out.put("page", page);
        out.put("pageSize", pageSize);
        out.put("totalPages", totalPages);
        out.put("registeredTotal", registeredTotal);
        out.put("pendingUsers", pendingRows);
        out.put("pendingTotal", pendingTotal);
        out.put("rejectedUsers", rejectedRows);
        out.put("rejectedTotal", rejectedTotal);
        out.put("accountId", accountId);
        out.put("pendingAccountId", pendingAccountId);
        out.put("rejectedAccountId", rejectedAccountId);
        out.put("approvalStatus", approvalStatus);
        out.put("status", status);
        return out;
    }

    private static String firstNonEmpty(String... values) {
        for (String value : values) if (value != null && !value.isEmpty()) return value;
        return "";
    }

    // ================= 注册审批 =================

    public Map<String, Object> reviewUser(String adminId, String targetId, Object actionValue) {
        String action = str(actionValue);
        if (!"approve".equals(action) && !"reject".equals(action)) throw new ApiException(400, "无效的处理方式");
        if (str(adminId).equals(str(targetId))) throw new ApiException(400, "不能处理自己的账号");
        Document admin = usersCollection().find(Filters.eq("id", str(adminId))).first();
        if (admin == null || !"super_admin".equals(str(admin.get("role"))) || !"active".equals(str(admin.get("status")))) {
            throw new ApiException(403, "只有超级管理员可以处理注册申请");
        }
        Document user = usersCollection().find(Filters.eq("id", str(targetId))).first();
        if (user == null) throw new ApiException(404, "账号不存在");
        if (!"pending".equals(str(user.get("status")))) throw new ApiException(409, "该注册申请已处理");
        Date now = new Date();
        Document updated;
        if ("approve".equals(action)) {
            updated = usersCollection().findOneAndUpdate(
                    Filters.and(Filters.eq("_id", user.get("_id")), Filters.eq("status", "pending")),
                    Updates.combine(Updates.set("status", "active"), Updates.set("updatedAt", now)), new FindOneAndUpdateOptions().returnDocument(ReturnDocument.AFTER));
        } else {
            updated = usersCollection().findOneAndUpdate(
                    Filters.and(Filters.eq("_id", user.get("_id")), Filters.eq("status", "pending")),
                    Updates.combine(Updates.set("status", "rejected"), Updates.set("updatedAt", now),
                            Updates.unset("email"), Updates.unset("emailKey"), Updates.unset("emailVerifiedAt")), new FindOneAndUpdateOptions().returnDocument(ReturnDocument.AFTER));
        }
        if (updated == null) throw new ApiException(409, "该注册申请已处理");
        Map<String, Object> audit = new LinkedHashMap<>();
        audit.put("actorId", adminId);
        audit.put("userId", targetId);
        audit("approve".equals(action) ? "registration_approved" : "registration_rejected", audit);
        return users.publicUser(updated);
    }

    // ================= 超管修改/冻结/注销 =================

    public Map<String, Object> updateUserBySuperAdmin(String actorId, Map<String, Object> input) {
        Document actor = requireSuperAdmin(actorId);
        Map<String, Object> payload = input == null ? new LinkedHashMap<>() : input;
        String targetId = str(payload.get("id"));
        Document target = usersCollection().find(Filters.eq("id", targetId)).first();
        if (target == null) throw new ApiException(404, "账号不存在");
        if (str(target.get("id")).equals(str(actor.get("id")))) {
            throw new ApiException(400, "不能在账号管理中修改自己的超级管理员账号；请到个人资料页修改");
        }
        String targetStatus = truthy(target.get("status")) ? str(target.get("status")) : "active";
        if (!List.of("active", "disabled").contains(targetStatus)) {
            throw new ApiException(400, "待审批或已拒绝的注册申请请到账号审批中处理");
        }
        String displayName = cleanText(payload.get("displayName"), DISPLAY_NAME_LIMIT);
        if (displayName.isEmpty()) throw new ApiException(400, "显示名不能为空");
        String emailInput = cleanText(payload.get("email"), 254).toLowerCase(Locale.ROOT);
        if (!emailInput.isEmpty() && !emailInput.equals(str(target.get("emailKey")).toLowerCase(Locale.ROOT))) {
            throw new ApiException(400, "超级管理员不能直接修改账号邮箱，请通过“信息变更”审批");
        }
        if (payload.containsKey("role") && !Objects.equals(str(payload.get("role")), str(target.get("role")))) {
            throw new ApiException(400, "系统只保留一个超级管理员，已取消普通管理员角色，不能修改角色");
        }
        String status = payload.containsKey("status") ? str(payload.get("status")) : targetStatus;
        if (!List.of("active", "disabled").contains(status)) {
            throw new ApiException(400, "账号状态只能设为正常或冻结");
        }
        if ("active".equals(status) && (!truthy(target.get("email")) || !truthy(target.get("emailKey")))) {
            throw new ApiException(400, "该账号没有可用邮箱，无法设为正常");
        }
        String role = "super_admin".equals(str(target.get("role"))) ? "super_admin" : "user";
        Document updated = usersCollection().findOneAndUpdate(Filters.eq("id", target.get("id")),
                Updates.combine(Updates.set("displayName", displayName), Updates.set("role", role),
                        Updates.set("status", status), Updates.set("updatedAt", new Date())), new FindOneAndUpdateOptions().returnDocument(ReturnDocument.AFTER));
        if (updated == null) throw new ApiException(404, "账号不存在");
        Map<String, Object> audit = new LinkedHashMap<>();
        audit.put("actorId", actorId);
        audit.put("userId", target.get("id"));
        audit.put("role", role);
        audit.put("status", status);
        audit("superadmin_user_updated", audit);
        return users.publicUser(updated);
    }

    public Map<String, Object> deleteUserBySuperAdmin(String actorId, String targetId) {
        Document actor = requireSuperAdmin(actorId);
        Document target = usersCollection().find(Filters.eq("id", str(targetId))).first();
        if (target == null) throw new ApiException(404, "账号不存在");
        if (str(target.get("id")).equals(str(actor.get("id")))) throw new ApiException(400, "不能注销自己的账号");
        Map<String, Object> archive = dataAudit.archiveAndDeleteWorkspace(target, actorMap(actor));
        usersCollection().deleteOne(Filters.eq("_id", target.get("_id")));
        try {
            Path settingsDir = settings.home().resolve("ai-settings-accounts");
            Files.deleteIfExists(settingsDir.resolve(str(target.get("id")) + ".json"));
        } catch (Exception ignored) {
        }
        try {
            Object profile = target.get("profile");
            Object avatar = profile instanceof Document p ? p.get("avatar") : (profile instanceof Map<?, ?> m ? m.get("avatar") : null);
            String match = avatar == null ? "" : str(avatar).trim();
            var matcher = AVATAR_URL.matcher(match);
            if (matcher.matches()) {
                com.mongodb.client.gridfs.GridFSBuckets.create(mongo.db(), "account_avatars")
                        .delete(new ObjectId(matcher.group(1)));
            }
        } catch (Exception ignored) {
        }
        try {
            mongo.collection("account_verifications").updateMany(
                    Filters.and(Filters.eq("userId", target.get("id")), Filters.eq("consumedAt", null)),
                    Updates.set("consumedAt", new Date()));
        } catch (Exception ignored) {
        }
        Map<String, Object> audit = new LinkedHashMap<>();
        audit.put("actorId", actorId);
        audit.put("userId", target.get("id"));
        audit.put("accountId", target.get("accountId"));
        audit.put("archiveId", archive.get("archiveId"));
        audit.put("counts", archive.get("counts"));
        audit("superadmin_user_deleted", audit);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("deleted", true);
        result.put("id", target.get("id"));
        result.put("accountId", target.get("accountId"));
        result.put("archiveId", archive.get("archiveId"));
        result.put("archivedCounts", archive.get("counts"));
        return result;
    }

    public Map<String, Object> deleteUsersBySuperAdmin(String actorId, Object idsInput) {
        Document actor = requireSuperAdmin(actorId);
        LinkedHashSet<String> unique = new LinkedHashSet<>();
        if (idsInput instanceof List<?> list) {
            for (Object item : list) {
                String id = str(item);
                if (!id.isEmpty()) unique.add(id);
            }
        }
        List<String> ids = new ArrayList<>(unique);
        if (ids.isEmpty()) throw new ApiException(400, "请选择要注销的账号");
        if (ids.contains(str(actor.get("id")))) throw new ApiException(400, "不能注销自己的账号");
        List<Document> targets = usersCollection().find(Filters.in("id", ids)).into(new ArrayList<>());
        if (targets.size() != ids.size()) throw new ApiException(404, "部分账号不存在，请刷新后重试");
        for (Document target : targets) {
            String status = truthy(target.get("status")) ? str(target.get("status")) : "active";
            if (!List.of("active", "disabled").contains(status)) {
                throw new ApiException(400, "待审批或已拒绝的注册申请请到账号审批中处理");
            }
        }
        for (Document target : targets) deleteUserBySuperAdmin(actorId, str(target.get("id")));
        Map<String, Object> audit = new LinkedHashMap<>();
        audit.put("actorId", actorId);
        audit.put("userIds", ids);
        audit.put("count", ids.size());
        audit("superadmin_users_deleted_batch", audit);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("deleted", ids.size());
        result.put("ids", ids);
        return result;
    }

    // ================= 账号申请（用户侧） =================

    public Map<String, Object> publicAccountRequest(Document doc) {
        if (doc == null) return null;
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", doc.get("id"));
        out.put("userId", doc.get("userId"));
        out.put("accountId", doc.get("accountId"));
        out.put("type", doc.get("type"));
        out.put("status", doc.get("status"));
        out.put("reason", truthy(doc.get("reason")) ? doc.get("reason") : "");
        out.put("newEmail", truthy(doc.get("newEmail")) ? doc.get("newEmail") : "");
        out.put("createdAt", UserService.iso(doc.get("createdAt")));
        out.put("updatedAt", UserService.iso(doc.get("updatedAt")));
        out.put("reviewedAt", UserService.iso(doc.get("reviewedAt")));
        out.put("reviewedBy", truthy(doc.get("reviewedBy")) ? doc.get("reviewedBy") : "");
        out.put("reviewNote", truthy(doc.get("reviewNote")) ? doc.get("reviewNote") : "");
        out.put("withdrawnAt", UserService.iso(doc.get("withdrawnAt")));
        return out;
    }

    private Map<String, Object> accountRequestInputForUser(Document user, String type, Map<String, Object> input) {
        if (!List.of("email_change", "account_delete").contains(type)) throw new ApiException(400, "无效的申请类型");
        String reason = cleanText(input == null ? null : input.get("reason"), 400);
        if (reason.isEmpty()) throw new ApiException(400, "请填写申请原因");
        Map<String, Object> data = new LinkedHashMap<>();
        if ("account_delete".equals(type)) {
            if ("super_admin".equals(str(user.get("role")))) throw new ApiException(400, "超级管理员账号不能申请注销");
            data.put("reason", reason);
            data.put("newEmail", "");
            return data;
        }
        if ("super_admin".equals(str(user.get("role")))) throw new ApiException(400, "超级管理员账号不能提交邮箱修改申请");
        String rawEmail = cleanText(input == null ? null : input.get("newEmail"), 254);
        if (rawEmail.isEmpty()) throw new ApiException(400, "请填写新邮箱");
        String newEmail = normalizeEmail(rawEmail);
        if (newEmail.equals(str(user.get("emailKey")))) throw new ApiException(400, "新邮箱不能和当前邮箱相同");
        Document conflict = usersCollection().find(Filters.and(Filters.eq("emailKey", newEmail), Filters.ne("id", user.get("id")))).first();
        if (conflict != null) throw new ApiException(409, "该邮箱已被其他账号绑定");
        data.put("reason", reason);
        data.put("newEmail", newEmail);
        return data;
    }

    public List<Map<String, Object>> listAccountRequests(String userId) {
        List<Map<String, Object>> out = new ArrayList<>();
        requestsCollection().find(Filters.eq("userId", str(userId)))
                .sort(Sorts.orderBy(Sorts.descending("updatedAt"), Sorts.descending("createdAt"))).limit(40)
                .forEach(doc -> out.add(publicAccountRequest(doc)));
        return out;
    }

    public Map<String, Object> createAccountRequest(String userId, Map<String, Object> input) {
        Document user = usersCollection().find(Filters.and(Filters.eq("id", str(userId)), Filters.eq("status", "active"))).first();
        if (user == null) throw new ApiException(401, "账号不可用，请重新登录");
        String type = str(input == null ? null : input.get("type"));
        if (!List.of("email_change", "account_delete").contains(type)) throw new ApiException(400, "无效的申请类型");
        if (requestsCollection().find(Filters.and(Filters.eq("userId", userId), Filters.eq("type", type), Filters.eq("status", "pending"))).first() != null) {
            throw new ApiException(409, "已有待审核的申请，请查看进度、修改信息或先撤回");
        }
        Map<String, Object> data = accountRequestInputForUser(user, type, input);
        Date now = new Date();
        String id = "areq_" + UUID.randomUUID();
        Document doc = new Document()
                .append("id", id)
                .append("userId", user.get("id"))
                .append("accountId", user.get("accountId"))
                .append("type", type)
                .append("status", "pending")
                .append("reason", data.get("reason"))
                .append("newEmail", data.get("newEmail"))
                .append("createdAt", now)
                .append("updatedAt", now)
                .append("reviewedAt", null)
                .append("reviewedBy", "")
                .append("reviewNote", "")
                .append("withdrawnAt", null);
        requestsCollection().insertOne(doc);
        Map<String, Object> audit = new LinkedHashMap<>();
        audit.put("userId", user.get("id"));
        audit.put("requestId", id);
        audit.put("type", type);
        audit("account_request_created", audit);
        return publicAccountRequest(doc);
    }

    public Map<String, Object> updateAccountRequest(String userId, String requestId, Map<String, Object> input) {
        Document user = usersCollection().find(Filters.and(Filters.eq("id", str(userId)), Filters.eq("status", "active"))).first();
        if (user == null) throw new ApiException(401, "账号不可用，请重新登录");
        Document existing = requestsCollection().find(Filters.and(Filters.eq("id", str(requestId)), Filters.eq("userId", str(userId)))).first();
        if (existing == null) throw new ApiException(404, "申请不存在");
        if (!"pending".equals(str(existing.get("status")))) throw new ApiException(409, "申请已处理，不能再修改");
        Map<String, Object> data = accountRequestInputForUser(user, str(existing.get("type")), input);
        Document updated = requestsCollection().findOneAndUpdate(
                Filters.and(Filters.eq("_id", existing.get("_id")), Filters.eq("status", "pending")),
                Updates.combine(Updates.set("reason", data.get("reason")), Updates.set("newEmail", data.get("newEmail")),
                        Updates.set("updatedAt", new Date())), new FindOneAndUpdateOptions().returnDocument(ReturnDocument.AFTER));
        if (updated == null) throw new ApiException(409, "申请状态已变化，请刷新后重试");
        Map<String, Object> audit = new LinkedHashMap<>();
        audit.put("userId", user.get("id"));
        audit.put("requestId", existing.get("id"));
        audit.put("type", existing.get("type"));
        audit("account_request_updated", audit);
        return publicAccountRequest(updated);
    }

    public Map<String, Object> withdrawAccountRequest(String userId, String requestId) {
        Date now = new Date();
        Document updated = requestsCollection().findOneAndUpdate(
                Filters.and(Filters.eq("id", str(requestId)), Filters.eq("userId", str(userId)), Filters.eq("status", "pending")),
                Updates.combine(Updates.set("status", "withdrawn"), Updates.set("withdrawnAt", now), Updates.set("updatedAt", now)), new FindOneAndUpdateOptions().returnDocument(ReturnDocument.AFTER));
        if (updated == null) throw new ApiException(409, "申请不存在或已经处理，请刷新后重试");
        Map<String, Object> audit = new LinkedHashMap<>();
        audit.put("userId", userId);
        audit.put("requestId", updated.get("id"));
        audit.put("type", updated.get("type"));
        audit("account_request_withdrawn", audit);
        return publicAccountRequest(updated);
    }

    // ================= 账号申请（超管） =================

    public Map<String, Object> listAccountRequestsPage(Map<String, String> params) {
        int pageSize = clampPageSize(params.get("pageSize"));
        Map<String, Object> pending = loadRequestScope(params, "pending", pageSize);
        Map<String, Object> history = loadRequestScope(params, "history", pageSize);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("pending", pending);
        out.put("history", history);
        out.put("pageSize", pageSize);
        return out;
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> loadRequestScope(Map<String, String> params, String scope, int pageSize) {
        boolean isPending = "pending".equals(scope);
        String accountId = cleanText(firstNonEmpty(params.get(scope + "AccountId"), params.get("accountId")), 100);
        String typeRaw = firstNonEmpty(params.get(scope + "Type"), params.get("type"));
        String type = List.of("email_change", "account_delete").contains(typeRaw) ? typeRaw : "all";
        String status = isPending ? "pending" : firstNonEmpty(params.get(scope + "Status"), params.get("status"));
        if (!isPending && status.isEmpty()) status = "all";
        String from = firstNonEmpty(params.get(scope + "DateFrom"), params.get("dateFrom"));
        String to = firstNonEmpty(params.get(scope + "DateTo"), params.get("dateTo"));
        Map<String, Object> empty = new LinkedHashMap<>();
        if (isPending) {
            if (!"all".equals(status) && !"pending".equals(status)) {
                empty.put("docs", new ArrayList<>()); empty.put("total", 0); empty.put("page", 1);
                empty.put("pageSize", pageSize); empty.put("totalPages", 1);
                return empty;
            }
        } else if ("pending".equals(status)) {
            empty.put("docs", new ArrayList<>()); empty.put("total", 0); empty.put("page", 1);
            empty.put("pageSize", pageSize); empty.put("totalPages", 1);
            return empty;
        }
        ZoneId zone = ZoneId.systemDefault();
        List<Bson> clauses = new ArrayList<>();
        Object accountIdFilter = accountIdValue(accountId);
        if (accountIdFilter != null) clauses.add(Filters.eq("accountId", accountIdFilter));
        if (!"all".equals(type)) clauses.add(Filters.eq("type", type));
        Date fromDate = from.isEmpty() ? null : dayStart(from, zone);
        Date toDate = to.isEmpty() ? null : dayEnd(to, zone);
        if (fromDate != null || toDate != null) {
            List<Bson> range = new ArrayList<>();
            if (fromDate != null) range.add(Filters.gte("createdAt", fromDate));
            if (toDate != null) range.add(Filters.lte("createdAt", toDate));
            clauses.add(Filters.and(range));
        }
        clauses.add(isPending ? Filters.eq("status", "pending")
                : ("all".equals(status) ? Filters.ne("status", "pending") : Filters.eq("status", status)));
        Bson match = Filters.and(clauses);
        long total = requestsCollection().countDocuments(match);
        int totalPages = (int) Math.max(1, Math.ceil((double) total / pageSize));
        int page = clampPage(params.get(scope + "Page"), totalPages);
        int requestSkip = (int) (((long) (page - 1)) * pageSize);
        List<Document> docs = requestsCollection().find(match)
                .sort(Sorts.orderBy(Sorts.descending("updatedAt"), Sorts.descending("createdAt")))
                .skip(requestSkip).limit(pageSize).into(new ArrayList<>());

        LinkedHashSet<String> userIds = new LinkedHashSet<>();
        for (Document doc : docs) userIds.add(str(doc.get("userId")));
        Map<String, Document> userMap = new LinkedHashMap<>();
        if (!userIds.isEmpty()) {
            for (Document user : usersCollection().find(Filters.in("id", userIds)).into(new ArrayList<>())) {
                userMap.put(str(user.get("id")), user);
            }
        }
        List<Map<String, Object>> items = new ArrayList<>();
        for (Document doc : docs) {
            Document user = userMap.get(str(doc.get("userId")));
            Map<String, Object> item = publicAccountRequest(doc);
            if (user != null) {
                Map<String, Object> u = new LinkedHashMap<>();
                u.put("id", user.get("id"));
                u.put("accountId", user.get("accountId"));
                String displayName = truthy(user.get("displayName")) ? str(user.get("displayName")) : str(user.get("username"));
                u.put("displayName", displayName);
                u.put("email", truthy(user.get("email")) ? user.get("email") : "");
                u.put("status", truthy(user.get("status")) ? user.get("status") : "");
                item.put("user", u);
            } else {
                item.put("user", null);
            }
            items.add(item);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", items);
        out.put("total", total);
        out.put("page", page);
        out.put("pageSize", pageSize);
        out.put("totalPages", totalPages);
        return out;
    }

    public Map<String, Object> accountRequestsResponse(Map<String, String> params) {
        Map<String, Object> paged = listAccountRequestsPage(params);
        Map<String, Object> pending = (Map<String, Object>) paged.get("pending");
        Map<String, Object> history = (Map<String, Object>) paged.get("history");
        List<Object> requests = new ArrayList<>();
        if (pending.get("items") instanceof List<?> items) requests.addAll(items);
        if (history.get("items") instanceof List<?> items) requests.addAll(items);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("requests", requests);
        out.put("pending", pending);
        out.put("history", history);
        out.put("pageSize", paged.get("pageSize"));
        return out;
    }

    public Map<String, Object> deleteAccountRequest(String actorId, String requestId) {
        requireSuperAdmin(actorId);
        Document request = requestsCollection().find(Filters.eq("id", str(requestId))).first();
        if (request == null) throw new ApiException(404, "申请不存在");
        if ("pending".equals(str(request.get("status")))) throw new ApiException(409, "正在审核中的申请不能删除，请先处理该申请");
        requestsCollection().deleteOne(Filters.eq("_id", request.get("_id")));
        Map<String, Object> audit = new LinkedHashMap<>();
        audit.put("actorId", actorId);
        audit.put("userId", request.get("userId"));
        audit.put("requestId", request.get("id"));
        audit.put("type", request.get("type"));
        audit.put("status", request.get("status"));
        audit("account_request_deleted", audit);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("deleted", true);
        result.put("id", request.get("id"));
        result.put("status", request.get("status"));
        return result;
    }

    public Map<String, Object> deleteAccountRequestsBatch(String actorId, Object idsInput) {
        requireSuperAdmin(actorId);
        LinkedHashSet<String> unique = new LinkedHashSet<>();
        if (idsInput instanceof List<?> list) {
            for (Object item : list) {
                String id = str(item);
                if (!id.isEmpty()) unique.add(id);
            }
        }
        List<String> ids = new ArrayList<>(unique);
        if (ids.isEmpty()) throw new ApiException(400, "请选择要删除的申请记录");
        List<Document> docs = requestsCollection().find(Filters.in("id", ids)).into(new ArrayList<>());
        if (docs.size() != ids.size()) throw new ApiException(404, "部分申请记录不存在，请刷新后重试");
        for (Document doc : docs) {
            if ("pending".equals(str(doc.get("status")))) throw new ApiException(409, "正在审核中的申请不能删除，请先处理或取消选择");
        }
        DeleteResult result = requestsCollection().deleteMany(Filters.and(Filters.in("id", ids), Filters.ne("status", "pending")));
        Map<String, Object> audit = new LinkedHashMap<>();
        audit.put("actorId", actorId);
        audit.put("requestIds", ids);
        audit.put("count", result.getDeletedCount());
        audit("account_request_deleted_batch", audit);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("deleted", result.getDeletedCount());
        out.put("ids", ids);
        return out;
    }

    public Map<String, Object> reviewAccountRequest(String actorId, String requestId, Object actionValue, Object noteValue) {
        Document actor = requireSuperAdmin(actorId);
        String action = str(actionValue);
        if (!"approve".equals(action) && !"reject".equals(action)) throw new ApiException(400, "无效的处理方式");
        Document request = requestsCollection().find(Filters.eq("id", str(requestId))).first();
        if (request == null) throw new ApiException(404, "申请不存在");
        if (!"pending".equals(str(request.get("status")))) throw new ApiException(409, "该申请已经处理");
        String userId = str(request.get("userId"));
        Document target = usersCollection().find(Filters.eq("id", userId)).first();
        Date now = new Date();
        Document reviewSet = new Document("reviewedAt", now).append("reviewedBy", actor.get("id"))
                .append("reviewNote", cleanText(noteValue, 300)).append("updatedAt", now);
        if ("reject".equals(action)) {
            Document updated = requestsCollection().findOneAndUpdate(
                    Filters.and(Filters.eq("_id", request.get("_id")), Filters.eq("status", "pending")),
                    Updates.combine(Updates.set("reviewedAt", now), Updates.set("reviewedBy", actor.get("id")),
                            Updates.set("reviewNote", cleanText(noteValue, 300)), Updates.set("updatedAt", now),
                            Updates.set("status", "rejected")), new FindOneAndUpdateOptions().returnDocument(ReturnDocument.AFTER));
            if (updated == null) throw new ApiException(409, "该申请已经处理");
            Map<String, Object> audit = new LinkedHashMap<>();
            audit.put("actorId", actorId);
            audit.put("userId", userId);
            audit.put("requestId", request.get("id"));
            audit.put("type", request.get("type"));
            audit("account_request_rejected", audit);
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("request", publicAccountRequest(updated));
            return out;
        }
        if (target == null) throw new ApiException(404, "申请对应的账号不存在");
        String type = str(request.get("type"));
        if ("email_change".equals(type)) {
            String newEmail = normalizeEmail(request.get("newEmail"));
            Document conflict = usersCollection().find(Filters.and(Filters.eq("emailKey", newEmail), Filters.ne("id", target.get("id")))).first();
            if (conflict != null) throw new ApiException(409, "该邮箱已被其他账号绑定，无法通过此申请");
            Document updatedUser;
            try {
                updatedUser = usersCollection().findOneAndUpdate(Filters.eq("_id", target.get("_id")),
                        Updates.combine(Updates.set("email", newEmail), Updates.set("emailKey", newEmail),
                                Updates.set("emailVerifiedAt", now), Updates.set("updatedAt", now)), new FindOneAndUpdateOptions().returnDocument(ReturnDocument.AFTER));
            } catch (Exception error) {
                throw new ApiException(409, "该邮箱已被其他账号绑定，无法通过此申请");
            }
            if (updatedUser == null) throw new ApiException(404, "申请对应的账号不存在");
            Document updatedRequest = requestsCollection().findOneAndUpdate(
                    Filters.and(Filters.eq("_id", request.get("_id")), Filters.eq("status", "pending")),
                    Updates.combine(Updates.set("reviewedAt", now), Updates.set("reviewedBy", actor.get("id")),
                            Updates.set("reviewNote", cleanText(noteValue, 300)), Updates.set("updatedAt", now),
                            Updates.set("status", "approved")), new FindOneAndUpdateOptions().returnDocument(ReturnDocument.AFTER));
            if (updatedRequest == null) throw new ApiException(409, "该申请已经处理");
            Map<String, Object> audit = new LinkedHashMap<>();
            audit.put("actorId", actorId);
            audit.put("userId", userId);
            audit.put("requestId", request.get("id"));
            audit.put("type", type);
            audit("account_request_approved", audit);
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("request", publicAccountRequest(updatedRequest));
            out.put("user", users.publicUser(updatedUser));
            return out;
        }
        if ("account_delete".equals(type)) {
            deleteUserBySuperAdmin(actorId, userId);
            requestsCollection().updateMany(
                    Filters.and(Filters.eq("userId", userId), Filters.eq("status", "pending"), Filters.ne("_id", request.get("_id"))),
                    Updates.combine(Updates.set("status", "withdrawn"), Updates.set("withdrawnAt", now),
                            Updates.set("updatedAt", now), Updates.set("reviewNote", "账号已注销")));
            Document updatedRequest = requestsCollection().findOneAndUpdate(
                    Filters.and(Filters.eq("_id", request.get("_id")), Filters.eq("status", "pending")),
                    Updates.combine(Updates.set("reviewedAt", now), Updates.set("reviewedBy", actor.get("id")),
                            Updates.set("reviewNote", cleanText(noteValue, 300)), Updates.set("updatedAt", now),
                            Updates.set("status", "approved")), new FindOneAndUpdateOptions().returnDocument(ReturnDocument.AFTER));
            if (updatedRequest == null) throw new ApiException(409, "该申请已经处理");
            Map<String, Object> audit = new LinkedHashMap<>();
            audit.put("actorId", actorId);
            audit.put("userId", userId);
            audit.put("requestId", request.get("id"));
            audit.put("type", type);
            audit("account_request_approved", audit);
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("request", publicAccountRequest(updatedRequest));
            out.put("deleted", true);
            return out;
        }
        throw new ApiException(400, "无效的申请类型");
    }
}
