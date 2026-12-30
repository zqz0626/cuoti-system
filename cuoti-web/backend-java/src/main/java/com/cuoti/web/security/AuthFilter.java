package com.cuoti.web.security;

import com.cuoti.web.service.UserService;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Map;

/**
 * 与 Node 后端相同的鉴权口径：
 * - 未启用账号（没有密码、users 为空）时工作区 ownerId = local；
 * - 启用账号后，除登录/注册/找回/健康检查/必要的登录页静态资源外，API 返回 401 JSON，页面 302 到 /login；
 * - 登录态由 cuoti_session cookie 携带（与 Node 相同的 HMAC token），因此可在 Node→Java 切换期间共用登录态（要求相同的 CUOTI_SESSION_SECRET）。
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 10)
public class AuthFilter extends OncePerRequestFilter {

    public static final String ATTR_USER = "cuoti.user";
    public static final String ATTR_OWNER_ID = "cuoti.ownerId";

    private final UserService users;
    private final SessionService sessions;
    private final ObjectMapper objectMapper;

    public AuthFilter(UserService users, SessionService sessions, ObjectMapper objectMapper) {
        this.users = users;
        this.sessions = sessions;
        this.objectMapper = objectMapper;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String path = request.getRequestURI();
        Map<String, Object> user = null;
        try {
            user = sessions.resolve(request);
        } catch (Exception ignored) {
        }
        boolean authRequired = false;
        try {
            authRequired = users.authRequired();
        } catch (Exception ignored) {
        }
        if (user != null) {
            request.setAttribute(ATTR_USER, user);
            request.setAttribute(ATTR_OWNER_ID, String.valueOf(user.get("id")));
        } else if (!authRequired) {
            request.setAttribute(ATTR_OWNER_ID, "local");
        } else if (!isPublic(path)) {
            if (path.startsWith("/api/")) {
                response.setStatus(401);
                response.setCharacterEncoding(StandardCharsets.UTF_8.name());
                response.setContentType("application/json;charset=UTF-8");
                objectMapper.writeValue(response.getWriter(), Map.of("ok", false, "error", "需要登录"));
                return;
            }
            response.sendRedirect("/login");
            return;
        }
        chain.doFilter(request, response);
    }

    private boolean isPublic(String path) {
        if (path.equals("/logout") || path.equals("/login") || path.equals("/login.html")
                || path.equals("/register") || path.equals("/register.html")
                || path.equals("/reset-password") || path.equals("/reset-password.html")) {
            return true;
        }
        if (path.equals("/api/login") || path.equals("/api/register") || path.equals("/api/register/email/send")) {
            return true;
        }
        if (path.startsWith("/api/auth/")) return true;
        if (path.equals("/api/health") || path.equals("/healthz")) return true;
        // Vue 3 单页应用外壳（/app/）：未登录时也能加载，由前端路由守卫跳转到 #/login；所有数据接口仍要求登录
        if (path.equals("/app") || path.equals("/app/") || path.equals("/app/index.html")) return true;
        // 登录/注册/重置密码页面依赖的静态资源
        return path.equals("/styles.css") || path.equals("/manifest.webmanifest") || path.equals("/sw.js")
                || path.startsWith("/core/") || path.startsWith("/icons/") || path.startsWith("/app/assets/");
    }

    public static String ownerId(HttpServletRequest request) {
        Object owner = request.getAttribute(ATTR_OWNER_ID);
        return owner == null ? "local" : String.valueOf(owner);
    }
}
