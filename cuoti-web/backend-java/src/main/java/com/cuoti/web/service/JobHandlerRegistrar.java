package com.cuoti.web.service;

import jakarta.annotation.PostConstruct;
import org.bson.Document;
import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 注册内置后台任务处理器（与 Node server.js 启动时 registerHandler('pdf'|'data-export') 对应）：
 * <ul>
 *   <li>{@code pdf}：payload { html, filename } → 用无头 Edge/Chrome 渲染为 PDF；</li>
 *   <li>{@code data-export}：payload { studentIds, cardIds, paperIds, reportIds, fields, privacy, ...开关 } →
 *       生成 cuoti-export v2 ZIP（与同步导出共用 buildExportPackage 全量选项），并写入导出历史。</li>
 * </ul>
 * 在 Bean 初始化阶段注册即可；队列在 ApplicationReadyEvent 之后才开始领取任务。
 */
@Component
public class JobHandlerRegistrar {

    private final JobQueueService queue;
    private final PdfService pdf;
    private final DataExportService exports;

    public JobHandlerRegistrar(JobQueueService queue, PdfService pdf, DataExportService exports) {
        this.queue = queue;
        this.pdf = pdf;
        this.exports = exports;
    }

    @PostConstruct
    public void register() {
        queue.registerHandler("pdf", context -> {
            Document payload = context.payload();
            String html = BsonValues.text(payload.get("html"));
            if (html.trim().isEmpty()) throw new IllegalStateException("PDF 任务缺少 HTML 内容");
            context.reportProgress(10);
            byte[] bytes = pdf.printPdf(html);
            context.reportProgress(95);
            String filename = BsonValues.text(payload.get("filename"));
            if (filename.isEmpty()) filename = "export.pdf";
            return new JobOutput(bytes, filename, "application/pdf", null);
        });

        queue.registerHandler("data-export", context -> {
            context.reportProgress(5);
            Document meta = context.meta();
            Map<String, Object> sourceAccount = new LinkedHashMap<>();
            if (meta.get("sourceAccount") instanceof Map<?, ?> raw) {
                for (Map.Entry<?, ?> entry : raw.entrySet()) {
                    sourceAccount.put(String.valueOf(entry.getKey()), entry.getValue());
                }
            }
            DataExportService.ExportResult result = exports.buildExportPackage(context.ownerId(), context.payload(), sourceAccount);
            context.reportProgress(90);
            Object accountId = sourceAccount.get("accountId");
            String filename = "cuoti-export-" + (accountId == null ? context.ownerId() : String.valueOf(accountId))
                    + "-" + LocalDate.now() + ".zip";
            exports.recordExportHistory(context.ownerId(), result.manifest(), filename);
            Map<String, Object> metaOut = new LinkedHashMap<>();
            metaOut.put("exportId", result.manifest().get("exportId"));
            metaOut.put("counts", result.manifest().get("counts"));
            return new JobOutput(result.buffer(), filename, "application/zip", metaOut);
        });
    }
}
