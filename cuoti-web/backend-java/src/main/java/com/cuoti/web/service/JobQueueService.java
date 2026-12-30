package com.cuoti.web.service;

import com.cuoti.web.config.JobSettings;
import com.cuoti.web.config.MongoService;
import com.cuoti.web.web.ApiException;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.MongoDatabase;
import com.mongodb.client.gridfs.GridFSBucket;
import com.mongodb.client.gridfs.GridFSBuckets;
import com.mongodb.client.gridfs.GridFSDownloadStream;
import com.mongodb.client.gridfs.GridFSUploadStream;
import com.mongodb.client.gridfs.model.GridFSUploadOptions;
import com.mongodb.client.model.Accumulators;
import com.mongodb.client.model.Aggregates;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.FindOneAndUpdateOptions;
import com.mongodb.client.model.IndexOptions;
import com.mongodb.client.model.Indexes;
import com.mongodb.client.model.ReturnDocument;
import com.mongodb.client.model.Sorts;
import com.mongodb.client.model.Updates;
import jakarta.annotation.PreDestroy;
import org.bson.Document;
import org.bson.conversions.Bson;
import org.bson.types.ObjectId;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;

import java.net.InetAddress;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Pattern;

/**
 * 持久化后台任务队列：Node lib/job-queue.js 的 Java 迁移。
 * <ul>
 *   <li>任务记录存 MongoDB 集合 {@code generation_jobs}，产物存 GridFS bucket {@code job_files}；</li>
 *   <li>用 findOneAndUpdate 原子领取任务，因此同一套队列可以跨多个实例运行；</li>
 *   <li>支持进度上报、失败重试、取消、租约超时恢复、过期清理；</li>
 *   <li>队列在 Spring 启动完成后初始化并开始轮询；Mongo 不可用时保持未就绪（/api/jobs 返回 503）。</li>
 * </ul>
 * 与 Node 版本的数据结构、错误文案和 public job 字段保持一致，便于渐进切换与互相回退。
 */
@Service
public class JobQueueService {

    public static final String COLLECTION = "generation_jobs";
    public static final String FILE_BUCKET = "job_files";

    private static final Logger log = LoggerFactory.getLogger(JobQueueService.class);
    private static final Pattern SK_PATTERN = Pattern.compile("sk-[A-Za-z0-9_-]+");
    private static final Pattern BEARER_PATTERN = Pattern.compile("(?i)Bearer\\s+[A-Za-z0-9._~+/-]+=*");
    private static final Pattern WHITESPACE = Pattern.compile("\\s+");
    private static final Pattern UNSAFE_FILENAME = Pattern.compile("[\\\\/:*?\"<>|\\r\\n]+");
    private static final List<String> JOB_STATUSES = List.of("queued", "running", "succeeded", "failed", "cancelled");
    private static final List<String> FINISHED_STATUSES = List.of("succeeded", "failed", "cancelled");

    private final MongoService mongo;
    private final JobSettings settings;
    private final Map<String, JobHandler> handlers = new ConcurrentHashMap<>();
    private final String workerId;
    private final AtomicInteger running = new AtomicInteger();
    private final AtomicBoolean polling = new AtomicBoolean();
    private final AtomicBoolean started = new AtomicBoolean();
    private volatile boolean initialized = false;
    private volatile boolean stopped = false;
    private volatile MongoCollection<Document> collection;
    private volatile GridFSBucket files;
    private volatile ScheduledThreadPoolExecutor scheduler;
    private volatile ExecutorService executor;

    public JobQueueService(MongoService mongo, JobSettings settings) {
        this.mongo = mongo;
        this.settings = settings;
        this.workerId = hostName() + "-" + ProcessHandle.current().pid() + "-" + Ids.randomHex(4);
    }

    private static String hostName() {
        try {
            String name = InetAddress.getLocalHost().getHostName();
            return name == null || name.isBlank() ? "host" : name;
        } catch (Exception ignored) {
            return "host";
        }
    }

    public String workerId() {
        return workerId;
    }

    public int concurrency() {
        return settings.jobConcurrency();
    }

    /** 注册任务处理器（与 Node registerHandler 对应）；可以在队列启动前后任意时刻调用。 */
    public void registerHandler(String type, JobHandler handler) {
        if (type == null || type.isBlank() || handler == null) {
            throw new IllegalArgumentException("无效的后台任务处理器");
        }
        handlers.put(type.trim(), handler);
    }

