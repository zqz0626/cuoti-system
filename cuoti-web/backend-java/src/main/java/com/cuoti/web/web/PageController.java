package com.cuoti.web.web;

import com.cuoti.web.security.AuthFilter;
import com.cuoti.web.service.UserService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

/**
 * 页面入口：复用现有 public/ 静态资源（旧版 / 与新版 /app/ 均可直接跑在 Java 后端上）。
 * 登录/注册/找回密码由 Vue 应用（/app/#/login、#/register、#/reset-password）提供，
 * 旧地址 /login、/register、/reset-password 做兼容跳转。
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
        if (!users.authRequired() || request.getAttribute(AuthFilter.ATTR_USER) != null) return "redirect:/app/#/overview";
        return "redirect:/app/#/login";
    }

    @GetMapping("/register")
    public String register(HttpServletRequest request) {
        if (users.authRequired() && request.getAttribute(AuthFilter.ATTR_USER) != null) return "redirect:/app/#/overview";
        return "redirect:/app/#/register";
    }

    @GetMapping("/reset-password")
    public String resetPassword(HttpServletRequest request) {
        if (!users.authRequired() || request.getAttribute(AuthFilter.ATTR_USER) != null) return "redirect:/app/#/overview";
        return "redirect:/app/#/reset-password";
    }
}
