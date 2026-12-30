package com.cuoti.web.web;

import com.cuoti.web.security.AuthFilter;
import com.cuoti.web.service.AccountAdminService;
import com.cuoti.web.service.AuditDetailService;
import com.cuoti.web.service.DataAuditService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 超级管理员接口（Node server.js 的 /api/admin/users*、/api/superadmin/* 路由）：
 * 注册审批、账号管理与注销归档、账号申请分页审批、数据审计摘要/归档/账号详情。
 * 所有接口在进入业务前都要求当前登录用户 role=super_admin，否则 403「需要超级管理员权限」；
 * 业务层（PATCH 用户、注销、审批申请等）再按 Node 口径二次校验操作者仍是启用中的超级管理员。
 */
@RestController
public class SuperAdminController {

    private final AccountAdminService admin;
    private final DataAuditService audits;
    private final AuditDetailService auditDetail;

    public SuperAdminController(AccountAdminService admin, DataAuditService audits, AuditDetailService auditDetail) {
        this.admin = admin;
        this.audits = audits;
        this.auditDetail = auditDetail;
    }

    // ================= 注册审批 =================

    @GetMapping("/api/admin/users")
    public ApiResponse<Map<String, Object>> users(HttpServletRequest request) {
        requireSuperAdmin(request);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("users", admin.listUsers());
        return ApiResponse.ok(out);
    }

    @PostMapping("/api/admin/users/review")
    public ApiResponse<Map<String, Object>> reviewUser(@RequestBody(required = false) Map<String, Object> body,
                                                       HttpServletRequest request) {
        Map<String, Object> current = requireSuperAdmin(request);
        Map<String, Object> payload = body == null ? new LinkedHashMap<>() : body;
        return ApiResponse.ok(admin.reviewUser(String.valueOf(current.get("id")), str(payload.get("id")), payload.get("action")));
    }

    // ================= 超级管理员账号管理 =================

    @GetMapping("/api/superadmin/users")
    public ApiResponse<Map<String, Object>> superUsers(HttpServletRequest request) {
        requireSuperAdmin(request);
        Map<String, String> params = queryParams(request);
        if ("1".equals(params.get("adminView"))) return ApiResponse.ok(admin.listUsersAdmin(params));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("users", admin.listUsers());
        return ApiResponse.ok(out);
    }

    @PatchMapping("/api/superadmin/users")
    public ApiResponse<Map<String, Object>> updateUser(@RequestBody(required = false) Map<String, Object> body,
                                                       HttpServletRequest request) {
        Map<String, Object> current = requireSuperAdmin(request);
        return ApiResponse.ok(admin.updateUserBySuperAdmin(String.valueOf(current.get("id")),
                body == null ? new LinkedHashMap<>() : body));
    }

    @DeleteMapping("/api/superadmin/users")
    public ApiResponse<Map<String, Object>> deleteUser(HttpServletRequest request) {
        Map<String, Object> current = requireSuperAdmin(request);
        return ApiResponse.ok(admin.deleteUserBySuperAdmin(String.valueOf(current.get("id")), request.getParameter("id")));
    }

    @PostMapping("/api/superadmin/users/delete-batch")
    public ApiResponse<Map<String, Object>> deleteUsersBatch(@RequestBody(required = false) Map<String, Object> body,
                                                             HttpServletRequest request) {
        Map<String, Object> current = requireSuperAdmin(request);
        Map<String, Object> payload = body == null ? new LinkedHashMap<>() : body;
        return ApiResponse.ok(admin.deleteUsersBySuperAdmin(String.valueOf(current.get("id")), payload.get("ids")));
    }

    // ================= 账号申请（超管） =================

    @GetMapping("/api/superadmin/account-requests")
    public ApiResponse<Map<String, Object>> accountRequests(HttpServletRequest request) {
        requireSuperAdmin(request);
        return ApiResponse.ok(admin.accountRequestsResponse(queryParams(request)));
    }

    @PostMapping("/api/superadmin/account-requests/review")
    public ApiResponse<Map<String, Object>> reviewAccountRequest(@RequestBody(required = false) Map<String, Object> body,
                                                                 HttpServletRequest request) {
        Map<String, Object> current = requireSuperAdmin(request);
        Map<String, Object> payload = body == null ? new LinkedHashMap<>() : body;
        return ApiResponse.ok(admin.reviewAccountRequest(String.valueOf(current.get("id")), str(payload.get("id")),
                payload.get("action"), payload.get("note")));
    }

    @PostMapping("/api/superadmin/account-requests/delete")
    public ApiResponse<Map<String, Object>> deleteAccountRequest(@RequestBody(required = false) Map<String, Object> body,
                                                                 HttpServletRequest request) {
        Map<String, Object> current = requireSuperAdmin(request);
        Map<String, Object> payload = body == null ? new LinkedHashMap<>() : body;
        return ApiResponse.ok(admin.deleteAccountRequest(String.valueOf(current.get("id")), str(payload.get("id"))));
    }

    @PostMapping("/api/superadmin/account-requests/delete-batch")
    public ApiResponse<Map<String, Object>> deleteAccountRequestsBatch(@RequestBody(required = false) Map<String, Object> body,
                                                                       HttpServletRequest request) {
        Map<String, Object> current = requireSuperAdmin(request);
        Map<String, Object> payload = body == null ? new LinkedHashMap<>() : body;
        return ApiResponse.ok(admin.deleteAccountRequestsBatch(String.valueOf(current.get("id")), payload.get("ids")));
    }