    /** 队列是否可用（对应 Node 的 jobQueue 非空 / 健康检查 jobQueueReady）。 */
    public boolean ready() {
        return initialized && !stopped;
    }

    public boolean started() {
        return started.get();
    }

    /** Spring 启动完成后再连接 Mongo 初始化队列，与 Node 的启动顺序一致。 */
    @EventListener(ApplicationReadyEvent.class)
    public void onApplicationReady() {
        if (!mongo.ready()) {
            log.warn("后台任务队列未就绪：MongoDB 不可达");
            return;
        }
        try {
            init();
            if (!settings.jobWorker()) {
                log.info("后台任务 worker 已禁用（CUOTI_JOB_WORKER=0）：队列已初始化，仅提供 /api/jobs 接口，任务由另一端执行");
                return;
            }
            start();
            log.info("后台任务队列已启动（并发 {}，轮询 {} ms）", settings.jobConcurrency(), settings.jobPollMs());
        } catch (Exception error) {
            initialized = false;
            log.error("后台任务队列启动失败：{}", cleanError(error));
        }
    }

    /** 建索引并恢复上次进程遗留的中断任务。可重复调用。 */
    public synchronized void init() {
        if (initialized) return;
        MongoDatabase db = mongo.db();
        MongoCollection<Document> jobs = db.getCollection(COLLECTION);
        jobs.createIndexes(Arrays.asList(
                new com.mongodb.client.model.IndexModel(Indexes.ascending("status", "createdAt"),
                        new IndexOptions().name("jobs_status_created")),
                new com.mongodb.client.model.IndexModel(
                        Indexes.compoundIndex(Indexes.ascending("ownerId"), Indexes.descending("createdAt")),
                        new IndexOptions().name("jobs_owner_created"))
        ));
        this.collection = jobs;
        this.files = GridFSBuckets.create(db, FILE_BUCKET);
        recoverStale();
        this.stopped = false;
        this.initialized = true;
    }

    /** 启动轮询与清理定时器。 */
    public synchronized void start() {
        if (!initialized) throw new IllegalStateException("后台任务队列尚未初始化");
        if (started.get()) return;
        stopped = false;
        started.set(true);
        scheduler = new ScheduledThreadPoolExecutor(1, daemonFactory("cuoti-job-scheduler"));
        scheduler.setRemoveOnCancelPolicy(true);
        executor = Executors.newFixedThreadPool(settings.jobConcurrency(), daemonFactory("cuoti-job-worker"));
        int poll = Math.max(100, settings.jobPollMs());
        scheduler.scheduleWithFixedDelay(this::tickSafely, poll, poll, TimeUnit.MILLISECONDS);
        long cleanupEvery = Math.max(60000L, (long) poll * 10L);
        scheduler.scheduleWithFixedDelay(this::maintainSafely, cleanupEvery, cleanupEvery, TimeUnit.MILLISECONDS);
        scheduler.execute(this::tickSafely);
    }

    /** 停止调度与线程池，等待正在执行的任务结束（与 Node stop() 对应）。 */
    @PreDestroy
    public synchronized void stop() {
        stopped = true;
        started.set(false);
        ScheduledThreadPoolExecutor s = scheduler;
        scheduler = null;
        if (s != null) s.shutdownNow();
        ExecutorService e = executor;
        executor = null;
        if (e != null) {
            e.shutdown();
            try {
                if (!e.awaitTermination(5, TimeUnit.SECONDS)) e.shutdownNow();
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
                e.shutdownNow();
            }
        }
    }

    private static ThreadFactory daemonFactory(String prefix) {
        AtomicInteger counter = new AtomicInteger();
        return runnable -> {
            Thread thread = new Thread(runnable, prefix + "-" + counter.incrementAndGet());
            thread.setDaemon(true);
            return thread;
        };
    }

    private void tickSafely() {
        try {
            tick();
        } catch (Throwable error) {
            log.error("后台任务轮询失败：{}", cleanError(error));
        }
    }

    private void maintainSafely() {
        try {
            recoverStale();
        } catch (Throwable error) {
            log.warn("恢复中断任务失败：{}", cleanError(error));
        }
        try {
            cleanupExpired();
        } catch (Throwable error) {
            log.warn("清理过期任务失败：{}", cleanError(error));
        }
    }

    private void requireInit() {
        if (!initialized || collection == null) {
            throw new ApiException(503, "后台任务队列尚未初始化");
        }
    }

