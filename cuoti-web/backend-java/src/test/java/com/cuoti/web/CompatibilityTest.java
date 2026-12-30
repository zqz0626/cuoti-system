package com.cuoti.web;

import com.cuoti.web.security.SessionTokens;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 与 Node 后端互操作的黄金向量（由 Node 24 的 crypto 生成）。
 * 只要这些断言通过，Java 就能读取 Node 写入的 users 密码哈希并接受 Node 签发的会话 cookie。
 */
class CompatibilityTest {

    private static final String SECRET = "java-test-secret";
    private static final String USER_ID = "11111111-2222-3333-4444-555555555555";

    @Test
    void scryptMatchesNodePasswordHash() {
        String salt = "00112233445566778899aabbccddeeff";
        String expected = "6ddc6f13f75066ab1acb8955a0ca641598c41d651038ac21cb29e639fb04192357f652ca51e7f1fb1fcc86bb9d5594d4127cbf0b4cbf8b9f3be344232a6137cd";
        assertEquals(expected, SessionTokens.scryptHash("test-password-123", salt));
        assertTrue(SessionTokens.passwordMatches("test-password-123", salt, expected));
        assertFalse(SessionTokens.passwordMatches("wrong-password", salt, expected));
        assertFalse(SessionTokens.passwordMatches("test-password-123", salt, null));
        assertFalse(SessionTokens.passwordMatches("test-password-123", "", expected));
    }

    @Test
    void sessionTokenMatchesNodeSignature() {
        long expires = 4102444800000L;
        String nodeToken = "4102444800000.11111111-2222-3333-4444-555555555555.0.a8546587de521c038b1995d02b6f0f4af7b5b2d0234ad9c1d2cff5e8661a685d";
        assertEquals(nodeToken, SessionTokens.create(SECRET, expires, USER_ID, 0));
        SessionTokens.Parsed parsed = SessionTokens.parse(nodeToken, SECRET, 1_800_000_000_000L);
        assertNotNull(parsed);
        assertEquals(USER_ID, parsed.userId());
        assertEquals(0L, parsed.version());
        assertEquals(expires, parsed.expires());
    }

    @Test
    void invalidOrExpiredTokensAreRejected() {
        String token = SessionTokens.create(SECRET, 5_000L, USER_ID, 0);
        assertNull(SessionTokens.parse(token, SECRET, 6_000L));
        assertNull(SessionTokens.parse(token, "other-secret", 4_000L));
        assertNull(SessionTokens.parse("not-a-token", SECRET, 4_000L));
        assertNull(SessionTokens.parse("5000.abc.-1.sig", SECRET, 4_000L));
        assertNull(SessionTokens.parse(null, SECRET, 4_000L));
        long now = System.currentTimeMillis();
        String valid = SessionTokens.create(SECRET, now + 60_000L, USER_ID, 2);
        assertNotNull(SessionTokens.parse(valid, SECRET, now));
        assertNull(SessionTokens.parse(valid, SECRET, now + 61_000L));
    }
}
