package com.cuoti.web.web;

import com.cuoti.web.security.AuthFilter;
import com.cuoti.web.service.JobQueueService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;

/**
 * 后台任务接口（与 Node server.js 的 /api/jobs 路由一一对应）：
 * GET /api/jobs、POST /api/jobs、GET /api/jobs/{id}、GET /api/jobs/{id}/download、
 * POST /api/jobs/{id}/cancel、POST /api/jobs/{id}/retry。
 *
 * 创建任务返回 202；错误响应与 Node 保持相同的状态码与中文文案。
 * 数据导出任务在本轮 Java 版本只支持按学生导出默认完整字段（详见 DataExportService 注释）。
 */
@RestController
public class JobsController {

    private static final long MAX_HTML_BYTES = 12L * 1024 * 1024;
    private static final List<String> EXPORT_FLAG_KEYS = List.of(
            "includeStudentCards", "includeStudentProfiles", "expandLinkedSimilar", "includeStudentRelated",
            "includeStudentPapers", "includeStudentReports", "includeStudentDocuments", "includeStudentImportedFiles");

    private final JobQueueService queue;

    public JobsController(JobQueueService queue) {
        this.queue = queue;
    }

    private void requireQueue() {
        if (!queue.ready()) throw new ApiException(503, "后台任务队列未就绪");
    }

    private static String owner(HttpServletRequest request) {
        return AuthFilter.ownerId(request);
    }

    @GetMapping("/api/jobs")
    public ApiResponse<Map<String, Object>> list(
            @RequestParam(value = "limit", required = false) String limitRaw,
            HttpServletRequest request) {
        requireQueue();
        int limit = 20;
        if (limitRaw != null && !limitRaw.isBlank()) {
            try {
                limit = Integer.parseInt(limitRaw.trim());
            } catch (NumberFormatException ignored) {
                limit = 20;
            }
            if (limit == 0) limit = 20; // 与 Node 的 Number(limit) || 20 一致
        }
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("jobs", queue.listJobs(owner(request), limit));
        return ApiResponse.ok(data);
    }

    @PostMapping("/api/jobs")
    public ResponseEntity<ApiResponse<Map<String, Object>>> create(
            @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        requireQueue();
        Map<String, Object> input = body == null ? new LinkedHashMap<>() : body;
        String type = Bson(input.get("type")).trim();
        Object rawPayload = input.get("payload");
        Map<String, Object> payload;

        if ("pdf".equals(type)) {
            if (!(rawPayload instanceof Map<?, ?> raw)) throw new ApiException(400, "PDF 任务缺少 payload");
            String html = raw.get("html") instanceof String text ? text : "";
            if (html.trim().isEmpty()) throw new ApiException(400, "PDF 任务缺少 HTML 内容");
            if (html.getBytes(StandardCharsets.UTF_8).length > MAX_HTML_BYTES) {
                throw new ApiException(413, "PDF HTML 内容过大");
            }
            String filename = Bson(raw.get("filename"));
            if (filename.isEmpty()) filename = "export.pdf";
            if (filename.length() > 160) filename = filename.substring(0, 160);
            payload = new LinkedHashMap<>();
            payload.put("html", html);
            payload.put("filename", filename);
        } else if ("data-export".equals(type)) {
            if (!(rawPayload instanceof Map<?, ?> raw)) throw new ApiException(400, "导出任务缺少 selection");
            List<String> studentIds = stringArray(raw.get("studentIds"));
            List<String> cardIds = stringArray(raw.get("cardIds"));
            List<String> paperIds = stringArray(raw.get("paperIds"));
            List<String> reportIds = stringArray(raw.get("reportIds"));
            if (studentIds.isEmpty() && cardIds.isEmpty() && paperIds.isEmpty() && reportIds.isEmpty()) {
                throw new ApiException(400, "请至少选择一名学生、一道错题、一份组卷或一份报告");
            }
            // Java 版当前范围：仅按学生导出默认完整字段；其他选择方式在提交时明确拒绝
            if (!cardIds.isEmpty() || !paperIds.isEmpty() || !reportIds.isEmpty()) {
                throw new ApiException(400, "Java 版数据导出任务目前只支持按学生导出，请只选择学生");
            }
            if (raw.get("fields") instanceof List<?>) {
                throw new ApiException(400, "Java 版数据导出任务暂不支持自定义导出字段，请使用默认完整字段");
            }
            Object privacy = raw.get("privacy");
            if (privacy instanceof Map<?, ?> privacyMap) {
                for (Object value : privacyMap.values()) {
                    if (Boolean.TRUE.equals(value)) {
                        throw new ApiException(400, "Java 版数据导出任务暂不支持匿名或隐藏字段导出，请使用默认完整导出");
                    }
                }
            } else {
                privacy = null;
            }
            payload = new LinkedHashMap<>();
            payload.put("studentIds", studentIds);
            payload.put("cardIds", cardIds);
            payload.put("paperIds", paperIds);
            payload.put("reportIds", reportIds);
            payload.put("fields", raw.get("fields"));
            payload.put("privacy", privacy);
            // 只有显式提供的开关才写入；未提供表示使用 Node 的默认值（均为包含）
            for (String key : EXPORT_FLAG_KEYS) {
                if (raw.containsKey(key) && raw.get(key) != null) payload.put(key, raw.get(key));
            }
        } else {
            throw new ApiException(400, "不支持的后台任务类型");
        }

        Map<String, Object> meta = new LinkedHashMap<>();
        Map<String, Object> sourceAccount = new LinkedHashMap<>();
        Map<String, Object> current = currentUser(request);
        sourceAccount.put("accountId", current == null ? null : current.get("accountId"));
        sourceAccount.put("displayName", current == null ? "" : Bson(current.get("displayName")));
        meta.put("sourceAccount", sourceAccount);
        Map<String, Object> job = queue.enqueue(owner(request), type, payload, meta);
        return ResponseEntity.status(202).body(ApiResponse.ok(job));
    }

