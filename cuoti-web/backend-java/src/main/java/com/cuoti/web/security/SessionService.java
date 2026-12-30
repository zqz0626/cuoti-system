package com.cuoti.web.security;

import com.cuoti.web.config.CuotiSettings;
import com.cuoti.web.service.UserService;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.stereotype.Service;

import java.util.Map;

@Service
public class SessionService {

    public static final String COOKIE_NAME = "cuoti_session";
    public static final int SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

    private final CuotiSettings settings;
    private final UserService users;

    public SessionService(CuotiSettings settings, UserService users) {
        this.settings = settings;
        this.users = users;
    }

    public String createToken(Map<String, Object> publicUser) {
        long expires = System.currentTimeMillis() + SESSION_TTL_SECONDS * 1000L;
        String id = String.valueOf(publicUser.get("id"));
        long version = publicUser.get("sessionVersion") instanceof Number number ? number.longValue() : 0L;
        return SessionTokens.create(settings.sessionSecret(), expires, id, version);
    }

    /** 从请求 cookie 中解析当前登录用户；无效/过期返回 null。 */
    public Map<String, Object> resolve(HttpServletRequest request) {
        Cookie[] cookies = request.getCookies();
        if (cookies == null) return null;
        String token = null;
        for (Cookie cookie : cookies) {
            if (COOKIE_NAME.equals(cookie.getName())) {
                token = cookie.getValue();
                break;
            }
        }
        if (token == null || token.isBlank()) return null;
        SessionTokens.Parsed parsed = SessionTokens.parse(token, settings.sessionSecret(), System.currentTimeMillis());
        if (parsed == null) return null;
        try {
            return users.getSessionUser(parsed.userId(), parsed.version());
        } catch (Exception ignored) {
            return null;
        }
    }
}
