package com.cuoti.web.security;

import org.bouncycastle.crypto.generators.SCrypt;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.regex.Pattern;

/**
 * 与 Node 后端逐字节兼容的令牌/密码工具：
 * - 会话 token: expires.userId.version.HMAC-SHA256(secret, "expires.userId.version")
 * - 密码哈希: scrypt(password, saltHexStringAsUtf8, 64, N=16384, r=8, p=1)，salt 为十六进制字符串本身
 */
public final class SessionTokens {

    private static final Pattern DIGITS = Pattern.compile("^\\d+$");
    private static final HexFormat HEX = HexFormat.of();

    private SessionTokens() {
    }

    public static String hmacHex(String secret, String data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return HEX.formatHex(mac.doFinal(data.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception error) {
            throw new IllegalStateException("HMAC-SHA256 不可用", error);
        }
    }

    public static String sign(String secret, long expires, String userId, long version) {
        return hmacHex(secret, expires + "." + userId + "." + version);
    }

    public static String create(String secret, long expires, String userId, long version) {
        return expires + "." + userId + "." + version + "." + sign(secret, expires, userId, version);
    }

    public record Parsed(long expires, String userId, long version) {
    }

    /** 校验 token 的格式、有效期（毫秒时间戳）和 HMAC 签名；失败返回 null。 */
    public static Parsed parse(String token, String secret, long nowMs) {
        if (token == null) return null;
        String[] parts = token.split("\\.", -1);
        if (parts.length != 4) return null;
        String expiresText = parts[0];
        String userId = parts[1];
        String versionText = parts[2];
        String signature = parts[3];
        if (!DIGITS.matcher(expiresText).matches() || !DIGITS.matcher(versionText).matches()) return null;
        if (expiresText.length() > 19 || versionText.length() > 19) return null;
        long expires = Long.parseLong(expiresText);
        long version = Long.parseLong(versionText);
        if (expires < nowMs) return null;
        String expected = sign(secret, expires, userId, version);
        if (!MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8), signature.getBytes(StandardCharsets.UTF_8))) {
            return null;
        }
        return new Parsed(expires, userId, version);
    }

    public static String scryptHash(String password, String saltHex) {
        return HEX.formatHex(SCrypt.generate(
                String.valueOf(password == null ? "" : password).getBytes(StandardCharsets.UTF_8),
                saltHex.getBytes(StandardCharsets.UTF_8),
                16384, 8, 1, 64));
    }

    public static boolean passwordMatches(String password, String saltHex, String storedHex) {
        if (saltHex == null || storedHex == null || saltHex.isBlank() || storedHex.isBlank()) return false;
        byte[] expected;
        try {
            expected = HEX.parseHex(storedHex);
        } catch (IllegalArgumentException ignored) {
            return false;
        }
        byte[] actual = HEX.parseHex(scryptHash(password, saltHex));
        return expected.length == actual.length && MessageDigest.isEqual(expected, actual);
    }
}
