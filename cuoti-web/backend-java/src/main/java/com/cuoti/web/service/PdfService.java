package com.cuoti.web.service;

import com.cuoti.web.config.JobSettings;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.stream.Stream;

/**
 * 用本机 Edge / Chrome 的无头模式把 HTML 打印成 PDF（Node server.js 中 edgePath/printPdf/printPdfWorker 的 Java 迁移）。
 * 所有调用共用按 CUOTI_PDF_CONCURRENCY（默认 2）限制的公平信号量，避免同时启动过多浏览器进程。
 */
@Service
public class PdfService {

    private static final Logger log = LoggerFactory.getLogger(PdfService.class);
    private static final long TIMEOUT_SECONDS = 30;

    private final JobSettings settings;
    private final Semaphore limiter;
    private final Path browser;

    public PdfService(JobSettings settings) {
        this.settings = settings;
        this.limiter = new Semaphore(settings.pdfConcurrency(), true);
        this.browser = findBrowser(settings);
    }

    /** 与 Node edgePath() 相同的候选顺序：CUOTI_CHROME、CUOTI_EDGE、Windows Edge、Linux Chromium/Chrome。 */
    private static Path findBrowser(JobSettings settings) {
        List<String> candidates = new ArrayList<>();
        if (!settings.chromePath().isBlank()) candidates.add(settings.chromePath());
        if (!settings.edgePath().isBlank()) candidates.add(settings.edgePath());
        candidates.add("C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe");
        candidates.add("C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe");
        candidates.add("/usr/bin/chromium");
        candidates.add("/usr/bin/chromium-browser");
        candidates.add("/usr/bin/google-chrome");
        for (String candidate : candidates) {
            try {
                Path path = Path.of(candidate);
                if (Files.isRegularFile(path)) return path;
            } catch (Exception ignored) {
            }
        }
        return null;
    }

    /** 当前环境是否找到了可用的浏览器（健康检查/测试可参考）。 */
    public boolean available() {
        return browser != null;
    }

    /**
     * 渲染 HTML 为 PDF 字节。找不到浏览器、超时、进程非 0 退出或产出无效 PDF 时抛出中文 IllegalStateException。
     */
    public byte[] printPdf(String html) {
        if (browser == null) throw new IllegalStateException("找不到 Edge，无法导出 PDF");
        boolean acquired = false;
        try {
            limiter.acquire();
            acquired = true;
            return printPdfWorker(html);
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("导出 PDF 被中断", interrupted);
        } finally {
            if (acquired) limiter.release();
        }
    }

