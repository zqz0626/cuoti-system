package com.cuoti.web.web;

import com.cuoti.web.security.AuthFilter;
import com.cuoti.web.service.BsonValues;
import com.cuoti.web.service.DataExportService;
import com.cuoti.web.service.TransferImportService;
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
 * - POST /api/data/import/preview|confirm、POST /api/data/import：导入预览/确认/直接还原
 * - POST /api/data/transfer：超级管理员把数据直接复制给另一个已启用账号
 * 尚未迁移：按题目导出、自定义字段/匿名选项。
 */
@RestController
public class DataExportController {

    private final DataExportService exports;
    private final TransferService transfer;
    private final TransferImportService imports;

    public DataExportController(DataExportService exports, TransferService transfer, TransferImportService imports) {
        this.exports = exports;
        this.transfer = transfer;
        this.imports = imports;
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

    @PostMapping("/api/data/import/preview")
    public ApiResponse<Map<String, Object>> importPreview(@RequestBody(required = false) byte[] body,
                                                          HttpServletRequest request) {
        byte[] buffer = body == null ? new byte[0] : body;
        if (buffer.length == 0) throw new ApiException(400, "请选择要导入的数据包");
        String ownerId = AuthFilter.ownerId(request);
        try {
            Map<String, Object> preview = imports.previewImportPackage(buffer);
            String token = imports.savePendingImport(ownerId, buffer);
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("token", token);
            data.putAll(preview);
            return ApiResponse.ok(data);
        } catch (ApiException error) {
            throw error;
        } catch (Exception error) {
            throw new ApiException(400, errorMessage(error, "读取数据包失败"));
        }
    }

    @PostMapping("/api/data/import/confirm")
    public ApiResponse<Map<String, Object>> importConfirm(@RequestBody(required = false) Map<String, Object> body,
                                                          HttpServletRequest request) {
        Map<String, Object> payload = body == null ? new LinkedHashMap<>() : body;
        String ownerId = AuthFilter.ownerId(request);
        String token = payload.get("token") == null ? "" : String.valueOf(payload.get("token")).trim();
        byte[] pending = imports.getPendingImport(ownerId, token);
        if (pending == null) throw new ApiException(400, "导入预览已过期，请重新选择文件");
        String fileName = payload.get("fileName") == null ? "" : String.valueOf(payload.get("fileName"));
        try {
            Map<String, Object> result = imports.importExportPackage(ownerId, pending, currentUser(request),
                    payload.get("selection"), fileName);
            imports.removePendingImport(token);
            return ApiResponse.ok(result);
        } catch (ApiException error) {
            throw error;
        } catch (Exception error) {
            throw new ApiException(400, errorMessage(error, "导入失败"));
        }
    }

    @PostMapping("/api/data/import")
    public ApiResponse<Map<String, Object>> importDirect(@RequestBody(required = false) byte[] body,
                                                         HttpServletRequest request) {
        byte[] buffer = body == null ? new byte[0] : body;
        if (buffer.length == 0) throw new ApiException(400, "请选择要导入的数据包");
        try {
            return ApiResponse.ok(imports.importExportPackage(AuthFilter.ownerId(request), buffer,
                    currentUser(request), null, ""));
        } catch (ApiException error) {
            throw error;
        } catch (Exception error) {
            throw new ApiException(400, errorMessage(error, "导入失败"));
        }
    }

    @PostMapping("/api/data/transfer")
    public ApiResponse<Map<String, Object>> transferDirect(@RequestBody(required = false) Map<String, Object> body,
                                                           HttpServletRequest request) {
        Map<String, Object> current = currentUser(request);
        Object role = current == null ? null : current.get("role");
        if (current == null || !"super_admin".equals(role)) {
            throw new ApiException(403, "只有超级管理员可以直接把数据复制给账号");
        }
        Map<String, Object> payload = body == null ? new LinkedHashMap<>() : body;
        String targetUserId = payload.get("targetUserId") == null ? "" : String.valueOf(payload.get("targetUserId"));
        String ownerId = Values.truthy(current.get("id")) ? String.valueOf(current.get("id"))
                : AuthFilter.ownerId(request);
        try {
            return ApiResponse.ok(imports.transferToAccount(ownerId, payload, targetUserId, current));
        } catch (ApiException error) {
            throw error;
        } catch (IllegalArgumentException error) {
            throw new ApiException(400, error.getMessage());
        } catch (Exception error) {
            throw new ApiException(400, errorMessage(error, "复制失败"));
        }
    }

    private static String errorMessage(Exception error, String fallback) {
        String message = error.getMessage();
        return message == null || message.isBlank() ? fallback : message;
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