    // ================= 数据审计 =================

    @GetMapping("/api/superadmin/data-audits")
    public ApiResponse<Map<String, Object>> dataAudits(HttpServletRequest request) {
        requireSuperAdmin(request);
        String archiveId = str(request.getParameter("archiveId")).trim();
        if (!archiveId.isEmpty()) {
            Map<String, Object> detail = audits.getDataAudit(archiveId);
            if (detail == null) throw new ApiException(404, "找不到这份数据归档");
            return ApiResponse.ok(detail);
        }
        String ownerId = str(request.getParameter("ownerId")).trim();
        if (!ownerId.isEmpty()) {
            Map<String, Object> detail = audits.getAccountAudit(ownerId);
            if (detail == null) throw new ApiException(404, "找不到这个账号的数据");
            return ApiResponse.ok(detail);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("accounts", audits.listAccountAuditSummaries());
        out.put("archives", audits.listDataAudits());
        out.put("events", audits.listDataAuditLog(80));
        return ApiResponse.ok(out);
    }

    @GetMapping("/api/superadmin/audit/accounts")
    public ApiResponse<Map<String, Object>> auditAccounts(HttpServletRequest request) {
        requireSuperAdmin(request);
        return ApiResponse.ok(auditDetail.listAccountAuditSummariesPage(queryParams(request)));
    }

    @GetMapping("/api/superadmin/audit/logs")
    public ApiResponse<Map<String, Object>> auditLogs(HttpServletRequest request) {
        requireSuperAdmin(request);
        return ApiResponse.ok(auditDetail.listAllAuditLogs(queryParams(request)));
    }

    @GetMapping("/api/superadmin/audit/account")
    public ApiResponse<Map<String, Object>> auditAccount(HttpServletRequest request) {
        requireSuperAdmin(request);
        String ownerId = str(request.getParameter("ownerId")).trim();
        if (ownerId.isEmpty()) throw new ApiException(400, "缺少账号参数");
        Map<String, Object> data = auditDetail.queryAccountAuditSection(ownerId, queryParams(request));
        if (data == null) throw new ApiException(404, "找不到这个账号的数据");
        return ApiResponse.ok(data);
    }

    @GetMapping("/api/superadmin/audit/account-item")
    public ApiResponse<Map<String, Object>> auditAccountItem(HttpServletRequest request) {
        requireSuperAdmin(request);
        String ownerId = str(request.getParameter("ownerId")).trim();
        String section = str(request.getParameter("section")).trim();
        String itemId = str(request.getParameter("itemId")).trim();
        if (ownerId.isEmpty() || section.isEmpty() || itemId.isEmpty()) throw new ApiException(400, "缺少查看参数");
        Map<String, Object> item = auditDetail.getAccountAuditItem(ownerId, section, itemId);
        if (item == null) throw new ApiException(404, "找不到这条数据");
        return ApiResponse.ok(item);
    }

    @GetMapping("/api/superadmin/audit/archive")
    public ApiResponse<Map<String, Object>> auditArchive(HttpServletRequest request) {
        requireSuperAdmin(request);
        String archiveId = str(request.getParameter("archiveId")).trim();
        if (archiveId.isEmpty()) throw new ApiException(400, "缺少归档参数");
        Map<String, Object> data = auditDetail.queryArchiveAuditSection(archiveId, queryParams(request));
        if (data == null) throw new ApiException(404, "找不到这份数据归档");
        return ApiResponse.ok(data);
    }

    @GetMapping("/api/superadmin/audit/archive-item")
    public ApiResponse<Map<String, Object>> auditArchiveItem(HttpServletRequest request) {
        requireSuperAdmin(request);
        String archiveId = str(request.getParameter("archiveId")).trim();
        String section = str(request.getParameter("section")).trim();
        String itemId = str(request.getParameter("itemId")).trim();
        if (archiveId.isEmpty() || section.isEmpty() || itemId.isEmpty()) throw new ApiException(400, "缺少查看参数");
        Map<String, Object> item = auditDetail.getArchiveAuditItem(archiveId, section, itemId);
        if (item == null) throw new ApiException(404, "找不到这条归档数据");
        return ApiResponse.ok(item);
    }

    // ================= 辅助 =================

    private static String str(Object value) {
        return value == null ? "" : String.valueOf(value);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> currentUser(HttpServletRequest request) {
        Object user = request.getAttribute(AuthFilter.ATTR_USER);
        return user instanceof Map<?, ?> map ? (Map<String, Object>) map : null;
    }

    private static Map<String, Object> requireSuperAdmin(HttpServletRequest request) {
        Map<String, Object> user = currentUser(request);
        if (user == null || !"super_admin".equals(String.valueOf(user.get("role")))) {
            throw new ApiException(403, "需要超级管理员权限");
        }
        return user;
    }

    private static Map<String, String> queryParams(HttpServletRequest request) {
        Map<String, String> out = new LinkedHashMap<>();
        request.getParameterMap().forEach((key, values) -> {
            if (values != null && values.length > 0 && values[0] != null) out.put(key, values[0]);
        });
        return out;
    }
}
