package com.cuoti.web.web;

import com.cuoti.web.security.AuthFilter;
import com.cuoti.web.service.PaperService;
import com.cuoti.web.service.PdfService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Map;

/**
 * 组卷与 PDF 导出（对应 Node server.js）：
 * GET /api/papers、POST /api/paper、DELETE /api/paper、POST /api/paper/result、POST /api/export/pdf。
 */
@RestController
public class PaperController {

    private final PaperService papers;
    private final PdfService pdf;

    public PaperController(PaperService papers, PdfService pdf) {
        this.papers = papers;
        this.pdf = pdf;
    }

    @GetMapping("/api/papers")
    public ApiResponse<Map<String, Object>> list(HttpServletRequest request) {
        return ApiResponse.ok(papers.listPapers(AuthFilter.ownerId(request)));
    }

    @PostMapping("/api/paper")
    public ApiResponse<Map<String, Object>> save(@RequestBody(required = false) Map<String, Object> body,
                                                 HttpServletRequest request) {
        return ApiResponse.ok(papers.savePaper(AuthFilter.ownerId(request), body == null ? Map.of() : body));
    }

    @DeleteMapping("/api/paper")
    public ApiResponse<Map<String, Object>> delete(@RequestParam(value = "path", required = false) String path,
                                                   HttpServletRequest request) {
        if (path == null || path.isBlank()) throw new ApiException(400, "缺少试卷路径");
        return ApiResponse.ok(papers.deletePaper(AuthFilter.ownerId(request), path));
    }

    @PostMapping("/api/paper/result")
    public ApiResponse<Map<String, Object>> recordResult(@RequestBody(required = false) Map<String, Object> body,
                                                         HttpServletRequest request) {
        Map<String, Object> input = body == null ? Map.of() : body;
        String path = input.get("path") == null ? "" : String.valueOf(input.get("path"));
        if (path.isBlank()) throw new ApiException(400, "缺少试卷路径");
        return ApiResponse.ok(papers.recordResults(AuthFilter.ownerId(request), path, input.get("results")));
    }

    /** 同步打印 PDF（旧版导出按钮使用），与 Node POST /api/export/pdf 对齐。 */
    @PostMapping("/api/export/pdf")
    public ResponseEntity<byte[]> exportPdf(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> input = body == null ? Map.of() : body;
        if (!(input.get("html") instanceof String html) || html.isEmpty()) {
            throw new ApiException(400, "缺少试卷内容");
        }
        String rawName = input.get("filename") == null || String.valueOf(input.get("filename")).isEmpty()
                ? "错题重组卷.pdf" : String.valueOf(input.get("filename"));
        String name = rawName.replaceAll("[\\\\/:*?\"<>|]", "_").replaceAll("(?i)\\.pdf$", "");
        byte[] bytes;
        try {
            bytes = pdf.printPdf(html);
        } catch (IllegalStateException error) {
            throw new ApiException(500, error.getMessage());
        }
        String encoded = encodeURIComponent(name);
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_PDF)
                .header("Content-Disposition", "attachment; filename=\"" + encoded
                        + ".pdf\"; filename*=UTF-8''" + encoded + ".pdf")
                .header("Cache-Control", "no-store")
                .body(bytes);
    }

    private static String encodeURIComponent(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20");
    }
}
