package com.cuoti.web.web;

import com.cuoti.web.security.AuthFilter;
import com.cuoti.web.service.UserService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

/**
 * 页面入口：复用现有 public/ 静态资源（旧版 / 与新版 /app/ 均可直接跑在 Java 后端上）。
 */
@Controller
public class PageController {

    private final UserService users;

    public PageController(UserService users) {
        this.users = users;
    }

    @GetMapping("/")
    public String index() {
        return "forward:/index.html";
    }

    @GetMapping({"/app", "/app/"})
    public String app() {
        return "forward:/app/index.html";
    }

    @GetMapping("/login")
    public String login(HttpServletRequest request) {
        if (!users.authRequired() || request.getAttribute(AuthFilter.ATTR_USER) != null) return "redirect:/";
        return "forward:/login.html";
    }

    @GetMapping("/register")
    public String register(HttpServletRequest request) {
        if (users.authRequired() && request.getAttribute(AuthFilter.ATTR_USER) != null) return "redirect:/";
        return "forward:/register.html";
    }

    @GetMapping("/reset-password")
    public String resetPassword(HttpServletRequest request) {
        if (!users.authRequired() || request.getAttribute(AuthFilter.ATTR_USER) != null) return "redirect:/";
        return "forward:/reset-password.html";
    }
}
