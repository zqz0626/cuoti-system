package com.cuoti.web.service;

import com.cuoti.web.config.CuotiSettings;
import com.cuoti.web.web.ApiException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Component;

import java.nio.file.Files;
import java.nio.file.Path;

/**
 * 题库根目录（CUOTI_HOME/config.json 中的 root）。
 * 与 Node 的 dashboardRoot() 对齐：仅当 root 非空且目录存在时认为“已配置”，否则接口返回 409。
 */
@Component
public class WorkspaceRoots {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private final CuotiSettings settings;

    public WorkspaceRoots(CuotiSettings settings) {
        this.settings = settings;
    }

    public String configRoot() {
        try {
            Path file = settings.home().resolve("config.json");
            if (!Files.isRegularFile(file)) return "";
            JsonNode node = MAPPER.readTree(Files.readString(file));
            JsonNode root = node.get("root");
            return root == null || root.isNull() ? "" : root.asText("");
        } catch (Exception ignored) {
            return "";
        }
    }

    /** 未建库时抛出与 Node 相同的 409 文案。 */
    public String requireRoot() {
        String root = configRoot();
        if (root.isBlank()) throw new ApiException(409, "还没有建库，先运行 /错题 建库");
        try {
            if (!Files.isDirectory(Path.of(root))) throw new ApiException(409, "还没有建库，先运行 /错题 建库");
        } catch (ApiException error) {
            throw error;
        } catch (Exception ignored) {
            throw new ApiException(409, "还没有建库，先运行 /错题 建库");
        }
        return root;
    }
}