    /** 提交一个任务并立即返回 public job；任务由后台线程异步执行。 */
    public Map<String, Object> enqueue(String ownerId, String type, Map<String, Object> payload, Map<String, Object> meta) {
        requireInit();
        if (ownerId == null || ownerId.isBlank()) {
            throw new ApiException(400, "缺少任务所属账号");
        }
        String taskType = type == null ? "" : type.trim();
        if (!handlers.containsKey(taskType)) {
            throw new ApiException(400, "不支持的后台任务类型：" + (taskType.isEmpty() ? "未指定" : taskType));
        }
        Date now = new Date();
        String id = Ids.jobId();
        Document job = new Document("_id", id)
                .append("ownerId", ownerId)
                .append("type", taskType)
                .append("status", "queued")
                .append("progress", 0)
                .append("payload", BsonValues.toMongo(payload == null ? new LinkedHashMap<>() : payload))
                .append("meta", meta == null ? null : BsonValues.toMongo(meta))
                .append("result", null)
                .append("error", "")
                .append("attempts", 0)
                .append("createdAt", now)
                .append("updatedAt", now)
                .append("queuedAt", now)
                .append("startedAt", null)
                .append("finishedAt", null)
                .append("lockedBy", null)
                .append("lockedAt", null)
                .append("expiresAt", null);
        collection.insertOne(job);
        triggerTick();
        return publicJob(collection.find(Filters.and(Filters.eq("_id", id), Filters.eq("ownerId", ownerId))).first());
    }

    private void triggerTick() {
        ScheduledThreadPoolExecutor s = scheduler;
        if (started.get() && s != null && !s.isShutdown()) {
            try {
                s.execute(this::tickSafely);
            } catch (RejectedExecutionException ignored) {
            }
        }
    }

    private Document claimNext() {
        Date now = new Date();
        Bson update = Updates.combine(
                Updates.set("status", "running"),
                Updates.set("lockedBy", workerId),
                Updates.set("lockedAt", now),
                Updates.set("startedAt", now),
                Updates.set("updatedAt", now),
                Updates.set("error", ""),
                Updates.inc("attempts", 1)
        );
        return collection.findOneAndUpdate(Filters.eq("status", "queued"), update,
                new FindOneAndUpdateOptions().sort(Sorts.ascending("createdAt")).returnDocument(ReturnDocument.AFTER));
    }

    /** 领取并提交尽可能多的排队任务（最多到配置的并发数）。 */
    public void tick() {
        if (!initialized || stopped) return;
        if (!polling.compareAndSet(false, true)) return;
        try {
            while (!stopped && running.get() < settings.jobConcurrency()) {
                Document job = claimNext();
                if (job == null) break;
                running.incrementAndGet();
                try {
                    executor.submit(() -> {
                        try {
                            runJob(job);
                        } catch (Throwable error) {
                            log.error("后台任务执行异常：{}", cleanError(error));
                        } finally {
                            running.decrementAndGet();
                        }
                    });
                } catch (RejectedExecutionException rejected) {
                    running.decrementAndGet();
                    break;
                }
            }
        } catch (Exception error) {
            log.error("后台任务轮询失败：{}", cleanError(error));
        } finally {
            polling.set(false);
        }
    }

    private void updateProgress(Object jobId, int value) {
        if (collection == null) return;
        int progress = Math.max(0, Math.min(100, value));
        try {
            collection.updateOne(
                    Filters.and(Filters.eq("_id", jobId), Filters.eq("status", "running"), Filters.eq("lockedBy", workerId)),
                    Updates.combine(Updates.set("progress", progress), Updates.set("updatedAt", new Date())));
        } catch (Exception ignored) {
        }
    }

