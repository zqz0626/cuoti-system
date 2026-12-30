package com.cuoti.web.security;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.stereotype.Component;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** 与 Node 后端一致的登录限流口径：每 IP 每分钟最多 10 次，登录成功清零。 */
@Component
public class LoginRateLimiter {

    private record Window(int count, long resetAt) {
    }

    private final Map<String, Window> windows = new ConcurrentHashMap<>();

    public boolean allowed(String ip) {
        long now = System.currentTimeMillis();
        if (windows.size() > 1000) {
            windows.entrySet().removeIf(entry -> entry.getValue().resetAt() <= now);
        }
        Window window = windows.compute(ip, (key, current) -> {
            if (current == null || current.resetAt() <= now) return new Window(1, now + 60_000L);
            return new Window(current.count() + 1, current.resetAt());
        });
        return window.count() <= 10;
    }

    public void reset(String ip) {
        windows.remove(ip);
    }

    public static String clientIp(HttpServletRequest request) {
        String raw = request.getRemoteAddr() == null ? "unknown" : request.getRemoteAddr();
        String direct = raw.startsWith("::ffff:") ? raw.substring(7) : raw;
        boolean trustedPeer = direct.equals("::1") || direct.equals("127.0.0.1")
                || direct.startsWith("::ffff:127.") || direct.startsWith("10.") || direct.startsWith("192.168.")
                || direct.matches("^172\\.(1[6-9]|2\\d|3[01])\\..*");
        if (!trustedPeer) return direct;
        String chain = request.getHeader("X-Forwarded-For");
        if (chain == null) return direct;
        String last = "";
        for (String part : chain.split(",")) {
            if (!part.isBlank()) last = part.trim();
        }
        return last.isBlank() ? direct : last;
    }
}
