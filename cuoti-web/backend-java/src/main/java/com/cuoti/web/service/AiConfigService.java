package com.cuoti.web.service;

import com.cuoti.web.config.CuotiSettings;
import com.cuoti.web.config.MongoService;
import com.cuoti.web.web.ApiException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mongodb.client.model.Filters;
import org.bson.Document;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.PosixFilePermissions;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

import static com.cuoti.web.service.PromptSettingsService.listOfMaps;
import static com.cuoti.web.service.PromptSettingsService.mapOf;
import static com.cuoti.web.service.PromptSettingsService.str;

/**
 * Node lib/ai-config.js 的 Java 迁移：
 * - 每账号 AI 设置保存在 CUOTI_HOME/ai-settings-accounts/&lt;ownerId&gt;.json（与 Node 完全同一文件、同一结构）；
 * - 模型配置增删改/激活/测试连接、提示词标准/大纲/默认标准，接口契约与 Node 一致；
 * - API Key 只存在服务端文件，publicAiConfig 只返回 hasKey。
 */
@Service
public class AiConfigService {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final TypeReference<LinkedHashMap<String, Object>> MAP_TYPE = new TypeReference<>() {
    };
    private static final Pattern BASE_URL = Pattern.compile("^https?://\\S+$", Pattern.CASE_INSENSITIVE);
    private static final Pattern SECRET_KEY = Pattern.compile("sk-[A-Za-z0-9_-]+");
    private static final Pattern BEARER = Pattern.compile("Bearer\\s+[A-Za-z0-9._~+/-]+=*", Pattern.CASE_INSENSITIVE);
    private static final Duration MODEL_TIMEOUT = Duration.ofSeconds(30);

    private final CuotiSettings settings;
    private final MongoService mongo;
    private final UserService users;
    private final PromptSettingsService prompts;
    private final Map<String, Object> locks = new ConcurrentHashMap<>();

    public AiConfigService(CuotiSettings settings, MongoService mongo, UserService users, PromptSettingsService prompts) {
        this.settings = settings;
        this.mongo = mongo;
        this.users = users;
        this.prompts = prompts;
    }

    // ================= 文件与配置读取 =================

    private Object lock(String ownerId) {
        return locks.computeIfAbsent(ownerId == null ? "local" : ownerId, key -> new Object());
    }

    public Path ownerSettingsFile(String ownerId) {
        Path base = Path.of(settings.aiSettingsFile() == null || settings.aiSettingsFile().isBlank()
                ? settings.home().resolve("ai-settings.json").toString() : settings.aiSettingsFile());
        String fileName = base.getFileName() == null ? "ai-settings.json" : base.getFileName().toString();
        int dot = fileName.lastIndexOf('.');
        String stem = dot > 0 ? fileName.substring(0, dot) : fileName;
        Path dir = base.toAbsolutePath().getParent().resolve(stem + "-accounts");
        String safeOwner = String.valueOf(ownerId == null ? "local" : ownerId).replaceAll("[^a-zA-Z0-9._-]", "_");
        if (safeOwner.isEmpty()) safeOwner = "local";
        return dir.resolve(safeOwner + ".json");
    }

    private Map<String, Object> readRaw(String ownerId) {
        Path file = ownerSettingsFile(ownerId);
        try {
            if (!Files.isRegularFile(file)) return new LinkedHashMap<>();
            Map<String, Object> value = MAPPER.readValue(Files.readString(file), MAP_TYPE);
            return value == null ? new LinkedHashMap<>() : value;
        } catch (Exception ignored) {
            return new LinkedHashMap<>();
        }
    }