    private void runJob(Document job) {
        Object jobId = job.get("_id");
        String type = BsonValues.text(job.get("type"));
        JobHandler handler = handlers.get(type);
        if (handler == null) {
            Date now = new Date();
            safeUpdate(
                    Filters.and(Filters.eq("_id", jobId), Filters.eq("status", "running")),
                    Updates.combine(
                            Updates.set("status", "failed"),
                            Updates.set("error", "没有注册任务类型 " + type),
                            Updates.set("finishedAt", now),
                            Updates.set("updatedAt", now),
                            Updates.set("lockedBy", null),
                            Updates.set("lockedAt", null)));
            return;
        }
        try {
            JobContext context = new JobContext(job, mongo, value -> updateProgress(jobId, value));
            JobOutput output = handler.handle(context);
            if (output == null || output.buffer() == null || output.buffer().length == 0) {
                throw new IllegalStateException("后台任务没有生成有效文件");
            }
            String filename = safeFileName(jsDefault(output.filename(), "result.bin"), "result.bin");
            String contentType = jsDefault(output.contentType(), "application/octet-stream");
            if (contentType.length() > 120) contentType = contentType.substring(0, 120);

            Document metadata = new Document("jobId", jobId)
                    .append("ownerId", job.get("ownerId"))
                    .append("type", type);
            GridFSUploadOptions options = new GridFSUploadOptions().metadata(metadata);
            ObjectId fileId;
            try (GridFSUploadStream upload = files.openUploadStream(filename, options)) {
                upload.write(output.buffer());
                fileId = upload.getObjectId();
            }

            Date now = new Date();
            Document result = new Document("fileId", fileId)
                    .append("filename", filename)
                    .append("contentType", contentType)
                    .append("size", output.buffer().length);
            if (output.meta() != null) result.append("meta", BsonValues.toMongo(output.meta()));
            Bson success = Updates.combine(
                    Updates.set("status", "succeeded"),
                    Updates.set("progress", 100),
                    Updates.set("result", result),
                    Updates.set("finishedAt", now),
                    Updates.set("updatedAt", now),
                    Updates.set("expiresAt", new Date(now.getTime() + settings.retentionMs())),
                    Updates.set("lockedBy", null),
                    Updates.set("lockedAt", null),
                    Updates.unset("payload")
            );
            collection.updateOne(
                    Filters.and(Filters.eq("_id", jobId), Filters.eq("status", "running"), Filters.eq("lockedBy", workerId)),
                    success);
        } catch (Throwable error) {
            Date now = new Date();
            safeUpdate(
                    Filters.and(Filters.eq("_id", jobId), Filters.eq("status", "running"), Filters.eq("lockedBy", workerId)),
                    Updates.combine(
                            Updates.set("status", "failed"),
                            Updates.set("error", cleanError(error)),
                            Updates.set("finishedAt", now),
                            Updates.set("updatedAt", now),
                            Updates.set("expiresAt", new Date(now.getTime() + settings.retentionMs())),
                            Updates.set("lockedBy", null),
                            Updates.set("lockedAt", null)));
        }
    }

    private void safeUpdate(Bson filter, Bson update) {
        try {
            if (collection != null) collection.updateOne(filter, update);
        } catch (Exception error) {
            log.warn("更新后台任务状态失败：{}", cleanError(error));
        }
    }

    /** 把运行超时的任务重新排队；重试次数用尽则标记失败（与 Node recoverStale 一致）。 */
    public void recoverStale() {
        if (collection == null) return;
        Date cutoff = new Date(System.currentTimeMillis() - settings.leaseMs());
        Date now = new Date();
        List<Document> stale = new ArrayList<>();
        collection.find(Filters.and(Filters.eq("status", "running"), Filters.lt("lockedAt", cutoff))).limit(50).forEach(stale::add);
        for (Document job : stale) {
            Object id = job.get("_id");
            long attempts = (long) number(job.get("attempts"));
            try {
                if (attempts >= settings.maxAttempts()) {
                    collection.updateOne(
                            Filters.and(Filters.eq("_id", id), Filters.eq("status", "running")),
                            Updates.combine(
                                    Updates.set("status", "failed"),
                                    Updates.set("error", "任务运行中断且重试次数已用尽"),
                                    Updates.set("finishedAt", now),
                                    Updates.set("updatedAt", now),
                                    Updates.set("lockedBy", null),
                                    Updates.set("lockedAt", null),
                                    Updates.set("expiresAt", new Date(now.getTime() + settings.retentionMs()))));
                } else {
                    collection.updateOne(
                            Filters.and(Filters.eq("_id", id), Filters.eq("status", "running")),
                            Updates.combine(
                                    Updates.set("status", "queued"),
                                    Updates.set("updatedAt", now),
                                    Updates.set("lockedBy", null),
                                    Updates.set("lockedAt", null),
                                    Updates.set("startedAt", null)));
                }
            } catch (Exception error) {
                log.warn("恢复中断任务失败：{}", cleanError(error));
            }
        }
    }

