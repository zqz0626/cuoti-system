package com.cuoti.web.service;

import org.springframework.stereotype.Service;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Locale;

/**
 * 文件模式题卡图片读取（Node lib/data.js 的 readAsset + GET /api/asset）：
 * 只允许 png/jpg/jpeg/webp/gif，路径必须位于 config.json 配置的题库根目录内。
 */
@Service
public class AssetService {

    public record Asset(byte[] bytes, String mime) {
    }

    private final WorkspaceRoots roots;

    public AssetService(WorkspaceRoots roots) {
        this.roots = roots;
    }

    public Asset read(String relativePath) {
        String rel = relativePath == null ? "" : relativePath.trim();
        if (rel.isEmpty() || rel.startsWith("/") || rel.startsWith("\\")) return null;
        String root = roots.configRoot();
        if (root.isBlank()) return null;
        String lower = rel.toLowerCase(Locale.ROOT);
        String mime;
        if (lower.endsWith(".png")) mime = "image/png";
        else if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) mime = "image/jpeg";
        else if (lower.endsWith(".webp")) mime = "image/webp";
        else if (lower.endsWith(".gif")) mime = "image/gif";
        else return null;
        try {
            Path rootPath = Path.of(root).toAbsolutePath().normalize();
            Path full = rootPath.resolve(rel.replace('\\', '/')).normalize();
            if (!full.startsWith(rootPath) || full.equals(rootPath) || !Files.isRegularFile(full)) return null;
            return new Asset(Files.readAllBytes(full), mime);
        } catch (Exception ignored) {
            return null;
        }
    }
}