    private byte[] printPdfWorker(String html) {
        Path dir = null;
        try {
            dir = Files.createTempDirectory("cuoti-pdf-");
            Path source = dir.resolve("paper.html");
            Path target = dir.resolve("paper.pdf");
            Path profile = dir.resolve("profile");
            Files.writeString(source, html == null ? "" : html, StandardCharsets.UTF_8);
            String sourceUrl = source.toAbsolutePath().toString().replace('\\', '/');

            List<String> args = new ArrayList<>();
            // 由 JVM 启动的 Chromium/Edge 在部分 Windows 环境会卡在沙箱子进程（Node 的 spawn 不受影响），
            // 统一带 --no-sandbox 保证 PDF 导出稳定；输入是本地生成/已登录用户提交并由服务端写入临时文件的 HTML。
            args.add("--no-sandbox");
            if (settings.noSandbox() || isLinux()) args.add("--disable-dev-shm-usage");
            args.add("--headless=new");
            args.add("--disable-gpu");
            args.add("--disable-extensions");
            args.add("--no-first-run");
            args.add("--no-default-browser-check");
            args.add("--user-data-dir=" + profile);
            args.add("--no-pdf-header-footer");
            args.add("--run-all-compositor-stages-before-draw");
            args.add("--virtual-time-budget=5000");
            args.add("--print-to-pdf=" + target);
            args.add(sourceUrl.startsWith("/") ? "file://" + sourceUrl : "file:///" + sourceUrl);

            List<String> command = new ArrayList<>();
            command.add(browser.toString());
            command.addAll(args);
            ProcessBuilder builder = new ProcessBuilder(command);
            builder.redirectOutput(ProcessBuilder.Redirect.DISCARD);
            builder.redirectError(ProcessBuilder.Redirect.DISCARD);
            Process process = builder.start();
            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(TIMEOUT_SECONDS);
            boolean exited = false;
            boolean produced = false;
            long lastSize = -1;
            int stablePolls = 0;
            while (System.nanoTime() < deadline) {
                if (process.waitFor(120, TimeUnit.MILLISECONDS)) {
                    exited = true;
                    break;
                }
                long size = validPdfSize(target);
                if (size > 0 && size == lastSize) {
                    stablePolls++;
                    // 部分 Windows 环境的 Edge/Chromium 写完 PDF 后进程不退出（插件管道占用等）；
                    // 连续观察到大小稳定的有效 PDF 后即认为渲染完成，主动结束进程。
                    if (stablePolls >= 2) {
                        produced = true;
                        break;
                    }
                } else {
                    stablePolls = 0;
                }
                lastSize = size;
            }
            if (!exited && !produced) {
                process.destroyForcibly();
                try {
                    process.waitFor(2, TimeUnit.SECONDS);
                } catch (InterruptedException ignored) {
                    Thread.currentThread().interrupt();
                }
                throw new IllegalStateException("导出 PDF 超时");
            }
            if (!exited) {
                process.destroy();
                if (!process.waitFor(1500, TimeUnit.MILLISECONDS)) process.destroyForcibly();
                try {
                    process.waitFor(2, TimeUnit.SECONDS);
                } catch (InterruptedException ignored) {
                    Thread.currentThread().interrupt();
                }
            } else {
                int code = process.exitValue();
                if (code != 0) throw new IllegalStateException("Edge 导出失败（" + code + "）");
            }
            if (!Files.isRegularFile(target)) throw new IllegalStateException("Edge 没有生成有效 PDF");
            byte[] data = Files.readAllBytes(target);
            if (data.length < 5 || data[0] != '%' || data[1] != 'P' || data[2] != 'D' || data[3] != 'F' || data[4] != '-') {
                throw new IllegalStateException("Edge 没有生成有效 PDF");
            }
            return data;
        } catch (IOException error) {
            throw new IllegalStateException("导出 PDF 失败：" + error.getMessage(), error);
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("导出 PDF 被中断", interrupted);
        } finally {
            deleteQuietly(dir);
        }
    }

    private static boolean isLinux() {
        return System.getProperty("os.name", "").toLowerCase().contains("linux");
    }

    /** 目标 PDF 存在、以 %PDF- 开头时返回当前文件大小，否则返回 0。 */
    private static long validPdfSize(Path target) {
        try {
            if (!Files.isRegularFile(target)) return 0;
            long size = Files.size(target);
            if (size < 5) return 0;
            byte[] header = new byte[5];
            try (InputStream in = Files.newInputStream(target)) {
                if (in.readNBytes(header, 0, 5) < 5) return 0;
            }
            if (header[0] != '%' || header[1] != 'P' || header[2] != 'D' || header[3] != 'F' || header[4] != '-') return 0;
            return size;
        } catch (IOException ignored) {
            return 0;
        }
    }

    private static void deleteQuietly(Path dir) {
        if (dir == null) return;
        try (Stream<Path> paths = Files.walk(dir)) {
            paths.sorted(Comparator.reverseOrder()).forEach(path -> {
                try {
                    Files.deleteIfExists(path);
                } catch (IOException ignored) {
                }
            });
        } catch (IOException error) {
            log.debug("清理 PDF 临时目录失败：{}", error.getMessage());
        }
    }
}