    /** 删除超过保留期的已结束任务及其 GridFS 产物。 */
    public void cleanupExpired() {
        if (collection == null || files == null) return;
        Date now = new Date();
        List<Document> expired = new ArrayList<>();
        collection.find(Filters.and(Filters.in("status", FINISHED_STATUSES), Filters.lte("expiresAt", now)))
                .limit(50).forEach(expired::add);
        for (Document job : expired) {
            try {
                Object resultObj = job.get("result");
                if (resultObj instanceof Document result && result.get("fileId") != null) {
                    Object fileId = result.get("fileId");
                    ObjectId objectId = fileId instanceof ObjectId id ? id : null;
                    if (objectId == null) {
                        try {
                            objectId = new ObjectId(BsonValues.idString(fileId));
                        } catch (Exception ignored) {
                        }
                    }
                    if (objectId != null) {
                        try {
                            files.delete(objectId);
                        } catch (Exception ignored) {
                        }
                    }
                }
                collection.deleteOne(Filters.eq("_id", job.get("_id")));
            } catch (Exception error) {
                log.warn("清理过期任务失败：{}", cleanError(error));
            }
        }
    }

    public List<Map<String, Object>> listJobs(String ownerId, int limit) {
        requireInit();
        int max = limit == 0 ? 20 : limit;
        max = Math.min(100, Math.max(1, max));
        List<Map<String, Object>> out = new ArrayList<>();
        collection.find(Filters.eq("ownerId", ownerId == null ? "" : ownerId))
                .sort(Sorts.descending("createdAt")).limit(max)
                .forEach(job -> out.add(publicJob(job)));
        return out;
    }

    public Map<String, Object> getJob(String ownerId, String jobId) {
        requireInit();
        Document job = collection.find(Filters.and(
                Filters.eq("_id", nz(jobId)),
                Filters.eq("ownerId", nz(ownerId)))).first();
        return publicJob(job);
    }

    /** 仅允许取消排队中的任务；成功返回更新后的 public job，否则返回 null。 */
    public Map<String, Object> cancelJob(String ownerId, String jobId) {
        requireInit();
        Date now = new Date();
        Document job = collection.findOneAndUpdate(
                Filters.and(
                        Filters.eq("_id", nz(jobId)),
                        Filters.eq("ownerId", nz(ownerId)),
                        Filters.eq("status", "queued")),
                Updates.combine(
                        Updates.set("status", "cancelled"),
                        Updates.set("finishedAt", now),
                        Updates.set("updatedAt", now),
                        Updates.set("expiresAt", new Date(now.getTime() + settings.retentionMs()))),
                new FindOneAndUpdateOptions().returnDocument(ReturnDocument.AFTER));
        return publicJob(job);
    }

    /** 仅允许重试失败或已取消的任务；成功返回更新后的 public job，否则返回 null。 */
    public Map<String, Object> retryJob(String ownerId, String jobId) {
        requireInit();
        Date now = new Date();
        Document job = collection.findOneAndUpdate(
                Filters.and(
                        Filters.eq("_id", nz(jobId)),
                        Filters.eq("ownerId", nz(ownerId)),
                        Filters.in("status", "failed", "cancelled")),
                Updates.combine(
                        Updates.set("status", "queued"),
                        Updates.set("progress", 0),
                        Updates.set("error", ""),
                        Updates.set("attempts", 0),
                        Updates.set("updatedAt", now),
                        Updates.set("queuedAt", now),
                        Updates.set("startedAt", null),
                        Updates.set("finishedAt", null),
                        Updates.set("lockedBy", null),
                        Updates.set("lockedAt", null),
                        Updates.set("expiresAt", null)),
                new FindOneAndUpdateOptions().returnDocument(ReturnDocument.AFTER));
        if (job != null) triggerTick();
        return publicJob(job);
    }

    /** 取任务结果下载流；仅当任务成功且产物存在时返回，否则返回 null。 */
    public Download getDownload(String ownerId, String jobId) {
        requireInit();
        Document job = collection.find(Filters.and(
                Filters.eq("_id", nz(jobId)),
                Filters.eq("ownerId", nz(ownerId)))).first();
        if (job == null || !"succeeded".equals(job.get("status"))) return null;
        Object resultObj = job.get("result");
        if (!(resultObj instanceof Document result) || result.get("fileId") == null) return null;
        Object fileId = result.get("fileId");
        ObjectId objectId = fileId instanceof ObjectId id ? id : null;
        if (objectId == null) {
            try {
                objectId = new ObjectId(BsonValues.idString(fileId));
            } catch (Exception ignored) {
                return null;
            }
        }
        GridFSDownloadStream stream = files.openDownloadStream(objectId);
        return new Download(
                stream,
                jsDefault(result.get("filename"), "result.bin"),
                jsDefault(result.get("contentType"), "application/octet-stream"),
                (long) number(result.get("size")));
    }

