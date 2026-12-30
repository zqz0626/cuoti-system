package com.cuoti.web.config;

import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

/**
 * 后台任务队列与 PDF 渲染的配置。
 * 读取顺序：Spring 属性（测试/IDEA 运行配置可覆盖）→ 与 Node 相同的环境变量 → 默认值。
 */
@Component
public class JobSettings {

    private final int jobConcurrency;
    private final int jobPollMs;
    private final boolean jobWorker;
    private final long leaseMs;
    private final long retentionMs;
    private final int maxAttempts;
    private final int pdfConcurrency;
    private final String chromePath;
    private final String edgePath;
    private final boolean noSandbox;

    public JobSettings(Environment env) {
        this.jobConcurrency = Math.max(1, intValue(env, "cuoti.job-concurrency", "CUOTI_JOB_CONCURRENCY", 2));
        this.jobPollMs = Math.max(100, intValue(env, "cuoti.job-poll-ms", "CUOTI_JOB_POLL_MS", 1000));
        String workerFlag = text(env, "cuoti.job-worker", "CUOTI_JOB_WORKER");
        this.jobWorker = workerFlag.isEmpty() || !("0".equals(workerFlag) || "false".equalsIgnoreCase(workerFlag)
                || "off".equalsIgnoreCase(workerFlag) || "no".equalsIgnoreCase(workerFlag));
        this.leaseMs = Math.max(1000L, longValue(env, "cuoti.job-lease-ms", "CUOTI_JOB_LEASE_MS", 10L * 60 * 1000));
        this.retentionMs = Math.max(1000L, longValue(env, "cuoti.job-retention-ms", "CUOTI_JOB_RETENTION_MS", 7L * 24 * 60 * 60 * 1000));
        this.maxAttempts = Math.max(1, intValue(env, "cuoti.job-max-attempts", "CUOTI_JOB_MAX_ATTEMPTS", 2));
        this.pdfConcurrency = Math.max(1, intValue(env, "cuoti.pdf-concurrency", "CUOTI_PDF_CONCURRENCY", 2));
        this.chromePath = text(env, "cuoti.chrome", "CUOTI_CHROME");
        this.edgePath = text(env, "cuoti.edge", "CUOTI_EDGE");
        String flag = text(env, "cuoti.no-sandbox", "CUOTI_NO_SANDBOX");
        this.noSandbox = "1".equals(flag) || "true".equalsIgnoreCase(flag);
    }

    private static String text(Environment env, String springKey, String envKey) {
        String value = env.getProperty(springKey);
        if (value == null || value.isBlank()) value = env.getProperty(envKey);
        return value == null ? "" : value.trim();
    }

    private static int intValue(Environment env, String springKey, String envKey, int fallback) {
        String raw = text(env, springKey, envKey);
        if (raw.isEmpty()) return fallback;
        try {
            long value = Long.parseLong(raw);
            return value > 0 ? (int) Math.min(Integer.MAX_VALUE, value) : fallback;
        } catch (NumberFormatException ignored) {
            return fallback;
        }
    }

    private static long longValue(Environment env, String springKey, String envKey, long fallback) {
        String raw = text(env, springKey, envKey);
        if (raw.isEmpty()) return fallback;
        try {
            long value = Long.parseLong(raw);
            return value > 0 ? value : fallback;
        } catch (NumberFormatException ignored) {
            return fallback;
        }
    }

    public int jobConcurrency() {
        return jobConcurrency;
    }

    public int jobPollMs() {
        return jobPollMs;
    }

    public boolean jobWorker() {
        return jobWorker;
    }

    public long leaseMs() {
        return leaseMs;
    }

    public long retentionMs() {
        return retentionMs;
    }

    public int maxAttempts() {
        return maxAttempts;
    }

    public int pdfConcurrency() {
        return pdfConcurrency;
    }

    public String chromePath() {
        return chromePath;
    }

    public String edgePath() {
        return edgePath;
    }

    public boolean noSandbox() {
        return noSandbox;
    }
}
