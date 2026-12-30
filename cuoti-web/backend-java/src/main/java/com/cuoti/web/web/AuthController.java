package com.cuoti.web.web;

import com.cuoti.web.config.CuotiSettings;
import com.cuoti.web.config.MongoService;
import com.cuoti.web.security.AuthFilter;
import com.cuoti.web.security.LoginRateLimiter;
import com.cuoti.web.security.SessionService;
import com.cuoti.web.service.UserService;
import com.mongodb.client.model.Filters;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.Map;

@RestController
public class AuthController {

    private final UserService users;
    private final SessionService sessions;
    private final CuotiSettings settings;
    private final MongoService mongo;
    private final LoginRateLimiter rateLimiter;

    public AuthController(UserService users, SessionService sessions, CuotiSettings settings,
                          MongoService mongo, LoginRateLimiter rateLimiter) {
        this.users = users;
        this.sessions = sessions;
        this.settings = settings;
        this.mongo = mongo;
        this.rateLimiter = rateLimiter;
    }

    @GetMapping("/api/auth/config")
    public ApiResponse<Map<String, Object>> authConfig() {
        String mode = registrationMode();
        boolean authRequired = users.authRequired();
        boolean adminExists = false;
        try {
            if (mongo.ready()) {
                adminExists = mongo.collection("users").find(Filters.and(
                        Filters.eq("role", "super_admin"), Filters.eq("status", "active"))).first() != null;
            }
        } catch (Exception ignored) {
        }
        boolean registrationAvailable = authRequired && adminExists && !"disabled".equals(mode);
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("authRequired", authRequired);
        data.put("registrationMode", mode);
        data.put("registrationEnabled", registrationAvailable && settings.smtpConfigured());
        data.put("registrationEmailRequired", true);
        data.put("accountsReady", mongo.ready());
        data.put("emailConfigured", settings.smtpConfigured());
        return ApiResponse.ok(data);
    }

    @GetMapping("/api/account")
    @SuppressWarnings("unchecked")
    public Map<String, Object> account(HttpServletRequest request) {
        Map<String, Object> user = (Map<String, Object>) request.getAttribute(AuthFilter.ATTR_USER);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("data", user);
        out.put("authRequired", users.authRequired());
        out.put("notification", Map.of("emailConfigured", settings.smtpConfigured()));
        return out;
    }

    @PostMapping("/api/login")
    public ApiResponse<Map<String, Object>> login(@RequestBody Map<String, Object> body,
                                                  HttpServletRequest request, HttpServletResponse response) {
        if (!users.authRequired()) throw new ApiException(404, "not found");
        String ip = LoginRateLimiter.clientIp(request);
        if (!rateLimiter.allowed(ip)) throw new ApiException(429, "尝试次数太多，请稍后再试");
        Object identifier = body.get("username") != null ? body.get("username") : body.get("identifier");
        Object password = body.get("password");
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

    private String registrationMode() {
        String mode = settings.registrationMode() == null ? "approval" : settings.registrationMode().trim().toLowerCase();
        return (mode.equals("open") || mode.equals("approval") || mode.equals("disabled")) ? mode : "approval";
    }
}