    /** 按状态统计任务数（对应 Node getStats）。 */
    public Map<String, Object> getStats() {
        requireInit();
        Map<String, Object> counts = new LinkedHashMap<>();
        for (String status : JOB_STATUSES) counts.put(status, 0L);
        for (Document row : collection.aggregate(List.of(Aggregates.group("$status", Accumulators.sum("count", 1))))) {
            String key = BsonValues.text(row.get("_id"));
            if (counts.containsKey(key) && row.get("count") instanceof Number number) {
                counts.put(key, number.longValue());
            }
        }
        return counts;
    }

    /** 把 Mongo 任务文档转换为对外的 public job 形状（不暴露 ownerId/payload/meta 等内部字段）。 */
    public Map<String, Object> publicJob(Document job) {
        if (job == null) return null;
        String id = BsonValues.idString(job.get("_id"));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", id);
        out.put("type", BsonValues.text(job.get("type")));
        out.put("status", jsDefault(job.get("status"), "queued"));
        out.put("progress", Math.max(0, Math.min(100, (int) Math.round(number(job.get("progress"))))));
        out.put("error", BsonValues.text(job.get("error")));
        out.put("attempts", (int) Math.round(number(job.get("attempts"))));
        out.put("createdAt", BsonValues.jsonSafe(job.get("createdAt")));
        Object queuedAt = job.get("queuedAt");
        if (queuedAt == null) queuedAt = job.get("createdAt");
        out.put("queuedAt", BsonValues.jsonSafe(queuedAt));
        out.put("startedAt", BsonValues.jsonSafe(job.get("startedAt")));
        out.put("finishedAt", BsonValues.jsonSafe(job.get("finishedAt")));
        out.put("expiresAt", BsonValues.jsonSafe(job.get("expiresAt")));
        Object resultObj = job.get("result");
        if (resultObj instanceof Document resultDoc && "succeeded".equals(job.get("status"))) {
            Map<String, Object> resultView = new LinkedHashMap<>();
            resultView.put("filename", BsonValues.text(resultDoc.get("filename")));
            resultView.put("contentType", jsDefault(resultDoc.get("contentType"), "application/octet-stream"));
            resultView.put("size", (long) number(resultDoc.get("size")));
            Object meta = resultDoc.get("meta");
            if (meta instanceof Map<?, ?>) resultView.put("meta", BsonValues.jsonSafe(meta));
            resultView.put("downloadUrl", "/api/jobs/" + encodeSegment(id) + "/download");
            out.put("result", resultView);
        } else {
            out.put("result", null);
        }
        return out;
    }

    /** 任务结果下载信息；调用方负责关闭 stream。 */
    public record Download(GridFSDownloadStream stream, String filename, String contentType, long size) {
    }

    /** 与 Node cleanError 一致：脱敏密钥、压缩空白并截断到 500 字符。 */
    public static String cleanError(Throwable error) {
        String message = error == null ? "" : error.getMessage();
        if (message == null || message.isBlank()) message = "任务执行失败";
        String text = SK_PATTERN.matcher(message).replaceAll("sk-***");
        text = BEARER_PATTERN.matcher(text).replaceAll("Bearer ***");
        text = WHITESPACE.matcher(text).replaceAll(" ").trim();
        if (text.length() > 500) text = text.substring(0, 500);
        return text.isEmpty() ? "任务执行失败" : text;
    }

    /** 与 Node safeFileName 一致：替换非法字符、去两端空白、截断 160 字符。 */
    public static String safeFileName(String value, String fallback) {
        String name = value == null ? "" : UNSAFE_FILENAME.matcher(value).replaceAll("_").trim();
        if (name.isEmpty()) name = fallback == null ? "" : fallback;
        return name.length() > 160 ? name.substring(0, 160) : name;
    }

    /** 对应 JS 的 `a || b`：空字符串/null 视为缺失。 */
    public static String jsDefault(Object value, String fallback) {
        if (value == null) return fallback;
        String text = String.valueOf(value);
        return text.isEmpty() ? fallback : text;
    }

    private static double number(Object value) {
        if (value instanceof Number number) return number.doubleValue();
        if (value instanceof String text) {
            try {
                return Double.parseDouble(text.trim());
            } catch (NumberFormatException ignored) {
            }
        }
        return 0;
    }

    private static String nz(String value) {
        return value == null ? "" : value;
    }

    private static String encodeSegment(String value) {
        return java.net.URLEncoder.encode(value, java.nio.charset.StandardCharsets.UTF_8).replace("+", "%20");
    }
}
