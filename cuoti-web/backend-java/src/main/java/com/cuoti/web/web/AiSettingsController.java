package com.cuoti.web.web;

import com.cuoti.web.security.AuthFilter;
import com.cuoti.web.service.AiConfigService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/**
 * AI 设置接口（与 Node server.js /api/settings/ai* 路由一一对应）。
 * 所有路由都在 AuthFilter 之后（未登录会被拦截，未启用账号时 owner=local）。
 */
@RestController
public class AiSettingsController {

    private final AiConfigService ai;

    public AiSettingsController(AiConfigService ai) {
        this.ai = ai;
    }

    private static String owner(HttpServletRequest request) {
        return AuthFilter.ownerId(request);
    }

    @GetMapping("/api/settings/ai")
    public ApiResponse<Map<String, Object>> get(HttpServletRequest request) {
        return ApiResponse.ok(ai.publicAiConfig(owner(request)));
    }

    @PostMapping("/api/settings/ai")
    public ApiResponse<Map<String, Object>> save(@RequestBody(required = false) Map<String, Object> body,
                                                 HttpServletRequest request) {
        return ApiResponse.ok(ai.saveAiConfig(owner(request), body));
    }

    @PostMapping("/api/settings/ai/activate")
    public ApiResponse<Map<String, Object>> activate(@RequestBody(required = false) Map<String, Object> body,
                                                     HttpServletRequest request) {
        return ApiResponse.ok(ai.activateAiConfig(owner(request), body == null ? "" : String.valueOf(body.get("id"))));
    }

    @PostMapping("/api/settings/ai/delete")
    public ApiResponse<Map<String, Object>> delete(@RequestBody(required = false) Map<String, Object> body,
                                                   HttpServletRequest request) {
        return ApiResponse.ok(ai.deleteAiConfig(owner(request), body == null ? "" : String.valueOf(body.get("id"))));
    }

    @PostMapping("/api/settings/ai/prompts")
    public ApiResponse<Map<String, Object>> prompts(@RequestBody(required = false) Map<String, Object> body,
                                                    HttpServletRequest request) {
        Map<String, Object> input = body == null ? Map.of() : body;
        boolean reset = Boolean.TRUE.equals(input.get("reset")) || "true".equalsIgnoreCase(String.valueOf(input.get("reset")));
        return ApiResponse.ok(reset ? ai.resetAiPrompts(owner(request)) : ai.saveAiPromptSettings(owner(request), input));
    }

    @PostMapping("/api/settings/ai/standards")
    public ApiResponse<Map<String, Object>> standards(@RequestBody(required = false) Map<String, Object> body,
                                                      HttpServletRequest request) {
        return ApiResponse.ok(ai.saveAiPromptStandard(owner(request), body));
    }

    @PostMapping("/api/settings/ai/standards/restore-defaults")
    public ApiResponse<Map<String, Object>> restoreStandards(HttpServletRequest request) {
        return ApiResponse.ok(ai.restoreDefaultStandards(owner(request)));
    }

    @PostMapping("/api/settings/ai/scenario-default")
    public ApiResponse<Map<String, Object>> scenarioDefault(@RequestBody(required = false) Map<String, Object> body,
                                                             HttpServletRequest request) {
        return ApiResponse.ok(ai.setScenarioDefaultStandard(owner(request), body));
    }

    @PostMapping("/api/settings/ai/outlines/default/delete")
    public ApiResponse<Map<String, Object>> deleteDefaultOutline(@RequestBody(required = false) Map<String, Object> body,
                                                                 HttpServletRequest request) {
        return ApiResponse.ok(ai.deleteDefaultPromptOutline(owner(request), body));
    }

    @PostMapping("/api/settings/ai/outlines/default/restore")
    public ApiResponse<Map<String, Object>> restoreDefaultOutline(@RequestBody(required = false) Map<String, Object> body,
                                                                  HttpServletRequest request) {
        return ApiResponse.ok(ai.restoreDefaultPromptOutline(owner(request), body));
    }

    @PostMapping("/api/settings/ai/templates")
    public ApiResponse<Map<String, Object>> templates(@RequestBody(required = false) Map<String, Object> body,
                                                      HttpServletRequest request) {
        Map<String, Object> input = body == null ? Map.of() : body;
        boolean delete = Boolean.TRUE.equals(input.get("delete")) || "true".equalsIgnoreCase(String.valueOf(input.get("delete")));
        return ApiResponse.ok(delete ? ai.deleteAiPromptTemplate(owner(request), input)
                : ai.saveAiPromptTemplate(owner(request), input));
    }

    @PostMapping("/api/settings/ai/test")
    public ApiResponse<Map<String, Object>> test(@RequestBody(required = false) Map<String, Object> body,
                                                 HttpServletRequest request) {
        Map<String, Object> input = body == null ? Map.of() : body;
        String configId = input.get("configId") == null ? "" : String.valueOf(input.get("configId"));
        return ApiResponse.ok(ai.testAiConfig(owner(request), configId, input));
    }
}
