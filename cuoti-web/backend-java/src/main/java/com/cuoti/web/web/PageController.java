package com.cuoti.web.web;

import com.cuoti.web.security.AuthFilter;
import com.cuoti.web.service.UserService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

/**
 * 页面入口：Vue 3 单页应用（/app/）是唯一前端；旧版 public/ 页面已移除。
 * 登录/注册/找回密码由 Vue 应用（/app/#/login、#/register、#/reset-password）提供，
 * 旧地址 /login、/register、/reset-password 做兼容跳转；访问 / 重定向到 /app/#/overview。
 */
@Controller
public class PageController {

    private final UserService users;

    public PageController(UserService users) {
        this.users = users;
    }

    @GetMapping("/")
    public String index() {
        return "redirect:/app/#/overview";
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