    @GetMapping("/api/jobs/{id}")
    public ApiResponse<Map<String, Object>> get(@PathVariable String id, HttpServletRequest request) {
        requireQueue();
        Map<String, Object> job = queue.getJob(owner(request), id);
        if (job == null) throw new ApiException(404, "找不到这个后台任务");
        return ApiResponse.ok(job);
    }

    @GetMapping("/api/jobs/{id}/download")
    public void download(@PathVariable String id, HttpServletRequest request, HttpServletResponse response) throws IOException {
        requireQueue();
        String ownerId = owner(request);
        Map<String, Object> job = queue.getJob(ownerId, id);
        if (job == null) throw new ApiException(404, "找不到这个后台任务");
        if (!"succeeded".equals(String.valueOf(job.get("status")))) {
            throw new ApiException(409, "后台任务尚未完成");
        }
        JobQueueService.Download download = queue.getDownload(ownerId, id);
        if (download == null) throw new ApiException(404, "任务结果文件不存在或已过期");
        try (var stream = download.stream()) {
            response.setStatus(200);
            response.setContentType(download.contentType());
            response.setContentLengthLong(download.size());
            response.setHeader("content-disposition",
                    "attachment; filename=\"download\"; filename*=UTF-8''" + encodeURIComponent(download.filename()));
            response.setHeader("cache-control", "no-store");
            var out = response.getOutputStream();
            byte[] buffer = new byte[64 * 1024];
            int read;
            while ((read = stream.read(buffer)) >= 0) {
                if (read > 0) out.write(buffer, 0, read);
            }
            out.flush();
        }
    }

    @PostMapping("/api/jobs/{id}/cancel")
    public ApiResponse<Map<String, Object>> cancel(@PathVariable String id, HttpServletRequest request) {
        requireQueue();
        Map<String, Object> job = queue.cancelJob(owner(request), id);
        if (job == null) throw new ApiException(409, "只有排队中的任务可以取消");
        return ApiResponse.ok(job);
    }

    @PostMapping("/api/jobs/{id}/retry")
    public ApiResponse<Map<String, Object>> retry(@PathVariable String id, HttpServletRequest request) {
        requireQueue();
        Map<String, Object> job = queue.retryJob(owner(request), id);
        if (job == null) throw new ApiException(409, "只有失败或已取消的任务可以重试");
        return ApiResponse.ok(job);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> currentUser(HttpServletRequest request) {
        Object user = request.getAttribute(AuthFilter.ATTR_USER);
        return user instanceof Map<?, ?> map ? (Map<String, Object>) map : null;
    }

    private static String Bson(Object value) {
        return value == null ? "" : String.valueOf(value);
    }

    private static List<String> stringArray(Object value) {
        LinkedHashSet<String> out = new LinkedHashSet<>();
        if (value instanceof List<?> list) {
            for (Object item : list) {
                String text = item == null ? "" : String.valueOf(item).trim();
                if (!text.isEmpty()) out.add(text);
            }
        }
        return new ArrayList<>(out);
    }

    /** 与 Node encodeURIComponent 对文件名的处理对齐（空格编码为 %20，而不是 +）。 */
    private static String encodeURIComponent(String value) {
        return URLEncoder.encode(value == null ? "" : value, StandardCharsets.UTF_8).replace("+", "%20");
    }
}
