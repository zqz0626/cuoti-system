package com.cuoti.web.web;

import com.cuoti.web.config.MongoService;
import com.cuoti.web.security.AuthFilter;
import com.cuoti.web.service.AiConfigService;
import com.cuoti.web.service.AnalysisPrompts;
import com.cuoti.web.service.AnalysisService;
import com.cuoti.web.service.AnalyzeService;
import com.cuoti.web.service.ReportService;
import com.cuoti.web.service.SimilarService;
import com.cuoti.web.service.Values;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * AI 分析、录入草稿与同类型题接口（对应 Node server.js）：
 * GET /api/analysis/scenarios、POST /api/analysis、POST /api/analyze、
 * POST /api/similar/find、POST /api/similar/save、POST /api/similar/analyze。
 * 注意：POST /api/analysis 与 Node 一样返回扁平结构 {ok, scenario, mode, model, data}，不包 data 字段。
 */
@RestController
public class AiController {

    private final AnalysisService analysis;
    private final AnalyzeService analyze;
    private final SimilarService similar;
    private final AiConfigService aiConfig;
    private final AnalysisPrompts analysisPrompts;
    private final ReportService reports;
    private final MongoService mongo;

    public AiController(AnalysisService analysis, AnalyzeService analyze, SimilarService similar,
                        AiConfigService aiConfig, AnalysisPrompts analysisPrompts,
                        ReportService reports, MongoService mongo) {
        this.analysis = analysis;
        this.analyze = analyze;
        this.similar = similar;
        this.aiConfig = aiConfig;
        this.analysisPrompts = analysisPrompts;
        this.reports = reports;
        this.mongo = mongo;
    }

    @GetMapping("/api/analysis/scenarios")
    public ApiResponse<Map<String, Object>> scenarios(HttpServletRequest request) {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("scenarios", analysisPrompts.listScenarios(aiConfig.promptSettings(AuthFilter.ownerId(request))));
        return ApiResponse.ok(data);
    }

    @PostMapping("/api/analysis")
    public Map<String, Object> run(@RequestBody(required = false) Map<String, Object> body,
                                   HttpServletRequest request) {
        Map<String, Object> input = body == null ? new LinkedHashMap<>() : body;
        String ownerId = AuthFilter.ownerId(request);
        if (!Values.truthy(input.get("scenario"))) {
            throw new ApiException(400, "缺少分析场景 scenario");
        }
        Object data = input.get("data");
        String student = Values.text(input.get("student"));
        if (data == null && !student.isBlank() && mongo.configured()) {
            data = reports.studentReport(ownerId, student, Values.text(input.get("week")));
        }
        Map<String, Object> analysisInput = new LinkedHashMap<>();
        analysisInput.put("scenario", input.get("scenario"));
        analysisInput.put("student", Values.text(input.get("student")));
        analysisInput.put("grade", Values.truthy(input.get("grade")) ? input.get("grade")
                : (data instanceof Map<?, ?> map && Values.truthy(map.get("grade")) ? map.get("grade") : ""));
        analysisInput.put("question", Values.text(input.get("question")));
        analysisInput.put("answer", Values.text(input.get("answer")));
        analysisInput.put("correctAnswer", Values.text(input.get("correctAnswer")));
        analysisInput.put("point", Values.text(input.get("point")));
        analysisInput.put("cause", Values.text(input.get("cause")));
        analysisInput.put("note", Values.text(input.get("note")));
        analysisInput.put("start", Values.text(input.get("start")));
        analysisInput.put("end", Values.text(input.get("end")));
        analysisInput.put("count", Values.truthy(input.get("count")) ? input.get("count") : 3);
        analysisInput.put("images", input.get("images") == null ? List.of() : input.get("images"));
        analysisInput.put("promptOverride", Values.text(input.get("promptOverride")));
        analysisInput.put("standardId", Values.text(input.get("standardId")));
        analysisInput.put("configId", Values.text(input.get("configId")));
        analysisInput.put("data", data);
        return analysis.runAnalysis(ownerId, analysisInput);
    }

    /** 录入页草稿分析：{ok:true, data}；AI 不可用且题面有文字时返回本地规则草稿（带 aiError）。 */
    @PostMapping("/api/analyze")
    public Map<String, Object> analyzeDraft(@RequestBody(required = false) Map<String, Object> body,
                                            HttpServletRequest request) {
        Map<String, Object> input = body == null ? new LinkedHashMap<>() : body;
        boolean hasQuestion = input.get("question") instanceof String text && !text.isEmpty();
        if (!hasQuestion && !Values.truthy(input.get("image"))) {
            throw new ApiException(400, "缺少原题或图片");
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("data", analyze.analyzeDraft(AuthFilter.ownerId(request), input));
        return out;
    }

    @PostMapping("/api/similar/find")
    public ApiResponse<Map<String, Object>> similarFind(@RequestBody(required = false) Map<String, Object> body,
                                                        HttpServletRequest request) {
        return ApiResponse.ok(similar.find(AuthFilter.ownerId(request), body == null ? Map.of() : body));
    }

    @PostMapping("/api/similar/save")
    public ApiResponse<Map<String, Object>> similarSave(@RequestBody(required = false) Map<String, Object> body,
                                                        HttpServletRequest request) {
        return ApiResponse.ok(similar.save(AuthFilter.ownerId(request), body == null ? Map.of() : body));
    }

    @PostMapping("/api/similar/analyze")
    public ApiResponse<Map<String, Object>> similarAnalyze(@RequestBody(required = false) Map<String, Object> body,
                                                           HttpServletRequest request) {
        return ApiResponse.ok(similar.analyze(AuthFilter.ownerId(request), body == null ? Map.of() : body));
    }
}
