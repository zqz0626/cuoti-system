package com.cuoti.web.web;

import com.cuoti.web.config.CuotiSettings;
import com.cuoti.web.config.MongoService;
import com.cuoti.web.security.AuthFilter;
import com.cuoti.web.security.LoginRateLimiter;
import com.cuoti.web.security.SessionService;
import com.cuoti.web.service.AccountAuthService;
import com.cuoti.web.service.MailService;
import com.cuoti.web.service.UserService;
import com.mongodb.client.model.Filters;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 登录与验证接口（对应 Node server.js 的认证/账号路由）：
 * 登录（账号ID/邮箱 + 密码）、邮箱验证码登录、注册与注册邮箱验证码、找回密码、登录后修改密码、
 * 个人资料（PATCH /api/account）与头像（GridFS account_avatars）、退出登录。
 */
@RestController
public class AuthController {

    private final UserService users;
    private final SessionService sessions;
    private final CuotiSettings settings;
    private final MongoService mongo;
    private final LoginRateLimiter rateLimiter;
    private final MailService mail;
    private final AccountAuthService accountAuth;
    private final WindowLimiter registerLimiter = new WindowLimiter(5, 10 * 60_000L);
    private final WindowLimiter passwordResetLimiter = new WindowLimiter(10, 15 * 60_000L);

    public AuthController(UserService users, SessionService sessions, CuotiSettings settings,
                          MongoService mongo, LoginRateLimiter rateLimiter, MailService mail,
                          AccountAuthService accountAuth) {
        this.users = users;
        this.sessions = sessions;
        this.settings = settings;
        this.mongo = mongo;
        this.rateLimiter = rateLimiter;
        this.mail = mail;
        this.accountAuth = accountAuth;
    }

    @GetMapping("/api/auth/config")
    public ApiResponse<Map<String, Object>> authConfig() {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("authRequired", users.authRequired());
        data.put("registrationMode", accountAuth.registrationMode());
        data.put("registrationEnabled", accountAuth.registrationAvailable() && mail.emailConfigured());
        data.put("registrationEmailRequired", true);
        data.put("accountsReady", mongo.ready());
        data.put("emailConfigured", mail.emailConfigured());
        return ApiResponse.ok(data);
    }

