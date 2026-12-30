package com.cuoti.web.web;

import com.cuoti.web.security.AuthFilter;
import com.cuoti.web.service.BsonValues;
import com.cuoti.web.service.DataExportService;
import com.cuoti.web.service.TransferService;
import com.cuoti.web.service.Values;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;

/**
 * 旧版数据导出页配套接口（Node server.js / lib/data-transfer.js 的 Java 迁移）：
 * - GET  /api/data/export/catalog（后台任务页 + 旧版导出页目录）
 * - GET  /api/data/export/history、GET /api/data/import/history
 * - POST /api/data/export：按学生导出完整资料包（默认完整字段）；或只选组卷/报告导出 PDF-only 包
 * - POST /api/data/export/profiles：学生画像分析导出包
 * - GET  /api/imported-files/{id}：下载导入的 PDF
 * 尚未迁移：按题目导出、自定义字段/匿名选项、导入预览/确认/还原（POST /api/data/import*）、/api/data/transfer。
 */
@RestController
public class DataExportController {

    private final DataExportService exports;
    private final TransferService transfer;

    public DataExportController(DataExportService exports, TransferService transfer) {
        this.exports = exports;
        this.transfer = transfer;
    }

    @GetMapping("/api/data/export/catalog")
    public ApiResponse<Map<String, Object>> catalog(HttpServletRequest request) {
        return ApiResponse.ok(exports.exportCatalog(AuthFilter.ownerId(request)));
    }

    @GetMapping("/api/data/export/history")
    public ApiResponse<Map<String, Object>> exportHistory(HttpServletRequest request) {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("exports", transfer.listExportHistory(AuthFilter.ownerId(request)));
        return ApiResponse.ok(data);
    }

    @GetMapping("/api/data/import/history")
    public ApiResponse<Map<String, Object>> importHistory(HttpServletRequest request) {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("imports", transfer.listImportHistory(AuthFilter.ownerId(request)));
        return ApiResponse.ok(data);
    }

    @PostMapping("/api/data/export")
    public ResponseEntity<byte[]> export(@RequestBody(required = false) Map<String, Object> body,
                                         HttpServletRequest request) {
        Map<String, Object> payload = body == null ? new LinkedHashMap<>() : body;
        String ownerId = AuthFilter.ownerId(request);
        Map<String, Object> current = currentUser(request);
        Map<String, Object> sourceAccount = current == null ? new LinkedHashMap<>() : current;
        List<String> studentIds = stringArray(payload.get("studentIds"));
        List<String> cardIds = stringArray(payload.get("cardIds"));
        List<String> paperIds = stringArray(payload.get("paperIds"));
        List<String> reportIds = stringArray(payload.get("reportIds"));
        if (studentIds.isEmpty() && cardIds.isEmpty() && paperIds.isEmpty() && reportIds.isEmpty()) {
            throw new ApiException(400, "请至少选择一名学生、一道错题、一份组卷或一份报告");
        }
        if (!cardIds.isEmpty()) {
            throw new ApiException(400, "Java 版同步导出暂不支持按题目导出，请改用按学生导出或后台任务");
        }
        if (payload.get("fields") instanceof List<?>) {
            throw new ApiException(400, "Java 版同步导出暂不支持自定义导出字段，请使用默认完整字段");
        }
        if (payload.get("privacy") instanceof Map<?, ?> privacy) {
            for (Object value : privacy.values()) {
                if (Boolean.TRUE.equals(value)) {
                    throw new ApiException(400, "Java 版同步导出暂不支持匿名或隐藏字段，请使用默认完整导出");
                }
            }
        }
        DataExportService.ExportResult result;
        try {
            if (!studentIds.isEmpty()) {
                if (!paperIds.isEmpty() || !reportIds.isEmpty()) {
                    throw new ApiException(400, "Java 版同步导出暂不支持同时按学生与其他范围混合选择");
                }
                result = exports.buildExportPackage(ownerId, BsonValues.toDocument(payload), sourceAccount);
            } else {
                result = transfer.buildPdfOnlyPackage(ownerId, paperIds, reportIds, sourceAccount);
            }
        } catch (ApiException error) {
            throw error;
        } catch (IllegalArgumentException error) {
            throw new ApiException(400, error.getMessage());
        }
        String filename = "cuoti-export-" + accountTag(current, ownerId) + "-" + LocalDate.now() + ".zip";
        exports.recordExportHistory(ownerId, result.manifest(), filename);
        return zipResponse(result.buffer(), filename);
    }

    @PostMapping("/api/data/export/profiles")
    public ResponseEntity<byte[]> exportProfiles(@RequestBody(required = false) Map<String, Object> body,
                                                 HttpServletRequest request) {
        Map<String, Object> payload = body == null ? new LinkedHashMap<>() : body;
        String ownerId = AuthFilter.ownerId(request);
        Map<String, Object> current = currentUser(request);
        Map<String, Object> sourceAccount = current == null ? new LinkedHashMap<>() : current;
        DataExportService.ExportResult result;
        try {
            result = transfer.buildProfileExportPackage(ownerId, stringArray(payload.get("profileIds")), sourceAccount);
        } catch (IllegalArgumentException error) {
            throw new ApiException(400, error.getMessage());
        }
        String filename = "cuoti-profiles-" + accountTag(current, ownerId) + "-" + LocalDate.now() + ".zip";
        exports.recordExportHistory(ownerId, result.manifest(), filename);
        return zipResponse(result.buffer(), filename);
    }

    @GetMapping("/api/imported-files/{id}")
    public ResponseEntity<byte[]> importedFile(@PathVariable String id, HttpServletRequest request) {
        TransferService.ImportedFile file = transfer.importedFile(AuthFilter.ownerId(request), id);
        if (file == null) throw new ApiException(404, "文件不存在");
        String encoded = URLEncoder.encode(file.name(), StandardCharsets.UTF_8).replace("+", "%20");
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_PDF)
                .header("Content-Disposition", "inline; filename=\"imported.pdf\"; filename*=UTF-8''" + encoded)
                .header("Cache-Control", "no-store")
                .body(file.bytes());
    }

    private static ResponseEntity<byte[]> zipResponse(byte[] bytes, String filename) {
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType("application/zip"))
                .header("Content-Disposition", "attachment; filename=\"" + filename + "\"")
                .header("Content-Length", String.valueOf(bytes.length))
                .header("Cache-Control", "no-store")
                .body(bytes);
    }

    private static String accountTag(Map<String, Object> current, String ownerId) {
        if (current == null) return ownerId;
        Object accountId = current.get("accountId");
        if (Values.truthy(accountId)) return String.valueOf(accountId);
        Object id = current.get("id");
        return Values.truthy(id) ? String.valueOf(id) : ownerId;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> currentUser(HttpServletRequest request) {
        Object user = request.getAttribute(AuthFilter.ATTR_USER);
        return user instanceof Map<?, ?> map ? (Map<String, Object>) map : null;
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
}
