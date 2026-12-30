package com.cuoti.web.service;

import com.cuoti.web.web.ApiException;
import org.springframework.core.env.Environment;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Properties;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 邮件通知（Node lib/notify.js 的 Java 迁移，只迁移邮箱验证码发送）：
 * 配置项与 Node 相同：CUOTI_SMTP_HOST / CUOTI_SMTP_PORT / CUOTI_SMTP_USER / CUOTI_SMTP_PASS /
 * CUOTI_SMTP_FROM / CUOTI_SMTP_SECURE / CUOTI_SMTP_STARTTLS / CUOTI_SMTP_TLS_INSECURE / CUOTI_SMTP_TIMEOUT_MS。
 * emailConfigured() 判定与 Node 一致：有 host、端口、合法发件地址，且（无用户名或配置了密码）。
 */
@Service
public class MailService {

    private static final Pattern FROM = Pattern.compile("^(.*?)\\s*<([^>]+)>\\s*$");
    private static final Map<String, String> PURPOSE_LABELS = Map.of(
            "register_email", "注册邮箱",
            "bind_email", "绑定邮箱",
            "bind_phone", "绑定手机号",
            "login_code", "登录",
            "reset_password", "重置密码");

    private final Environment env;

    public MailService(Environment env) {
        this.env = env;
    }

    private String env(String name) {
        String value = env.getProperty(name);
        return value == null ? "" : value.trim();
    }

    public static record EmailSettings(String host, int port, boolean secure, boolean starttls, boolean tlsInsecure,
                                       long timeoutMs, String user, String pass, String fromAddress, String fromName) {
    }

    public EmailSettings emailSettings() {
        String host = env("CUOTI_SMTP_HOST");
        String user = env("CUOTI_SMTP_USER");
        String pass = env("CUOTI_SMTP_PASS");
        String fromRaw = env("CUOTI_SMTP_FROM");
        if (fromRaw.isEmpty()) fromRaw = user;
        String fromAddress = fromRaw;
        String fromName = "";
        Matcher matcher = FROM.matcher(fromRaw.replaceAll("[\\r\\n]", ""));
        if (matcher.matches()) {
            fromAddress = matcher.group(2).trim();
            fromName = matcher.group(1).replaceAll("^[\"']|[\"']$", "").trim();
        } else {
            fromAddress = fromRaw.replaceAll("[\\r\\n]", "").trim();
        }
        int port;
        try {
            String portText = env("CUOTI_SMTP_PORT");
            if (portText.isEmpty()) portText = "0".equals(env("CUOTI_SMTP_SECURE")) ? "587" : "465";
            port = Math.max(1, Integer.parseInt(portText));
        } catch (Exception ignored) {
            port = 465;
        }
        String secureText = env("CUOTI_SMTP_SECURE");
        boolean secure = secureText.isEmpty() ? port == 465 : !"0".equals(secureText);
        boolean starttls = !"0".equals(env("CUOTI_SMTP_STARTTLS"));
        boolean tlsInsecure = "1".equals(env("CUOTI_SMTP_TLS_INSECURE"));
        long timeout;
        try {
            timeout = Math.max(5000L, Long.parseLong(env("CUOTI_SMTP_TIMEOUT_MS").isEmpty() ? "20000" : env("CUOTI_SMTP_TIMEOUT_MS")));
        } catch (Exception ignored) {
            timeout = 20000L;
        }
        return new EmailSettings(host, port, secure, starttls, tlsInsecure, timeout, user, pass, fromAddress, fromName);
    }

    public boolean emailConfigured() {
        EmailSettings s = emailSettings();
        return !s.host().isEmpty() && s.port() > 0 && !s.fromAddress().isEmpty()
                && s.fromAddress().contains("@") && (s.user().isEmpty() || !s.pass().isEmpty());
    }

    public Map<String, Object> notificationStatus() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("emailConfigured", emailConfigured());
        return out;
    }

    public void sendVerificationMessage(String channel, String target, String code, String purpose, int expiresInMinutes) {
        String label = PURPOSE_LABELS.getOrDefault(purpose == null ? "" : purpose, "账号验证");
        String text = "【错题系统】" + label + "验证码：" + code + "，" + expiresInMinutes + " 分钟内有效。请勿转发给他人；如非本人操作请忽略。";
        if (!"email".equals(channel)) throw new ApiException(400, "不支持的验证方式");
        sendSmtpMail(target, "【错题系统】" + label + "验证码", text);
    }

    private void sendSmtpMail(String to, String subject, String text) {
        EmailSettings s = emailSettings();
        if (!emailConfigured()) {
            throw new ApiException(503, "邮件发送服务未配置：请设置 CUOTI_SMTP_HOST、CUOTI_SMTP_FROM 等");
        }
        try {
            JavaMailSenderImpl sender = new JavaMailSenderImpl();
            sender.setHost(s.host());
            sender.setPort(s.port());
            sender.setDefaultEncoding(StandardCharsets.UTF_8.name());
            if (!s.user().isEmpty()) sender.setUsername(s.user());
            if (!s.pass().isEmpty()) sender.setPassword(s.pass());
            Properties props = sender.getJavaMailProperties();
            props.put("mail.transport.protocol", "smtp");
            props.put("mail.smtp.auth", String.valueOf(!s.user().isEmpty()));
            props.put("mail.smtp.starttls.enable", String.valueOf(!s.secure() && s.starttls()));
            props.put("mail.smtp.starttls.required", "false");
            props.put("mail.smtp.ssl.enable", String.valueOf(s.secure()));
            if (s.tlsInsecure()) props.put("mail.smtp.ssl.trust", "*");
            props.put("mail.smtp.connectiontimeout", String.valueOf(s.timeoutMs()));
            props.put("mail.smtp.timeout", String.valueOf(s.timeoutMs()));
            props.put("mail.smtp.writetimeout", String.valueOf(s.timeoutMs()));
            SimpleMailMessage message = new SimpleMailMessage();
            message.setFrom(s.fromName().isEmpty() ? s.fromAddress() : s.fromName() + " <" + s.fromAddress() + ">");
            message.setTo(to);
            message.setSubject(subject);
            message.setText(text);
            sender.send(message);
        } catch (ApiException error) {
            throw error;
        } catch (Exception error) {
            String message = error.getMessage() == null ? String.valueOf(error) : error.getMessage();
            if (message.length() > 200) message = message.substring(0, 200);
            throw new ApiException(502, "邮件发送失败：" + message);
        }
    }
}
