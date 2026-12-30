package com.cuoti.web.web;

import com.cuoti.web.security.AuthFilter;
import com.cuoti.web.service.WorkspaceRoots;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 应用内帮助（对应 Node GET /api/help 与 lib/data.js 的 helpDocs）：
 * 普通用户返回内置 HELP.md + 题库根目录下可选的难度标定/错因分类/使用手册；超级管理员只返回 HELP-ADMIN.md。
 * 内置文档资源由 npm run java:sync-help 从 Node 的 lib/docs 同步。
 */
@RestController
public class HelpController {

    private final WorkspaceRoots roots;

    public HelpController(WorkspaceRoots roots) {
        this.roots = roots;
    }

    @GetMapping("/api/help")
    public ApiResponse<Map<String, Object>> help(HttpServletRequest request) {
        String configured = "";
        try {
            String root = roots.configRoot();
            if (!root.isBlank() && Files.isDirectory(Path.of(root))) configured = root;
        } catch (Exception ignored) {
        }
        Object rawUser = request.getAttribute(AuthFilter.ATTR_USER);
        boolean admin = rawUser instanceof Map<?, ?> user && "super_admin".equals(String.valueOf(user.get("role")));
        List<Map<String, Object>> docs = new ArrayList<>();
        if (admin) {
            docs.add(doc("admin", "超级管理员帮助", resource("help/HELP-ADMIN.md")));
        } else {
            docs.add(doc("quick", "完整使用说明", resource("help/HELP.md")));
            if (!configured.isEmpty()) {
                String standards = Path.of(configured, "_系统", "标准").toString();
                String[][] extras = {{"difficulty", "难度标定", "难度标定.md"},
                        {"causes", "错因分类", "错因分类.md"}, {"manual", "老师手册", "使用手册.md"}};
                for (String[] extra : extras) {
                    Path file = Path.of(standards, extra[2]);
                    if (Files.isRegularFile(file)) {
                        try {
                            docs.add(doc(extra[0], extra[1], Files.readString(file, StandardCharsets.UTF_8)));
                        } catch (Exception ignored) {
                        }
                    }
                }
            }
        }
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("configured", !configured.isEmpty());
        data.put("root", configured.isEmpty() ? null : configured);
        data.put("docs", docs);
        return ApiResponse.ok(data);
    }

    private static Map<String, Object> doc(String id, String title, String content) {
        Map<String, Object> doc = new LinkedHashMap<>();
        doc.put("id", id);
        doc.put("title", title);
        doc.put("content", content);
        return doc;
    }

    private static String resource(String name) {
        try (InputStream in = HelpController.class.getClassLoader().getResourceAsStream(name)) {
            return in == null ? "" : new String(in.readAllBytes(), StandardCharsets.UTF_8);
        } catch (Exception ignored) {
            return "";
        }
    }
}
