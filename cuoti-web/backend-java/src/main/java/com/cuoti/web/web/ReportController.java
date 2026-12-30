package com.cuoti.web.web;

import com.cuoti.web.security.AuthFilter;
import com.cuoti.web.service.ReportService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/**
 * 学习报告、文档与周报/画像汇总（对应 Node server.js）：
 * GET/POST/DELETE /api/reports/saved、GET /api/reports/weekly、GET /api/reports/profile、GET /api/documents。
 */
@RestController
public class ReportController {

    private final ReportService reports;

    public ReportController(ReportService reports) {
        this.reports = reports;
    }

    @GetMapping("/api/reports/saved")
    public ApiResponse<List<Map<String, Object>>> listReports(HttpServletRequest request) {
        return ApiResponse.ok(reports.listSavedReports(AuthFilter.ownerId(request)));
    }

    @PostMapping("/api/reports/saved")
    public ApiResponse<Map<String, Object>> saveReport(@RequestBody(required = false) Map<String, Object> body,
                                                       HttpServletRequest request) {
        return ApiResponse.ok(reports.saveReport(AuthFilter.ownerId(request), body == null ? Map.of() : body));
    }

    @DeleteMapping("/api/reports/saved")
    public ApiResponse<Map<String, Object>> deleteReport(@RequestParam(value = "id", required = false) String id,
                                                         HttpServletRequest request) {
        if (id == null || id.isBlank()) throw new ApiException(400, "缺少报告编号");
        return ApiResponse.ok(reports.deleteSavedReport(AuthFilter.ownerId(request), id));
    }

    @GetMapping("/api/reports/weekly")
    public ApiResponse<Map<String, Object>> weekly(@RequestParam(value = "student", required = false) String student,
                                                   @RequestParam(value = "week", required = false) String week,
                                                   HttpServletRequest request) {
        if (student == null || student.isBlank()) throw new ApiException(400, "缺少学生");
        return ApiResponse.ok(reports.studentReport(AuthFilter.ownerId(request), student, week));
    }

    @GetMapping("/api/reports/profile")
    public ApiResponse<Map<String, Object>> profile(@RequestParam(value = "student", required = false) String student,
                                                    HttpServletRequest request) {
        if (student == null || student.isBlank()) throw new ApiException(400, "缺少学生");
        return ApiResponse.ok(reports.studentReport(AuthFilter.ownerId(request), student, ""));
    }

    @GetMapping("/api/documents")
    public ApiResponse<List<Map<String, Object>>> documents(
            @RequestParam(value = "student", required = false) String student,
            @RequestParam(value = "type", required = false) String type,
            @RequestParam(value = "content", required = false) String content,
            HttpServletRequest request) {
        return ApiResponse.ok(reports.listDocuments(AuthFilter.ownerId(request),
                student == null ? "" : student, type == null ? "" : type, "1".equals(content)));
    }
}
