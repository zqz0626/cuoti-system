package com.cuoti.web.service;

import com.cuoti.web.config.MongoService;
import org.bson.Document;

import java.util.function.IntConsumer;

/**
 * 任务执行上下文：处理器通过它读取任务文档、Mongo 访问入口，并上报 0-100 的进度。
 */
public record JobContext(Document job, MongoService mongo, IntConsumer progress) {

    public String jobId() {
        return BsonValues.idString(job.get("_id"));
    }

    public String ownerId() {
        return BsonValues.text(job.get("ownerId"));
    }

    public String type() {
        return BsonValues.text(job.get("type"));
    }

    /** 任务参数（Mongo 文档形态）。 */
    public Document payload() {
        Object value = job.get("payload");
        return value instanceof Document document ? document : new Document();
    }

    /** 提交任务时记录的元数据（如 sourceAccount）。 */
    public Document meta() {
        Object value = job.get("meta");
        return value instanceof Document document ? document : new Document();
    }

    public void reportProgress(int value) {
        progress.accept(value);
    }
}
