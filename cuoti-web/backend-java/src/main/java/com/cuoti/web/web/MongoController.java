package com.cuoti.web.web;

import com.cuoti.web.config.CuotiSettings;
import com.cuoti.web.config.MongoService;
import com.cuoti.web.security.AuthFilter;
import com.cuoti.web.service.MongoSyncService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.Map;

@RestController
public class MongoController {

    private final MongoService mongo;
    private final CuotiSettings settings;
    private final MongoSyncService syncService;

    public MongoController(MongoService mongo, CuotiSettings settings, MongoSyncService syncService) {
        this.mongo = mongo;
        this.settings = settings;
        this.syncService = syncService;
    }

    @GetMapping("/api/mongo/status")
    public ApiResponse<Map<String, Object>> status() {
        boolean ready = mongo.ready();
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("enabled", mongo.configured());
        data.put("ready", ready);
        data.put("error", "");
        data.put("lastSync", syncService.lastSync());
        long cards = 0;
        if (ready) {
            try {
                cards = mongo.collection("cards").estimatedDocumentCount();
            } catch (Exception ignored) {
            }
        }
        data.put("cards", cards);
        data.put("database", settings.mongoDb());
        return ApiResponse.ok(data);
    }

    /**
     * 文件题库 → MongoDB 同步（Node POST /api/mongo/sync）：
     * 账号模式下仅超级管理员可用；MongoDB 已有题卡时必须带 ?force=1 才允许覆盖重建。
     * 与 Node 的差异：Java 只在显式调用本接口时同步，不在启动时自动从文件库导入。
     */
    @PostMapping("/api/mongo/sync")
    public ApiResponse<Map<String, Object>> sync(@RequestParam(value = "force", required = false) String force,
                                                 HttpServletRequest request) {
        Object user = request.getAttribute(AuthFilter.ATTR_USER);
        if (user instanceof Map<?, ?> current) {
            Object role = current.get("role");
            if (!"super_admin".equals(role)) throw new ApiException(403, "需要超级管理员权限");
        }
        if (!mongo.configured()) throw new ApiException(409, "没有配置 MONGODB_URI");
        long cards = 0;
        if (mongo.ready()) {
            try {
                cards = mongo.collection("cards").estimatedDocumentCount();
            } catch (Exception ignored) {
            }
        }
        if (cards > 0 && !"1".equals(force)) {
            throw new ApiException(409, "MongoDB 已有题卡，禁止从文件覆盖；确需重建请加 ?force=1");
        }
        return ApiResponse.ok(syncService.syncFromFiles(AuthFilter.ownerId(request)));
    }
}
