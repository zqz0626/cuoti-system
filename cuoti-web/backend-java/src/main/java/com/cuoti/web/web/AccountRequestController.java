package com.cuoti.web.web;

import com.cuoti.web.security.AuthFilter;
import com.cuoti.web.service.AccountAdminService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 当前登录用户的账号申请（对应 Node server.js 的 /api/account/requests*）：
 * 邮箱修改 / 账号注销的提交、修改、撤回与列表。
 */
@RestController
public class AccountRequestController {

    private final AccountAdminService admin;

    public AccountRequestController(AccountAdminService admin) {
        this.admin = admin;
    }

    @GetMapping("/api/account/requests")
    public ApiResponse<Map<String, Object>> list(HttpServletRequest request) {
        String userId = currentUserId(request);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("requests", admin.listAccountRequests(userId));
        return ApiResponse.ok(out);
    }

    @PostMapping("/api/account/requests")
    public ApiResponse<Map<String, Object>> create(@RequestBody(required = false) Map<String, Object> body,
                                                   HttpServletRequest request) {
        String userId = currentUserId(request);
        return ApiResponse.ok(admin.createAccountRequest(userId, body == null ? new LinkedHashMap<>() : body));
    }

    @PatchMapping("/api/account/requests")
    public ApiResponse<Map<String, Object>> update(@RequestBody(required = false) Map<String, Object> body,
                                                   HttpServletRequest request) {
        String userId = currentUserId(request);
        Map<String, Object> payload = body == null ? new LinkedHashMap<>() : body;
        Object id = payload.get("id");
        return ApiResponse.ok(admin.updateAccountRequest(userId, id == null ? "" : String.valueOf(id), payload));
    }

    @PostMapping("/api/account/requests/withdraw")
    public ApiResponse<Map<String, Object>> withdraw(@RequestBody(required = false) Map<String, Object> body,
                                                     HttpServletRequest request) {
        String userId = currentUserId(request);
        Map<String, Object> payload = body == null ? new LinkedHashMap<>() : body;
        Object id = payload.get("id");
        return ApiResponse.ok(admin.withdrawAccountRequest(userId, id == null ? "" : String.valueOf(id)));
    }

    @SuppressWarnings("unchecked")
    private static String currentUserId(HttpServletRequest request) {
        Object user = request.getAttribute(AuthFilter.ATTR_USER);
        if (!(user instanceof Map<?, ?> map) || map.get("id") == null) {
            throw new ApiException(401, "需要登录");
        }
        return String.valueOf(((Map<String, Object>) map).get("id"));
    }
}