    private void writeRaw(String ownerId, Map<String, Object> value) {
        Path file = ownerSettingsFile(ownerId);
        try {
            Files.createDirectories(file.getParent());
            Path temp = file.resolveSibling(file.getFileName() + ".tmp");
            Files.writeString(temp, MAPPER.writerWithDefaultPrettyPrinter().writeValueAsString(value), StandardCharsets.UTF_8);
            try {
                Files.move(temp, file, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            } catch (Exception ignored) {
                Files.move(temp, file, StandardCopyOption.REPLACE_EXISTING);
            }
            try {
                Files.setPosixFilePermissions(file, PosixFilePermissions.fromString("rw-------"));
            } catch (Exception ignored) {
                // Windows 等非 POSIX 文件系统忽略
            }
        } catch (Exception error) {
            throw new ApiException(500, "保存 AI 设置失败");
        }
    }

    private List<Map<String, Object>> cleanConfigList(Object rawValue) {
        List<Map<String, Object>> list = new ArrayList<>();
        if (!(rawValue instanceof List<?> items)) return list;
        java.util.Set<String> seen = new java.util.HashSet<>();
        for (Object value : items) {
            if (!(value instanceof Map<?, ?> raw)) continue;
            Map<String, Object> item = mapOf(raw);
            String id = str(item.get("id")).trim().replaceAll("[^a-zA-Z0-9_]", "_");
            if (id.isEmpty() || seen.contains(id)) continue;
            seen.add(id);
            Map<String, Object> config = new LinkedHashMap<>();
            config.put("id", id);
            String model = str(item.get("model")).trim();
            String name = str(item.get("name")).trim();
            config.put("name", !name.isEmpty() ? name : (!model.isEmpty() ? model : "未命名配置"));
            config.put("baseUrl", str(item.get("baseUrl")).trim());
            config.put("model", model);
            config.put("apiKey", str(item.get("apiKey")).trim());
            list.add(config);
        }
        return list;
    }

    private Map<String, String> envConfig() {
        Map<String, String> env = new LinkedHashMap<>();
        env.put("baseUrl", settings.aiBaseUrl() == null ? "" : settings.aiBaseUrl().trim());
        env.put("apiKey", settings.aiApiKey() == null ? "" : settings.aiApiKey().trim());
        env.put("model", settings.aiModel() == null ? "" : settings.aiModel().trim());
        return env;
    }

    private boolean envConfigured(Map<String, String> env) {
        return !env.get("baseUrl").isBlank() || !env.get("model").isBlank() || !env.get("apiKey").isBlank();
    }

    /** Node 中环境变量配置仅对“旧配置绑定账号”（启动时为当前超级管理员；无账号时是 local）可见。 */
    private boolean envAvailableFor(String ownerId, Map<String, String> env) {
        if (!envConfigured(env)) return false;
        String envOwner = null;
        try {
            if (mongo.ready()) {
                Document admin = mongo.collection("users").find(Filters.and(
                        Filters.eq("role", "super_admin"), Filters.eq("status", "active"))).first();
                if (admin != null) envOwner = str(admin.get("id"));
            }
        } catch (Exception ignored) {
        }
        if (envOwner == null && !users.authRequired()) envOwner = "local";
        return envOwner != null && envOwner.equals(ownerId);
    }

    public Map<String, Object> promptSettings(String ownerId) {
        Map<String, Object> raw = readRaw(ownerId);
        return prompts.resolve(mapOf(raw.get("prompts")));
    }

    public Map<String, Object> publicAiConfig(String ownerId) {
        synchronized (lock(ownerId)) {
            Map<String, Object> raw = readRaw(ownerId);
            List<Map<String, Object>> configs = cleanConfigList(raw.get("configs"));
            if (configs.isEmpty()) {
                boolean legacy = !str(raw.get("baseUrl")).trim().isEmpty() || !str(raw.get("model")).trim().isEmpty()
                        || !str(raw.get("apiKey")).trim().isEmpty();
                if (legacy) {
                    Map<String, Object> legacyConfig = new LinkedHashMap<>();
                    legacyConfig.put("id", "legacy_default");
                    String legacyModel = str(raw.get("model")).trim();
                    legacyConfig.put("name", !legacyModel.isEmpty() ? legacyModel : "默认配置");
                    legacyConfig.put("baseUrl", str(raw.get("baseUrl")).trim());
                    legacyConfig.put("model", legacyModel);
                    legacyConfig.put("apiKey", str(raw.get("apiKey")).trim());
                    configs.add(legacyConfig);
                }
            }
            Map<String, String> env = envConfig();
            boolean envAvailable = envAvailableFor(ownerId, env);
            List<Map<String, Object>> publicConfigs = new ArrayList<>();
            for (Map<String, Object> config : configs) {
                Map<String, Object> item = new LinkedHashMap<>();
                item.put("id", config.get("id"));
                item.put("name", config.get("name"));
                item.put("baseUrl", config.get("baseUrl"));
                item.put("model", config.get("model"));
                item.put("hasKey", !str(config.get("apiKey")).isBlank());
                item.put("source", "file");
                item.put("editable", true);
                publicConfigs.add(item);
            }
            if (envAvailable) {
                Map<String, Object> item = new LinkedHashMap<>();
                item.put("id", "env");
                item.put("name", "环境变量配置");
                item.put("baseUrl", env.get("baseUrl"));
                item.put("model", env.get("model"));
                item.put("hasKey", !env.get("apiKey").isBlank());
                item.put("source", "env");
                item.put("editable", false);
                publicConfigs.add(item);
            }
            String activeConfigId = str(raw.get("activeConfigId")).trim();
            boolean activeExists = false;
            for (Map<String, Object> item : publicConfigs) {
                if (activeConfigId.equals(str(item.get("id")))) {
                    activeExists = true;
                    break;
                }
            }
            if (!activeExists) {
                if (!configs.isEmpty()) activeConfigId = str(configs.get(0).get("id"));
                else if (envAvailable) activeConfigId = "env";
                else activeConfigId = "";
            }
            String baseUrl = "";
            String model = "";
            String apiKey = "";
            String source = "none";
            if ("env".equals(activeConfigId) && envAvailable) {
                baseUrl = env.get("baseUrl");
                model = env.get("model");
                apiKey = env.get("apiKey");
                source = "env";
            } else {
                for (Map<String, Object> config : configs) {
                    if (activeConfigId.equals(str(config.get("id")))) {
                        baseUrl = str(config.get("baseUrl"));
                        model = str(config.get("model"));
                        apiKey = str(config.get("apiKey"));
                        source = "file";
                        break;
                    }
                }
            }
            for (Map<String, Object> item : publicConfigs) {
                item.put("active", activeConfigId.equals(str(item.get("id"))));
            }
            boolean enabled = !baseUrl.isBlank() && !apiKey.isBlank() && !model.isBlank();
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("baseUrl", baseUrl);
            out.put("model", model);
            out.put("enabled", enabled);
            out.put("source", source);
            out.put("hasKey", !apiKey.isBlank());
            out.put("activeConfigId", activeConfigId);
            out.put("configs", publicConfigs);
            out.put("prompts", prompts.resolve(mapOf(raw.get("prompts"))));
            return out;
        }
    }

    /**
     * 解析运行期使用的模型配置（Node lib/ai-config.js 的 aiConfig(configId)）：
     * 返回包含 apiKey 的内部配置，仅供服务端调用上游模型使用（不得直接作为接口响应返回）。
     * 选择顺序：显式 configId（env 或已保存配置）→ 当前激活配置 → 第一个已保存配置 / 环境变量；都没有时 enabled=false。
     */
    public Map<String, Object> resolveRuntimeConfig(String ownerId, String requestedConfigId) {
        synchronized (lock(ownerId)) {
            Map<String, Object> raw = readRaw(ownerId);
            List<Map<String, Object>> configs = cleanConfigList(raw.get("configs"));
            if (configs.isEmpty()) {
                boolean legacy = !str(raw.get("baseUrl")).trim().isEmpty() || !str(raw.get("model")).trim().isEmpty()
                        || !str(raw.get("apiKey")).trim().isEmpty();
                if (legacy) {
                    Map<String, Object> legacyConfig = new LinkedHashMap<>();
                    legacyConfig.put("id", "legacy_default");
                    String legacyModel = str(raw.get("model")).trim();
                    legacyConfig.put("name", !legacyModel.isEmpty() ? legacyModel : "默认配置");
                    legacyConfig.put("baseUrl", str(raw.get("baseUrl")).trim());
                    legacyConfig.put("model", legacyModel);
                    legacyConfig.put("apiKey", str(raw.get("apiKey")).trim());
                    configs.add(legacyConfig);
                }
            }
            Map<String, String> env = envConfig();
            boolean envAvailable = envAvailableFor(ownerId, env);
            List<String> ids = new ArrayList<>();
            for (Map<String, Object> config : configs) ids.add(str(config.get("id")));
            if (envAvailable) ids.add("env");
            String activeConfigId = str(raw.get("activeConfigId")).trim();
            if (!ids.contains(activeConfigId)) {
                activeConfigId = !configs.isEmpty() ? str(configs.get(0).get("id")) : (envAvailable ? "env" : "");
            }
            String target = requestedConfigId == null || requestedConfigId.isBlank()
                    ? activeConfigId : requestedConfigId.trim();
            Map<String, Object> picked = null;
            if ("env".equals(target)) {
                if (envAvailable) {
                    picked = new LinkedHashMap<>();
                    picked.put("id", "env");
                    picked.put("name", "环境变量配置");
                    picked.put("baseUrl", env.get("baseUrl"));
                    picked.put("model", env.get("model"));
                    picked.put("apiKey", env.get("apiKey"));
                    picked.put("source", "env");
                }
            } else {
                for (Map<String, Object> config : configs) {
                    if (target.equals(str(config.get("id")))) {
                        picked = config;
                        break;
                    }
                }
            }
            Map<String, Object> out = new LinkedHashMap<>();
            String baseUrl = picked == null ? "" : str(picked.get("baseUrl"));
            String apiKey = picked == null ? "" : str(picked.get("apiKey"));
            String model = picked == null ? "" : str(picked.get("model"));
            out.put("baseUrl", baseUrl);
            out.put("apiKey", apiKey);
            out.put("model", model);
            out.put("configId", picked == null ? "" : str(picked.get("id")));
            out.put("configName", picked == null ? "" : str(picked.get("name")));
            out.put("enabled", !baseUrl.isBlank() && !apiKey.isBlank() && !model.isBlank());
            out.put("source", picked == null ? "none" : str(picked.get("source")));
            out.put("hasKey", !apiKey.isBlank());
            return out;
        }
    }

    // ================= 模型配置 =================

    private String cleanBaseUrl(Object value) {
        String text = str(value).trim().replaceAll("/+$", "");
        if (!BASE_URL.matcher(text).matches()) throw new ApiException(400, "API 地址必须以 http:// 或 https:// 开头");
        return text;
    }

    public Map<String, Object> saveAiConfig(String ownerId, Map<String, Object> input) {
        synchronized (lock(ownerId)) {
            Map<String, Object> raw = readRaw(ownerId);
            if (input != null && truthy(input.get("clear"))) {
                raw.remove("configs");
                raw.remove("activeConfigId");
                raw.remove("baseUrl");
                raw.remove("model");
                raw.remove("apiKey");
                if (raw.isEmpty() && Files.exists(ownerSettingsFile(ownerId))) {
                    try {
                        Files.deleteIfExists(ownerSettingsFile(ownerId));
                    } catch (Exception ignored) {
                    }
                } else {
                    writeRaw(ownerId, raw);
                }
                return publicAiConfig(ownerId);
            }
            Map<String, Object> body = input == null ? Map.of() : input;
            String id = str(body.get("id")).trim();
            if ("env".equals(id)) throw new ApiException(400, "环境变量配置不能在这里编辑");
            List<Map<String, Object>> configs = cleanConfigList(raw.get("configs"));
            Map<String, Object> existing = null;
            for (Map<String, Object> config : configs) if (id.equals(str(config.get("id")))) existing = config;
            if (!id.isEmpty() && existing == null) throw new ApiException(400, "找不到这个模型配置");
            String baseUrl = cleanBaseUrl(body.get("baseUrl"));
            String model = str(body.get("model")).trim();
            String name = str(body.get("name")).trim();
            if (name.isEmpty()) name = !model.isEmpty() ? model : "未命名配置";
            String apiKey = str(body.get("apiKey")).trim();
            if (apiKey.isEmpty() && existing != null) apiKey = str(existing.get("apiKey")).trim();
            if (model.isEmpty()) throw new ApiException(400, "请填写模型名");
            if (apiKey.isEmpty()) throw new ApiException(400, "请填写 API Key");
            for (Map<String, Object> config : configs) {
                if (!str(config.get("id")).equals(id) && str(config.get("name")).equals(name)) {
                    throw new ApiException(400, "配置名称已经存在");
                }
            }
            String nextId = !id.isEmpty() ? id : newId("cfg_");
            Map<String, Object> nextConfig = new LinkedHashMap<>();
            nextConfig.put("id", nextId);
            nextConfig.put("name", name);
            nextConfig.put("baseUrl", baseUrl);
            nextConfig.put("model", model);
            nextConfig.put("apiKey", apiKey);
            List<Map<String, Object>> nextConfigs = new ArrayList<>();
            boolean replaced = false;
            for (Map<String, Object> config : configs) {
                if (nextId.equals(str(config.get("id")))) {
                    nextConfigs.add(nextConfig);
                    replaced = true;
                } else {
                    nextConfigs.add(config);
                }
            }
            if (!replaced) nextConfigs.add(nextConfig);
            raw.put("configs", nextConfigs);
            raw.put("activeConfigId", nextId);
            raw.remove("baseUrl");
            raw.remove("model");
            raw.remove("apiKey");
            writeRaw(ownerId, raw);
            return publicAiConfig(ownerId);
        }
    }

    public Map<String, Object> activateAiConfig(String ownerId, String id) {
        synchronized (lock(ownerId)) {
            String key = id == null ? "" : id.trim();
            Map<String, Object> raw = readRaw(ownerId);
            List<Map<String, Object>> configs = cleanConfigList(raw.get("configs"));
            Map<String, String> env = envConfig();
            boolean envAvailable = envAvailableFor(ownerId, env);
            boolean exists = key.equals("env") && envAvailable || configs.stream().anyMatch(config -> key.equals(str(config.get("id"))));
            if (key.isEmpty() || !exists) throw new ApiException(400, "找不到这个模型配置");
            raw.put("activeConfigId", key);
            raw.remove("baseUrl");
            raw.remove("model");
            raw.remove("apiKey");
            writeRaw(ownerId, raw);
            return publicAiConfig(ownerId);
        }
    }

    public Map<String, Object> deleteAiConfig(String ownerId, String id) {
        synchronized (lock(ownerId)) {
            String key = id == null ? "" : id.trim();
            if ("env".equals(key)) throw new ApiException(400, "环境变量配置不能删除");
            Map<String, Object> raw = readRaw(ownerId);
            List<Map<String, Object>> configs = cleanConfigList(raw.get("configs"));
            boolean exists = configs.stream().anyMatch(config -> key.equals(str(config.get("id"))));
            if (!exists) throw new ApiException(400, "找不到这个模型配置");
            List<Map<String, Object>> nextConfigs = new ArrayList<>();
            for (Map<String, Object> config : configs) if (!key.equals(str(config.get("id")))) nextConfigs.add(config);
            if (!nextConfigs.isEmpty()) raw.put("configs", nextConfigs);
            else raw.remove("configs");
            if (key.equals(str(raw.get("activeConfigId")).trim())) {
                String fallback = !nextConfigs.isEmpty() ? str(nextConfigs.get(0).get("id"))
                        : (envAvailableFor(ownerId, envConfig()) ? "env" : "");
                if (!fallback.isEmpty()) raw.put("activeConfigId", fallback);
                else raw.remove("activeConfigId");
            }
            raw.remove("baseUrl");
            raw.remove("model");
            raw.remove("apiKey");
            writeRaw(ownerId, raw);
            return publicAiConfig(ownerId);
        }
    }

    // ================= 分析标准 =================

    private Map<String, Object> ensurePrompts(Map<String, Object> raw) {
        Object existing = raw.get("prompts");
        if (existing instanceof Map<?, ?>) {
            // mapOf 返回浅拷贝；必须挂回 raw，否则对顶层 prompts 子键的修改不会写进文件
            Map<String, Object> copy = mapOf(existing);
            raw.put("prompts", copy);
            return copy;
        }
        Map<String, Object> created = new LinkedHashMap<>();
        raw.put("prompts", created);
        return created;
    }

    private static boolean truthy(Object value) {
        return Boolean.TRUE.equals(value) || "true".equalsIgnoreCase(String.valueOf(value));
    }

    private static String newId(String prefix) {
        return prefix + Long.toString(System.currentTimeMillis(), 36);
    }

    public Map<String, Object> saveAiPromptStandard(String ownerId, Map<String, Object> input) {
        synchronized (lock(ownerId)) {
            Map<String, Object> body = input == null ? Map.of() : input;
            Map<String, Object> raw = readRaw(ownerId);
            Map<String, Object> promptsMap = ensurePrompts(raw);
            String requestedId = str(body.get("id")).trim();
            if (!requestedId.isEmpty() && prompts.isDefaultStandardId(requestedId)) {
                throw new ApiException(400, "默认标准不能修改或删除，请新建自定义标准");
            }
            boolean delete = truthy(body.get("delete"));
            if (delete) {
                if (!requestedId.isEmpty()) {
                    if (prompts.isDefaultStandardId(requestedId)) throw new ApiException(400, "内置默认标准不能删除");
                    List<Map<String, Object>> list = listOfMaps(promptsMap.get("standards"));
                    list.removeIf(item -> requestedId.equals(str(item.get("id"))));
                    if (list.isEmpty()) promptsMap.remove("standards");
                    else promptsMap.put("standards", list);
                    Map<String, Object> scenarioDefaults = mapOf(promptsMap.get("scenarioDefaults"));
                    scenarioDefaults.entrySet().removeIf(entry -> requestedId.equals(str(entry.getValue())));
                    if (!scenarioDefaults.isEmpty()) promptsMap.put("scenarioDefaults", scenarioDefaults);
                    else promptsMap.remove("scenarioDefaults");
                }
            } else {
                String id = requestedId;
                String name = str(body.get("name")).trim();
                String value = str(body.get("value"));
                if (value.trim().isEmpty()) throw new ApiException(400, "请填写分析标准内容");
                boolean reset = truthy(body.get("reset"));
                if (!id.isEmpty() && reset) {
                    Map<String, Object> builtin = prompts.defaultStandard(id);
                    if (builtin == null) throw new ApiException(400, "只有内置场景标准可以恢复默认");
                    List<Map<String, Object>> list = listOfMaps(promptsMap.get("standards"));
                    list.removeIf(item -> id.equals(str(item.get("id"))));
                    if (list.isEmpty()) promptsMap.remove("standards");
                    else promptsMap.put("standards", list);
                    List<Object> deleted = new ArrayList<>(listValues(promptsMap.get("deletedDefaults")));
                    deleted.removeIf(item -> id.equals(str(item)));
                    if (deleted.isEmpty()) promptsMap.remove("deletedDefaults");
                    else promptsMap.put("deletedDefaults", deleted);
                } else if (!id.isEmpty()) {
                    List<Map<String, Object>> list = listOfMaps(promptsMap.get("standards"));
                    Map<String, Object> existing = null;
                    for (Map<String, Object> item : list) if (id.equals(str(item.get("id")))) existing = item;
                    Map<String, Object> builtin = prompts.defaultStandard(id);
                    String customScenario = prompts.scenarioIds().contains(str(body.get("scenario")))
                            ? str(body.get("scenario"))
                            : (existing != null ? str(existing.get("scenario")) : "all");
                    if (name.isEmpty()) throw new ApiException(400, "请填写标准名称");
                    if (builtin != null) {
                        List<Object> deleted = new ArrayList<>(listValues(promptsMap.get("deletedDefaults")));
                        deleted.removeIf(item -> id.equals(str(item)));
                        if (deleted.isEmpty()) promptsMap.remove("deletedDefaults");
                        else promptsMap.put("deletedDefaults", deleted);
                    }
                    if (builtin != null && value.equals(str(builtin.get("value")))) {
                        list.removeIf(item -> id.equals(str(item.get("id"))));
                    } else if (existing != null) {
                        existing.put("name", name);
                        existing.put("value", value);
                        if (!"all".equals(str(existing.get("scenario")))) existing.put("scenario", customScenario);
                    } else {
                        Map<String, Object> created = new LinkedHashMap<>();
                        created.put("id", id);
                        created.put("scenario", builtin != null ? str(builtin.get("scenario")) : customScenario);
                        created.put("name", name);
                        created.put("value", value);
                        list.add(created);
                    }
                    if (list.isEmpty()) promptsMap.remove("standards");
                    else promptsMap.put("standards", list);
                } else {
                    if (name.isEmpty()) throw new ApiException(400, "请填写标准名称");
                    List<Map<String, Object>> list = listOfMaps(promptsMap.get("standards"));
                    Map<String, Object> created = new LinkedHashMap<>();
                    created.put("id", newId("std_"));
                    created.put("scenario", prompts.scenarioIds().contains(str(body.get("scenario"))) ? str(body.get("scenario")) : "all");
                    created.put("name", name);
                    created.put("value", value);
                    list.add(created);
                    promptsMap.put("standards", list);
                }
            }
            writeRaw(ownerId, raw);
            return publicAiConfig(ownerId);
        }
    }

    private List<Object> listValues(Object value) {
        List<Object> out = new ArrayList<>();
        if (value instanceof List<?> list) out.addAll(list);
        return out;
    }

    public Map<String, Object> restoreDefaultStandards(String ownerId) {
        synchronized (lock(ownerId)) {
            Map<String, Object> raw = readRaw(ownerId);
            Map<String, Object> promptsMap = ensurePrompts(raw);
            promptsMap.remove("deletedDefaults");
            List<Map<String, Object>> list = listOfMaps(promptsMap.get("standards"));
            list.removeIf(item -> prompts.isDefaultStandardId(str(item.get("id"))));
            if (list.isEmpty()) promptsMap.remove("standards");
            else promptsMap.put("standards", list);
            writeRaw(ownerId, raw);
            return publicAiConfig(ownerId);
        }
    }

    public Map<String, Object> setScenarioDefaultStandard(String ownerId, Map<String, Object> input) {
        synchronized (lock(ownerId)) {
            Map<String, Object> body = input == null ? Map.of() : input;
            String scenario = str(body.get("scenario")).trim();
            String standardId = str(body.get("standardId")).trim();
            if (!prompts.scenarioIds().contains(scenario)) throw new ApiException(400, "未知分析场景");
            Map<String, Object> settings = promptSettings(ownerId);
            List<Map<String, Object>> standards = listOfMaps(settings.get("standards"));
            boolean valid = standards.stream().anyMatch(item -> standardId.equals(str(item.get("id")))
                    && (scenario.equals(str(item.get("scenario"))) || "all".equals(str(item.get("scenario")))));
            if (standardId.isEmpty() || !valid) throw new ApiException(400, "找不到这个场景可用的分析标准");
            Map<String, Object> raw = readRaw(ownerId);
            Map<String, Object> promptsMap = ensurePrompts(raw);
            Map<String, Object> scenarioDefaults = mapOf(promptsMap.get("scenarioDefaults"));
            scenarioDefaults.put(scenario, standardId);
            promptsMap.put("scenarioDefaults", scenarioDefaults);
            writeRaw(ownerId, raw);
            return publicAiConfig(ownerId);
        }
    }

    // ================= 提示词大纲 =================

    public Map<String, Object> saveAiPromptTemplate(String ownerId, Map<String, Object> input) {
        synchronized (lock(ownerId)) {
            Map<String, Object> body = input == null ? Map.of() : input;
            String scenario = str(body.get("scenario")).trim();
            String name = str(body.get("name")).trim();
            String prompt = str(body.get("prompt")).trim();
            if (!prompts.scenarioIds().contains(scenario)) throw new ApiException(400, "只能给六种内置场景保存模板");
            if (name.isEmpty() || prompt.isEmpty()) throw new ApiException(400, "请填写模板名称和提示词");
            String id = str(body.get("id")).trim();
            if (prompts.isDefaultOutlineId(id)) throw new ApiException(400, "默认提示词大纲不能修改，请新建自定义大纲");
            Map<String, Object> raw = readRaw(ownerId);
            Map<String, Object> promptsMap = ensurePrompts(raw);
            Map<String, Object> templates = mapOf(promptsMap.get("templates"));
            List<Map<String, Object>> list = listOfMaps(templates.get(scenario));
            if (!id.isEmpty()) {
                Map<String, Object> existing = null;
                for (Map<String, Object> item : list) if (id.equals(str(item.get("id")))) existing = item;
                if (existing == null) throw new ApiException(400, "找不到这个模板");
                existing.put("name", name);
                existing.put("prompt", prompt);
            } else {
                Map<String, Object> created = new LinkedHashMap<>();
                created.put("id", newId("tpl_"));
                created.put("name", name);
                created.put("prompt", prompt);
                list.add(created);
            }
            templates.put(scenario, list);
            promptsMap.put("templates", templates);
            writeRaw(ownerId, raw);
            return publicAiConfig(ownerId);
        }
    }

    public Map<String, Object> deleteAiPromptTemplate(String ownerId, Map<String, Object> input) {
        synchronized (lock(ownerId)) {
            Map<String, Object> body = input == null ? Map.of() : input;
            String scenario = str(body.get("scenario")).trim();
            String id = str(body.get("id")).trim();
            if (prompts.isDefaultOutlineId(id)) throw new ApiException(400, "默认提示词大纲不能删除");
            Map<String, Object> raw = readRaw(ownerId);
            Map<String, Object> promptsMap = mapOf(raw.get("prompts"));
            if (promptsMap.isEmpty() || id.isEmpty()) return publicAiConfig(ownerId);
            Map<String, Object> templates = mapOf(promptsMap.get("templates"));
            List<Map<String, Object>> list = listOfMaps(templates.get(scenario));
            if (list.isEmpty()) return publicAiConfig(ownerId);
            list.removeIf(item -> id.equals(str(item.get("id"))));
            if (!list.isEmpty()) templates.put(scenario, list);
            else templates.remove(scenario);
            if (!templates.isEmpty()) promptsMap.put("templates", templates);
            else promptsMap.remove("templates");
            raw.put("prompts", promptsMap);
            cleanupPromptsIfEmpty(raw, promptsMap);
            writeRaw(ownerId, raw);
            return publicAiConfig(ownerId);
        }
    }

    public Map<String, Object> deleteDefaultPromptOutline(String ownerId, Map<String, Object> input) {
        String scenario = str(input == null ? null : input.get("scenario")).trim();
        if (!prompts.scenarioIds().contains(scenario)) throw new ApiException(400, "未知分析场景");
        throw new ApiException(400, "默认提示词大纲不能删除");
    }

    public Map<String, Object> restoreDefaultPromptOutline(String ownerId, Map<String, Object> input) {
        synchronized (lock(ownerId)) {
            String scenario = str(input == null ? null : input.get("scenario")).trim();
            if (!prompts.scenarioIds().contains(scenario)) throw new ApiException(400, "未知分析场景");
            Map<String, Object> raw = readRaw(ownerId);
            Map<String, Object> promptsMap = mapOf(raw.get("prompts"));
            Map<String, Object> scenarios = mapOf(promptsMap.get("scenarios"));
            Map<String, Object> entry = mapOf(scenarios.get(scenario));
            if (!entry.isEmpty()) {
                entry.remove("defaultOutlineDeleted");
                entry.remove("prompt");
                if (!entry.isEmpty()) scenarios.put(scenario, entry);
                else scenarios.remove(scenario);
                if (!scenarios.isEmpty()) promptsMap.put("scenarios", scenarios);
                else promptsMap.remove("scenarios");
            }
            raw.put("prompts", promptsMap);
            cleanupPromptsIfEmpty(raw, promptsMap);
            writeRaw(ownerId, raw);
            return publicAiConfig(ownerId);
        }
    }

    // ================= 旧接口 /api/settings/ai/prompts =================

    public Map<String, Object> saveAiPromptSettings(String ownerId, Map<String, Object> input) {
        synchronized (lock(ownerId)) {
            Map<String, Object> body = input == null ? Map.of() : input;
            Map<String, Object> current = readRaw(ownerId);
            if (truthy(body.get("reset"))) {
                current.remove("prompts");
                writeRaw(ownerId, current);
                return publicAiConfig(ownerId);
            }
            Map<String, Object> existingPrompts = mapOf(current.get("prompts"));
            Map<String, Object> inputScenarios = mapOf(body.get("scenarios"));
            for (String scenarioId : prompts.scenarioIds()) {
                Map<String, Object> inputScenario = mapOf(inputScenarios.get(scenarioId));
                Object value = inputScenario.get("prompt");
                if (value instanceof String text && !text.equals(prompts.defaultPromptFor(scenarioId))) {
                    throw new ApiException(400, "默认提示词大纲不能修改，请新建自定义大纲");
                }
                Object stored = mapOf(mapOf(existingPrompts.get("scenarios")).get(scenarioId)).get("prompt");
                if (stored instanceof String text && !text.equals(prompts.defaultPromptFor(scenarioId))) {
                    throw new ApiException(400, "默认提示词大纲不能修改，请新建自定义大纲");
                }
            }
            Map<String, Object> next = new LinkedHashMap<>();
            next.put("standards", listOfMaps(existingPrompts.get("standards")));
            next.put("scenarioDefaults", mapOf(existingPrompts.get("scenarioDefaults")));
            next.put("deletedDefaults", listValues(existingPrompts.get("deletedDefaults")));
            next.put("scenarios", new LinkedHashMap<>());
            next.put("templates", mapOf(existingPrompts.get("templates")));
            if (existingPrompts.get("globalStandards") instanceof String global && !global.isEmpty()) {
                next.put("globalStandards", global);
            }
            boolean hasTemplates = listOfMaps(next.get("templates")).stream().anyMatch(item -> !item.isEmpty());
            if (!(next.get("templates") instanceof Map<?, ?> templates) || templates.isEmpty()) hasTemplates = false;
            else {
                hasTemplates = false;
                for (Object value : templates.values()) {
                    if (value instanceof List<?> list && !list.isEmpty()) {
                        hasTemplates = true;
                        break;
                    }
                }
            }
            boolean hasStandards = !listOfMaps(next.get("standards")).isEmpty()
                    || next.get("globalStandards") != null
                    || !mapOf(next.get("scenarioDefaults")).isEmpty()
                    || !listValues(next.get("deletedDefaults")).isEmpty();
            if (!hasTemplates && !hasStandards) current.remove("prompts");
            else current.put("prompts", next);
            writeRaw(ownerId, current);
            return publicAiConfig(ownerId);
        }
    }

    public Map<String, Object> resetAiPrompts(String ownerId) {
        synchronized (lock(ownerId)) {
            Map<String, Object> current = readRaw(ownerId);
            current.remove("prompts");
            writeRaw(ownerId, current);
            return publicAiConfig(ownerId);
        }
    }

    private void cleanupPromptsIfEmpty(Map<String, Object> raw, Map<String, Object> promptsMap) {
        boolean empty = promptsMap.get("globalStandards") == null
                && mapOf(promptsMap.get("scenarios")).isEmpty()
                && promptsMap.get("templates") == null
                && listOfMaps(promptsMap.get("standards")).isEmpty()
                && mapOf(promptsMap.get("scenarioDefaults")).isEmpty()
                && listValues(promptsMap.get("deletedDefaults")).isEmpty();
        if (empty) {
            raw.remove("prompts");
        }
    }

    // ================= 测试连接 =================

    public Map<String, Object> testAiConfig(String ownerId, String configId, Map<String, Object> draftInput) {
        Map<String, Object> draft = draftInput == null ? Map.of() : draftInput;
        String savedBaseUrl = "";
        String savedModel = "";
        String savedApiKey = "";
        String key = configId == null ? "" : configId.trim();
        if (!key.isEmpty()) {
            Map<String, Object> raw = readRaw(ownerId);
            List<Map<String, Object>> configs = cleanConfigList(raw.get("configs"));
            Map<String, String> env = envConfig();
            if ("env".equals(key) && envAvailableFor(ownerId, env)) {
                savedBaseUrl = env.get("baseUrl");
                savedModel = env.get("model");
                savedApiKey = env.get("apiKey");
            } else {
                for (Map<String, Object> config : configs) {
                    if (key.equals(str(config.get("id")))) {
                        savedBaseUrl = str(config.get("baseUrl"));
                        savedModel = str(config.get("model"));
                        savedApiKey = str(config.get("apiKey"));
                        break;
                    }
                }
            }
        }
        String baseUrlRaw = draft.containsKey("baseUrl") ? str(draft.get("baseUrl")) : savedBaseUrl;
        String modelRaw = draft.containsKey("model") ? str(draft.get("model")) : savedModel;
        String apiKey = str(draft.get("apiKey")).trim();
        if (apiKey.isEmpty()) apiKey = savedApiKey;
        if (baseUrlRaw.trim().isEmpty() || modelRaw.trim().isEmpty()) {
            throw new ApiException(400, "请先填写 API 地址和模型名");
        }
        String baseUrl = cleanBaseUrl(baseUrlRaw);
        String model = modelRaw.trim();
        if (apiKey.isBlank()) throw new ApiException(400, "请填写 API Key");
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("model", model);
        payload.put("messages", List.of(Map.of("role", "user", "content", "回复 OK")));
        payload.put("max_tokens", 8);
        payload.put("temperature", 0);
        String responseText;
        int status;
        try {
            HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
            HttpRequest request = HttpRequest.newBuilder(URI.create(baseUrl + "/chat/completions"))
                    .timeout(MODEL_TIMEOUT)
                    .header("content-type", "application/json")
                    .header("authorization", "Bearer " + apiKey)
                    .POST(HttpRequest.BodyPublishers.ofString(MAPPER.writeValueAsString(payload), StandardCharsets.UTF_8))
                    .build();
            HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            status = response.statusCode();
            responseText = response.body() == null ? "" : response.body();
        } catch (java.net.http.HttpTimeoutException error) {
            throw new ApiException(504, "模型请求超时（30 秒），请检查 API 地址、网络或稍后重试");
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new ApiException(500, "模型请求被中断");
        } catch (Exception error) {
            throw new ApiException(502, "无法连接模型服务：" + sanitize(error.getMessage()));
        }
        if (status < 200 || status >= 300) {
            String detail = sanitize(responseText);
            throw new ApiException(502, "模型接口返回错误（HTTP " + status + "）" + (detail.isBlank() ? "" : "：" + detail));
        }
        Map<String, Object> body;
        try {
            body = MAPPER.readValue(responseText, MAP_TYPE);
        } catch (Exception error) {
            throw new ApiException(502, "模型返回的数据格式不正确（HTTP " + status + "）");
        }
        if (body.get("error") != null) {
            throw new ApiException(502, "模型接口返回错误：" + sanitize(String.valueOf(body.get("error"))));
        }
        if (!(body.get("choices") instanceof List<?> choices)) {
            throw new ApiException(502, "模型返回的数据格式不正确（HTTP " + status + "）");
        }
        String reply = "";
        if (!choices.isEmpty()) {
            Map<String, Object> first = mapOf(choices.get(0));
            Map<String, Object> message = mapOf(first.get("message"));
            reply = str(message.get("content"));
            if (reply.length() > 40) reply = reply.substring(0, 40);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("model", model);
        out.put("reply", reply);
        return out;
    }

    private static String sanitize(String text) {
        String cleaned = String.valueOf(text == null ? "" : text)
                .replaceAll("sk-[A-Za-z0-9_-]+", "sk-***")
                .replaceAll("(?i)Bearer\\s+[A-Za-z0-9._~+/-]+=*", "Bearer ***")
                .replaceAll("\\s+", " ")
                .trim();
        return cleaned.length() > 500 ? cleaned.substring(0, 500) : cleaned;
    }
}
