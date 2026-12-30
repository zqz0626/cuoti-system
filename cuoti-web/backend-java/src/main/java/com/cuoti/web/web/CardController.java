package com.cuoti.web.web;

import com.cuoti.web.config.MongoService;
import com.cuoti.web.security.AuthFilter;
import com.cuoti.web.service.AssetService;
import com.cuoti.web.service.CardService;
import com.cuoti.web.service.WorkspaceRoots;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.nio.charset.StandardCharsets;
import java.util.Map;

/**
 * 题卡接口（对应 Node server.js）：
 * POST /api/cards、GET /api/card、PATCH /api/card、POST /api/card/review、GET /api/asset。
 */
@RestController
public class CardController {

    private final CardService cards;
    private final AssetService assets;
    private final WorkspaceRoots roots;
    private final MongoService mongo;

    public CardController(CardService cards, AssetService assets, WorkspaceRoots roots, MongoService mongo) {
        this.cards = cards;
        this.assets = assets;
        this.roots = roots;
        this.mongo = mongo;
    }

    @PostMapping("/api/cards")
    public ApiResponse<Map<String, Object>> save(@RequestBody(required = false) Map<String, Object> body,
                                                 HttpServletRequest request) {
        roots.requireRoot();
        return ApiResponse.ok(cards.saveCard(AuthFilter.ownerId(request), body == null ? Map.of() : body));
    }

    @GetMapping("/api/card")
    public ApiResponse<Map<String, Object>> get(@RequestParam(value = "path", required = false) String path,
                                                HttpServletRequest request) {
        roots.requireRoot();
        return ApiResponse.ok(cards.getCard(AuthFilter.ownerId(request), path == null ? "" : path));
    }

    @PatchMapping("/api/card")
    public ApiResponse<Map<String, Object>> update(@RequestBody(required = false) Map<String, Object> body,
                                                   HttpServletRequest request) {
        return ApiResponse.ok(cards.updateCard(AuthFilter.ownerId(request), body == null ? Map.of() : body));
    }

    @PostMapping("/api/card/review")
    public ApiResponse<Map<String, Object>> review(@RequestBody(required = false) Map<String, Object> body,
                                                   HttpServletRequest request) {
        return ApiResponse.ok(cards.adjustReview(AuthFilter.ownerId(request), body == null ? Map.of() : body));
    }

    /**
     * 文件模式题卡图片（与 Node 一致）：启用账号且 Mongo 模式下仅超级管理员可读取；
     * 找不到文件或类型不在白名单时返回纯文本 404。
     */
    @GetMapping("/api/asset")
    public ResponseEntity<byte[]> asset(@RequestParam(value = "path", required = false) String path,
                                        HttpServletRequest request) {
        Object user = request.getAttribute(AuthFilter.ATTR_USER);
        if (user instanceof Map<?, ?> map && mongo.configured()
                && !"super_admin".equals(String.valueOf(map.get("role")))) {
            return notFound();
        }
        AssetService.Asset asset = assets.read(path == null ? "" : path);
        if (asset == null) return notFound();
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(asset.mime()))
                .header("Cache-Control", "no-store")
                .body(asset.bytes());
    }

    private static ResponseEntity<byte[]> notFound() {
        return ResponseEntity.status(404)
                .contentType(new MediaType(MediaType.TEXT_PLAIN, StandardCharsets.UTF_8))
                .body("not found".getBytes(StandardCharsets.UTF_8));
    }
}
