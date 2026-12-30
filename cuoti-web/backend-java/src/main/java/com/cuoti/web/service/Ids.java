package com.cuoti.web.service;

import java.security.SecureRandom;
import java.util.HexFormat;

/** 与 Node 后端相同形状的随机编号生成器（任务 id、导出 id 等）。 */
public final class Ids {

    private static final SecureRandom RANDOM = new SecureRandom();

    private Ids() {
    }

    /** 返回 n 字节随机数的 2n 位小写十六进制字符串。 */
    public static String randomHex(int bytes) {
        byte[] buffer = new byte[bytes];
        RANDOM.nextBytes(buffer);
        return HexFormat.of().formatHex(buffer);
    }

    /** 形如 job_1767000000000_a1b2c3d4e5（与 Node job-queue.js 一致）。 */
    public static String jobId() {
        return "job_" + System.currentTimeMillis() + "_" + randomHex(5);
    }

    /** 形如 export_1767000000000_a1b2c3d4e5（与 Node data-transfer.js 一致）。 */
    public static String exportId() {
        return "export_" + System.currentTimeMillis() + "_" + randomHex(5);
    }
}