    @GetMapping("/api/account")
    public Map<String, Object> account(HttpServletRequest request) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("data", currentUser(request));
        out.put("authRequired", users.authRequired());
        out.put("notification", mail.notificationStatus());
        return out;
    }

    @PatchMapping("/api/account")
    public ApiResponse<Map<String, Object>> updateAccount(@RequestBody(required = false) Map<String, Object> body,
                                                          HttpServletRequest request) {
        Map<String, Object> current = requireLogin(request);
        return ApiResponse.ok(accountAuth.updateProfile(String.valueOf(current.get("id")),
                body == null ? new LinkedHashMap<>() : body));
    }

    @GetMapping("/api/account/avatar/{fileId}")
    public ResponseEntity<byte[]> accountAvatar(@PathVariable String fileId, HttpServletRequest request) {
        Map<String, Object> current = requireLogin(request);
        AccountAuthService.Avatar avatar = accountAuth.getAccountAvatar(String.valueOf(current.get("id")), fileId);
        if (avatar == null) throw new ApiException(404, "头像不存在");
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(avatar.contentType()))
                .header("Cache-Control", "private, max-age=31536000, immutable")
                .body(avatar.bytes());
    }

    @PostMapping("/api/login")
    public ApiResponse<Map<String, Object>> login(@RequestBody(required = false) Map<String, Object> body,
                                                  HttpServletRequest request, HttpServletResponse response) {
        if (!users.authRequired()) throw new ApiException(404, "not found");
        Map<String, Object> payload = body == null ? new LinkedHashMap<>() : body;
        String ip = LoginRateLimiter.clientIp(request);
        if (!rateLimiter.allowed(ip)) throw new ApiException(429, "尝试次数太多，请稍后再试");
        Object identifier = payload.get("username") != null ? payload.get("username") : payload.get("identifier");
        Object password = payload.get("password");
        UserService.LoginResult result = users.login(identifier == null ? "" : String.valueOf(identifier),
                password == null ? "" : String.valueOf(password));
        if (!result.ok()) {
            switch (result.reason()) {
                case "pending" -> throw new ApiException(403, "账号正在等待超级管理员审批");
                case "disabled" -> throw new ApiException(401, "账号不可用，请联系超级管理员");
                default -> throw new ApiException(401, "账号 ID、邮箱或密码不正确");
            }
        }
        rateLimiter.reset(ip);
        String token = sessions.createToken(result.user());
        writeSessionCookie(request, response, token, SessionService.SESSION_TTL_SECONDS);
        return ApiResponse.ok(Map.of("user", result.user()));
    }

    // ================= 注册 =================

    @PostMapping("/api/register/email/send")
    public ApiResponse<Map<String, Object>> sendRegisterEmailCode(@RequestBody(required = false) Map<String, Object> body,
                                                                  HttpServletRequest request) {
        if (!accountAuth.registrationAvailable()) throw new ApiException(403, "当前未开放注册，请联系超级管理员");
        if (!mail.emailConfigured()) throw new ApiException(503, "邮件发送服务未配置，暂时无法注册");
        String ip = LoginRateLimiter.clientIp(request);
        if (!registerLimiter.allowed(ip)) throw new ApiException(429, "操作次数太多，请稍后再试");
        Map<String, Object> payload = body == null ? new LinkedHashMap<>() : body;
        accountAuth.sendRegistrationEmailCode(payload.get("email"), ip);
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("sent", true);
        data.put("message", "如果该邮箱可以注册，验证码已发送；已注册邮箱请直接登录或找回密码");
        return ApiResponse.ok(data);
    }

    @PostMapping("/api/register")
    public ResponseEntity<Map<String, Object>> register(@RequestBody(required = false) Map<String, Object> body,
                                                        HttpServletRequest request) {
        if (!accountAuth.registrationAvailable()) throw new ApiException(403, "当前未开放注册，请联系超级管理员");
        if (!mail.emailConfigured()) throw new ApiException(503, "邮件发送服务未配置，暂时无法注册");
        String ip = LoginRateLimiter.clientIp(request);
        if (!registerLimiter.allowed(ip)) throw new ApiException(429, "注册尝试次数太多，请稍后再试");
        Map<String, Object> result = accountAuth.createRegistration(body == null ? new LinkedHashMap<>() : body);
        boolean pending = Boolean.TRUE.equals(result.get("pending"));
        @SuppressWarnings("unchecked")
        Map<String, Object> user = (Map<String, Object>) result.get("user");
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("pending", pending);
        data.put("message", pending ? "注册申请已提交，等待超级管理员审批" : "注册成功，请登录");
        data.put("accountId", user == null ? null : user.get("accountId"));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("data", data);
        return ResponseEntity.status(201).body(out);
    }

    // ================= 登录验证码 / 找回密码 =================

    @PostMapping("/api/auth/password/send")
    public ApiResponse<Map<String, Object>> passwordResetSend(@RequestBody(required = false) Map<String, Object> body,
                                                              HttpServletRequest request) {
        String ip = LoginRateLimiter.clientIp(request);
        if (!passwordResetLimiter.allowed(ip)) throw new ApiException(429, "操作次数太多，请稍后再试");
        Map<String, Object> payload = body == null ? new LinkedHashMap<>() : body;
        accountAuth.requestPasswordReset(payload.get("identifier"), ip);
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("sent", true);
        data.put("message", "如果该已验证邮箱已绑定账号，验证码已发送");
        return ApiResponse.ok(data);
    }

    @PostMapping("/api/auth/password/reset")
    public ApiResponse<Map<String, Object>> passwordReset(@RequestBody(required = false) Map<String, Object> body,
                                                          HttpServletRequest request) {
        String ip = LoginRateLimiter.clientIp(request);
        if (!passwordResetLimiter.allowed(ip)) throw new ApiException(429, "操作次数太多，请稍后再试");
        Map<String, Object> payload = body == null ? new LinkedHashMap<>() : body;
        accountAuth.resetPassword(payload.get("identifier"), payload.get("code"), payload.get("newPassword"));
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("message", "密码已重置，请使用新密码登录");
        return ApiResponse.ok(data);
    }

    @PostMapping("/api/auth/login-code/send")
    public ApiResponse<Map<String, Object>> loginCodeSend(@RequestBody(required = false) Map<String, Object> body,
                                                          HttpServletRequest request) {
        String ip = LoginRateLimiter.clientIp(request);
        if (!passwordResetLimiter.allowed(ip)) throw new ApiException(429, "操作次数太多，请稍后再试");
        Map<String, Object> payload = body == null ? new LinkedHashMap<>() : body;
        accountAuth.sendLoginCode(payload.get("identifier"), ip);
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("sent", true);
        data.put("message", "如果该已验证邮箱已绑定账号，登录验证码已发送");
        return ApiResponse.ok(data);
    }

    @PostMapping("/api/auth/login-code/verify")
    public ApiResponse<Map<String, Object>> loginCodeVerify(@RequestBody(required = false) Map<String, Object> body,
                                                            HttpServletRequest request, HttpServletResponse response) {
        String ip = LoginRateLimiter.clientIp(request);
        if (!passwordResetLimiter.allowed(ip)) throw new ApiException(429, "操作次数太多，请稍后再试");
        Map<String, Object> payload = body == null ? new LinkedHashMap<>() : body;
        Map<String, Object> user = accountAuth.verifyLoginCode(payload.get("identifier"), payload.get("code"));
        String token = sessions.createToken(user);
        writeSessionCookie(request, response, token, SessionService.SESSION_TTL_SECONDS);
        return ApiResponse.ok(Map.of("user", user));
    }

    // ================= 登录后修改密码 / 身份绑定 =================

    @PostMapping("/api/account/password/email-code")
    public ApiResponse<Map<String, Object>> passwordChangeCode(HttpServletRequest request) {
        Map<String, Object> current = requireLogin(request);
        return ApiResponse.ok(accountAuth.sendPasswordChangeCode(String.valueOf(current.get("id")),
                LoginRateLimiter.clientIp(request)));
    }

    @PostMapping("/api/account/password")
    public ApiResponse<Map<String, Object>> changePassword(@RequestBody(required = false) Map<String, Object> body,
                                                           HttpServletRequest request, HttpServletResponse response) {
        Map<String, Object> current = requireLogin(request);
        Map<String, Object> payload = body == null ? new LinkedHashMap<>() : body;
        Map<String, Object> updated = accountAuth.changePassword(String.valueOf(current.get("id")),
                payload.get("currentPassword"), payload.get("newPassword"), payload.get("emailCode"));
        writeSessionCookie(request, response, sessions.createToken(updated), SessionService.SESSION_TTL_SECONDS);
        return ApiResponse.ok(updated);
    }

    @PostMapping({"/api/account/identities/send-code", "/api/account/identities/verify"})
    public ApiResponse<Map<String, Object>> identityChange(HttpServletRequest request) {
        requireLogin(request);
        throw new ApiException(403, "修改邮箱需要提交申请并由管理员审核");
    }

    // ================= 退出登录 =================

    @GetMapping("/api/logout")
    public Map<String, Object> logoutJson(HttpServletRequest request, HttpServletResponse response) {
        clearSessionCookie(request, response);
        return Map.of("ok", true);
    }

    @PostMapping("/api/logout")
    public Map<String, Object> logoutPost(HttpServletRequest request, HttpServletResponse response) {
        clearSessionCookie(request, response);
        return Map.of("ok", true);
    }

    @GetMapping("/logout")
    public void logoutPage(HttpServletRequest request, HttpServletResponse response) throws java.io.IOException {
        clearSessionCookie(request, response);
        response.sendRedirect(users.authRequired() ? "/login" : "/");
    }

    // ================= 辅助 =================

    @SuppressWarnings("unchecked")
    private static Map<String, Object> currentUser(HttpServletRequest request) {
        Object user = request.getAttribute(AuthFilter.ATTR_USER);
        return user instanceof Map<?, ?> map ? (Map<String, Object>) map : null;
    }

    private static Map<String, Object> requireLogin(HttpServletRequest request) {
        Map<String, Object> user = currentUser(request);
        if (user == null || user.get("id") == null) throw new ApiException(401, "需要登录");
        return user;
    }

    private void writeSessionCookie(HttpServletRequest request, HttpServletResponse response, String token, int maxAge) {
        Cookie cookie = new Cookie(SessionService.COOKIE_NAME, token);
        cookie.setPath("/");
        cookie.setHttpOnly(true);
        cookie.setMaxAge(maxAge);
        try {
            cookie.setAttribute("SameSite", "Strict");
        } catch (Exception ignored) {
        }
        if (settings.secureCookie() || request.isSecure() || "https".equalsIgnoreCase(request.getHeader("X-Forwarded-Proto"))) {
            cookie.setSecure(true);
        }
        response.addCookie(cookie);
    }

    private void clearSessionCookie(HttpServletRequest request, HttpServletResponse response) {
        writeSessionCookie(request, response, "", 0);
    }

    /** 按 IP 的固定时间窗计数器（对应 Node server.js 的 registerAttempts / passwordResetAttempts）。 */
    private static final class WindowLimiter {
        private final int max;
        private final long windowMs;
        private final ConcurrentHashMap<String, long[]> buckets = new ConcurrentHashMap<>();

        WindowLimiter(int max, long windowMs) {
            this.max = max;
            this.windowMs = windowMs;
        }

        boolean allowed(String ip) {
            long now = System.currentTimeMillis();
            if (buckets.size() > 1000) buckets.entrySet().removeIf(entry -> entry.getValue()[1] <= now);
            long[] item = buckets.computeIfAbsent(ip == null ? "" : ip, key -> new long[]{0, now + windowMs});
            synchronized (item) {
                if (item[1] <= now) {
                    item[0] = 0;
                    item[1] = now + windowMs;
                }
                item[0]++;
                return item[0] <= max;
            }
        }
    }
}
