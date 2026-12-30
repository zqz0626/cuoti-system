package com.cuoti.web.web;

import com.cuoti.web.security.AuthFilter;
import com.cuoti.web.service.DataExportService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/**
 * 数据导出配套接口。目前迁移了 Vue 后台任务页需要的目录接口：
 * GET /api/data/export/catalog（Node server.js 中对应 exportCatalog）。
 * 数据导出/导入的其余旧接口（/api/data/export、/api/data/import 等）仍由 Node 后端提供。
 */
@RestController
public class DataExportController {

    private final DataExportService exports;

    public DataExportController(DataExportService exports) {
        this.exports = exports;
    }

    @GetMapping("/api/data/export/catalog")
    public ApiResponse<Map<String, Object>> catalog(HttpServletRequest request) {
        return ApiResponse.ok(exports.exportCatalog(AuthFilter.ownerId(request)));
    }
}
