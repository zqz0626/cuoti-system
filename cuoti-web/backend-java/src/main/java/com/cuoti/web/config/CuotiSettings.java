package com.cuoti.web.config;

import java.nio.file.Path;

/**
 * 运行配置。优先取 Spring 属性（测试/IDEA 运行配置可覆盖），其次取与 Node 后端相同的环境变量口径。
 */
public record CuotiSettings(
        Path home,
        String mongoUri,
        String mongoDb,
        String sessionSecret,
        String username,
        String password,
        String registrationMode,
        String publicDir,
        boolean secureCookie,
        boolean smtpConfigured,
        String aiSettingsFile,
        String aiBaseUrl,
        String aiApiKey,
        String aiModel
) {
}
