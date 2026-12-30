package com.cuoti.web.service;

import com.cuoti.web.config.CuotiSettings;
import com.cuoti.web.config.MongoService;
import com.cuoti.web.security.SessionTokens;
import com.cuoti.web.web.ApiException;
import com.mongodb.client.MongoDatabase;
import com.mongodb.client.gridfs.GridFSBucket;
import com.mongodb.client.gridfs.GridFSBuckets;
import com.mongodb.client.gridfs.GridFSDownloadStream;
import com.mongodb.client.gridfs.model.GridFSFile;
import com.mongodb.client.gridfs.model.GridFSUploadOptions;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.FindOneAndUpdateOptions;
import com.mongodb.client.model.ReturnDocument;
import com.mongodb.client.model.Sorts;
import com.mongodb.client.model.Updates;
import com.mongodb.client.result.UpdateResult;
import org.bson.Document;
import org.bson.types.ObjectId;
import org.springframework.stereotype.Service;

import java.io.ByteArrayInputStream;
import java.security.SecureRandom;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 登录与验证（Node lib/accounts.js 的 Java 迁移）：
 * - 邮箱验证码：注册、登录、找回密码、登录后修改密码（account_verifications 存储 HMAC 校验值，10 分钟有效、60 秒冷却、每小时最多 5 次、最多尝试 5 次）
 * - 注册（邮箱验证码 + approval/open 模式审批）、邮箱验证码登录、找回密码、修改密码（提升 sessionVersion 并使旧 cookie 失效）
 * - 个人资料更新（PATCH /api/account）与头像上传/读取（GridFS account_avatars）
 */
@Service
public class AccountAuthService {

    private static final int MIN_PASSWORD = 8;
    private static final int MAX_PASSWORD = 128;
    private static final long CODE_TTL_MS = 10 * 60_000L;
    private static final long CODE_COOLDOWN_MS = 60_000L;
    private static final int CODE_MAX_PER_HOUR = 5;
    private static final int CODE_MAX_ATTEMPTS = 5;
    private static final long MAX_AVATAR_BYTES = 4 * 1024 * 1024L;
    private static final long MAX_GIF_AVATAR_BYTES = 20 * 1024 * 1024L;
    private static final int DISPLAY_NAME_LIMIT = 40;
    private static final Pattern EMAIL = Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");
    private static final Pattern AVATAR_URL = Pattern.compile("^/api/account/avatar/([a-f0-9]{24})$", Pattern.CASE_INSENSITIVE);
    private static final Pattern AVATAR_DATA = Pattern.compile("^data:image/(png|jpe?g|webp|gif);base64,([A-Za-z0-9+/=\\r\\n]+)$", Pattern.CASE_INSENSITIVE);
    private static final Pattern BIRTHDAY = Pattern.compile("^(\\d{4})-(\\d{2})-(\\d{2})$");
    private static final SecureRandom RANDOM = new SecureRandom();

    private final MongoService mongo;
    private final UserService users;
    private final CuotiSettings settings;
    private final MailService mail;

    public AccountAuthService(MongoService mongo, UserService users, CuotiSettings settings, MailService mail) {
        this.mongo = mongo;
        this.users = users;
        this.settings = settings;
        this.mail = mail;
    }

    public record Avatar(byte[] bytes, String contentType) {
    }

    // ================= 注册可用性 =================

    public String registrationMode() {
        String mode = settings.registrationMode() == null ? "approval" : settings.registrationMode().trim().toLowerCase(Locale.ROOT);
        return (mode.equals("open") || mode.equals("approval") || mode.equals("disabled")) ? mode : "approval";
    }

    public boolean adminExists() {
        try {
            if (!mongo.ready()) return false;
            return mongo.collection("users").find(Filters.and(
                    Filters.eq("role", "super_admin"), Filters.eq("status", "active"))).first() != null;
        } catch (Exception ignored) {
            return false;
        }
    }

    public boolean registrationAvailable() {
        return users.authRequired() && adminExists() && !"disabled".equals(registrationMode());
    }

    // ================= 验证码基础设施 =================

    private void audit(String event, Map<String, Object> data) {
        try {
            Map<String, Object> doc = new LinkedHashMap<>();
            doc.put("at", new Date());
            doc.put("event", event);
            if (data != null) doc.putAll(data);
            mongo.collection("account_audit").insertOne(BsonValues.toDocument(doc));
        } catch (Exception ignored) {
        }
    }

    private String verificationSecret() {
        String secret = settings.sessionSecret();
        return secret == null || secret.isBlank() ? "cuoti-account-verification-dev" : secret;
    }

    private String hashCode(String purpose, String targetKey, String code) {
        return SessionTokens.hmacHex(verificationSecret(), purpose + "\n" + targetKey + "\n" + code);
    }

    private static boolean safeEqualHex(String left, String right) {
        return java.security.MessageDigest.isEqual(
                (left == null ? "" : left).getBytes(java.nio.charset.StandardCharsets.UTF_8),
                (right == null ? "" : right).getBytes(java.nio.charset.StandardCharsets.UTF_8));
    }

    private static String maskIdentity(String channel, String target) {
        if ("email".equals(channel)) {
            int at = target.indexOf('@');
            if (at <= 0) return target;
            return target.substring(0, 1) + "***@" + target.substring(at + 1);
        }
        if (target.length() <= 7) return target;
        return target.substring(0, 3) + "****" + target.substring(target.length() - 4);
    }

    private Map<String, Object> issueVerification(String purpose, String channel, String target, String key,
                                                  String userId, String ip) {
        if (!"email".equals(channel)) throw new ApiException(400, "目前只支持邮箱验证");
        if (!mail.emailConfigured()) throw new ApiException(503, "邮件发送服务未配置，请联系管理员");
        Date now = new Date();
        Document recent = mongo.collection("account_verifications")
                .find(Filters.and(Filters.eq("purpose", purpose), Filters.eq("targetKey", key)))
                .sort(Sorts.descending("createdAt")).first();
        if (recent != null && recent.get("createdAt") instanceof Date createdAt) {
            long elapsed = now.getTime() - createdAt.getTime();
            if (elapsed < CODE_COOLDOWN_MS) {
                long seconds = (long) Math.ceil((CODE_COOLDOWN_MS - elapsed) / 1000.0);
                throw new ApiException(429, "验证码刚刚发送过，请 " + seconds + " 秒后再试");
            }
        }
        Date hourAgo = new Date(now.getTime() - 60 * 60_000L);
        long recentCount = mongo.collection("account_verifications").countDocuments(Filters.and(
                Filters.eq("purpose", purpose), Filters.eq("targetKey", key), Filters.gte("createdAt", hourAgo)));
        if (recentCount >= CODE_MAX_PER_HOUR) throw new ApiException(429, "验证码发送次数过多，请一小时后再试");

        String code = String.format("%06d", RANDOM.nextInt(1_000_000));
        Date expiresAt = new Date(now.getTime() + CODE_TTL_MS);
        ObjectId insertedId = new ObjectId();
        Document doc = new Document("_id", insertedId)
                .append("purpose", purpose)
                .append("userId", userId)
                .append("targetType", channel)
                .append("targetKey", key)
                .append("codeHash", hashCode(purpose, key, code))
                .append("createdAt", now)
                .append("expiresAt", expiresAt)
                .append("expireAt", new Date(expiresAt.getTime() + 24 * 60 * 60_000L))
                .append("consumedAt", null)
                .append("attempts", 0)
                .append("ip", cleanText(ip, 64));
        mongo.collection("account_verifications").insertOne(doc);
        mongo.collection("account_verifications").updateMany(Filters.and(
                        Filters.eq("purpose", purpose), Filters.eq("userId", userId),
                        Filters.eq("targetKey", key), Filters.ne("_id", insertedId), Filters.eq("consumedAt", null)),
                Updates.set("consumedAt", now));
        try {
            mail.sendVerificationMessage(channel, target, code, purpose, 10);
        } catch (RuntimeException error) {
            try { mongo.collection("account_verifications").deleteOne(Filters.eq("_id", insertedId)); } catch (Exception ignored) { }
            Map<String, Object> detail = new LinkedHashMap<>();
            detail.put("purpose", purpose);
            detail.put("channel", channel);
            detail.put("userId", userId);
            audit("verification_send_failed", detail);
            throw error;
        }
        Map<String, Object> detail = new LinkedHashMap<>();
        detail.put("purpose", purpose);
        detail.put("channel", channel);
        detail.put("userId", userId);
        audit("verification_sent", detail);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("channel", channel);
        out.put("target", maskIdentity(channel, target));
        out.put("expiresInMinutes", 10);
        out.put("resendAfter", 60);
        return out;
    }

    private Document consumeVerification(String purpose, String userId, String targetKey, String codeInput) {
        String code = codeInput == null ? "" : String.valueOf(codeInput);
        if (!code.matches("\\d{6}")) throw new ApiException(400, "请输入 6 位验证码");
        Document doc = mongo.collection("account_verifications").find(Filters.and(
                        Filters.eq("purpose", purpose), Filters.eq("userId", userId),
                        Filters.eq("targetKey", targetKey), Filters.eq("consumedAt", null)))
                .sort(Sorts.descending("createdAt")).first();
        if (doc == null) throw new ApiException(400, "验证码不存在或已过期，请重新发送");
        Date now = new Date();
        Date expiresAt = doc.get("expiresAt") instanceof Date date ? date : null;
        if (expiresAt == null || expiresAt.getTime() <= now.getTime()) {
            mongo.collection("account_verifications").updateOne(Filters.eq("_id", doc.get("_id")), Updates.set("consumedAt", now));
            throw new ApiException(400, "验证码已过期，请重新发送");
        }
        long attempts = (doc.get("attempts") instanceof Number n ? n.longValue() : 0L) + 1;
        if (!safeEqualHex(str(doc.get("codeHash")), hashCode(purpose, targetKey, code))) {
            boolean exhausted = attempts >= CODE_MAX_ATTEMPTS;
            Document update = new Document("attempts", attempts);
            if (exhausted) update.append("consumedAt", now);
            mongo.collection("account_verifications").updateOne(Filters.eq("_id", doc.get("_id")), new Document("$set", update));
            if (exhausted) throw new ApiException(429, "验证码尝试次数过多，请重新发送");
            throw new ApiException(400, "验证码不正确，请检查后重试");
        }
        UpdateResult result = mongo.collection("account_verifications").updateOne(
                Filters.and(Filters.eq("_id", doc.get("_id")), Filters.eq("consumedAt", null)),
                Updates.combine(Updates.set("consumedAt", now), Updates.set("attempts", attempts)));
        if (result.getModifiedCount() != 1) throw new ApiException(400, "验证码已使用，请重新发送");
        return doc;
    }

    // ================= 注册 =================

    public Map<String, Object> sendRegistrationEmailCode(Object emailInput, String ip) {
        if ("disabled".equals(registrationMode())) throw new ApiException(403, "当前未开放注册，请联系管理员");
        String email = normalizeEmail(emailInput);
        if (!mail.emailConfigured()) throw new ApiException(503, "邮件发送服务未配置，暂时无法注册");
        if (mongo.collection("users").find(Filters.eq("emailKey", email)).first() == null) {
            issueVerification("register_email", "email", email, email, null, ip);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("channel", "email");
        out.put("expiresInMinutes", 10);
        out.put("resendAfter", 60);
        return out;
    }

    public Map<String, Object> createRegistration(Map<String, Object> input) {
        String mode = registrationMode();
        if ("disabled".equals(mode)) throw new ApiException(403, "当前未开放注册，请联系管理员");
        Map<String, Object> payload = input == null ? new LinkedHashMap<>() : input;
        String displayName = cleanText(payload.get("displayName"), DISPLAY_NAME_LIMIT);
        if (displayName.isEmpty()) throw new ApiException(400, "请填写显示名或姓名");
        String email = normalizeEmail(payload.get("email"));
        String password = str(payload.get("password"));
        if (password.length() < MIN_PASSWORD) throw new ApiException(400, "密码至少需要 " + MIN_PASSWORD + " 个字符");
        if (password.length() > MAX_PASSWORD) throw new ApiException(400, "密码过长");
        if (mongo.collection("users").find(Filters.eq("emailKey", email)).first() != null) {
            throw new ApiException(409, "该邮箱已被注册");
        }
        consumeVerification("register_email", null, email, str(payload.get("emailCode")));
        Date now = new Date();
        String status = "open".equals(mode) ? "active" : "pending";
        long accountId = allocateAccountId();
        String username = "user-" + UUID.randomUUID().toString().replace("-", "").substring(0, 16);
        String salt = Ids.randomHex(16);
        Document user = new Document()
                .append("id", UUID.randomUUID().toString())
                .append("accountId", accountId)
                .append("username", username)
                .append("usernameKey", username.toLowerCase(Locale.ROOT))
                .append("displayName", displayName)
                .append("email", email)
                .append("emailKey", email)
                .append("emailVerifiedAt", now)
                .append("role", "user")
                .append("status", status)
                .append("profile", BsonValues.toDocument(profileFromInput(payload)))
                .append("createdAt", now)
                .append("updatedAt", now)
                .append("sessionVersion", 0)
                .append("salt", salt)
                .append("passwordHash", SessionTokens.scryptHash(password, salt));
        try {
            mongo.collection("users").insertOne(user);
        } catch (Exception error) {
            throw new ApiException(409, "注册冲突，请重试");
        }
        Map<String, Object> audit = new LinkedHashMap<>();
        audit.put("userId", user.get("id"));
        audit.put("accountId", accountId);
        audit("registration_created", audit);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("user", users.publicUser(user));
        out.put("pending", "pending".equals(status));
        return out;
    }

    private long allocateAccountId() {
        // 与 Node syncAccountCounter 一致：计数器不存在时从已有账号最大编号续号，避免与老账号冲突
        if (mongo.collection("account_counters").find(Filters.eq("_id", "accountId")).first() == null) {
            long max = 0;
            Document top = mongo.collection("users").find().sort(Sorts.descending("accountId")).limit(1).first();
            if (top != null && top.get("accountId") instanceof Number number) max = number.longValue();
            try {
                mongo.collection("account_counters").insertOne(new Document("_id", "accountId").append("seq", max));
            } catch (Exception ignored) {
                // 并发注册时另一个请求已插入计数器，继续用现有计数器自增
            }
        }
        for (int attempt = 0; attempt < 5; attempt++) {
            try {
                Document doc = mongo.collection("account_counters").findOneAndUpdate(
                        Filters.eq("_id", "accountId"), Updates.inc("seq", 1L),
                        new FindOneAndUpdateOptions().upsert(true).returnDocument(ReturnDocument.AFTER));
                if (doc != null && doc.get("seq") instanceof Number number) {
                    long seq = number.longValue();
                    if (seq >= 1) return seq;
                }
            } catch (Exception error) {
                if (attempt == 4) throw error;
            }
        }
        throw new ApiException(503, "分配账号编号失败，请重试");
    }

    // ================= 登录验证码 / 找回密码 =================

    public Map<String, Object> sendLoginCode(Object identifier, String ip) {
        String raw = str(identifier).trim();
        if (raw.isEmpty()) throw new ApiException(400, "请输入已验证的邮箱");
        if (!raw.contains("@")) throw new ApiException(400, "登录验证码只支持已验证的邮箱");
        String email = normalizeEmail(raw);
        if (!mail.emailConfigured()) throw new ApiException(503, "邮件发送服务未配置，请联系管理员");
        Document user = mongo.collection("users").find(Filters.and(Filters.eq("emailKey", email), Filters.eq("status", "active"))).first();
        if (user != null) {
            return issueVerification("login_code", "email", email, email, str(user.get("id")), ip);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("channel", "email");
        out.put("expiresInMinutes", 10);
        out.put("resendAfter", 60);
        return out;
    }

    public Map<String, Object> verifyLoginCode(Object identifier, Object code) {
        String raw = str(identifier).trim();
        if (raw.isEmpty()) throw new ApiException(400, "请输入已验证的邮箱");
        if (!raw.contains("@")) throw new ApiException(400, "登录验证码只支持已验证的邮箱");
        String email = normalizeEmail(raw);
        Document user = mongo.collection("users").find(Filters.and(Filters.eq("emailKey", email), Filters.eq("status", "active"))).first();
        if (user == null) throw new ApiException(400, "验证码不正确或已过期，请重新发送");
        consumeVerification("login_code", str(user.get("id")), email, str(code));
        Date lastLoginAt = new Date();
        mongo.collection("users").updateOne(Filters.eq("_id", user.get("_id")), Updates.set("lastLoginAt", lastLoginAt));
        Map<String, Object> audit = new LinkedHashMap<>();
        audit.put("userId", user.get("id"));
        audit.put("channel", "email");
        audit("login_code", audit);
        user.put("lastLoginAt", lastLoginAt);
        return users.publicUser(user);
    }

    public Map<String, Object> requestPasswordReset(Object identifier, String ip) {
        String raw = str(identifier).trim();
        if (!raw.contains("@")) throw new ApiException(400, "找回密码请填写已验证的邮箱");
        String email = normalizeEmail(raw);
        if (!mail.emailConfigured()) throw new ApiException(503, "邮件发送服务未配置，请联系管理员");
        Document user = mongo.collection("users").find(Filters.and(Filters.eq("emailKey", email), Filters.eq("status", "active"))).first();
        if (user != null) {
            return issueVerification("reset_password", "email", email, email, str(user.get("id")), ip);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("channel", "email");
        out.put("expiresInMinutes", 10);
        out.put("resendAfter", 60);
        return out;
    }

    public Map<String, Object> resetPassword(Object identifier, Object code, Object newPassword) {
        String raw = str(identifier).trim();
        if (!raw.contains("@")) throw new ApiException(400, "找回密码请填写已验证的邮箱");
        String email = normalizeEmail(raw);
        String next = str(newPassword);
        if (next.length() < MIN_PASSWORD) throw new ApiException(400, "新密码至少需要 " + MIN_PASSWORD + " 个字符");
        if (next.length() > MAX_PASSWORD) throw new ApiException(400, "新密码过长");
        Document user = mongo.collection("users").find(Filters.and(Filters.eq("emailKey", email), Filters.eq("status", "active"))).first();
        if (user == null) throw new ApiException(400, "验证码不正确或已过期，请重新发送");
        consumeVerification("reset_password", str(user.get("id")), email, str(code));
        String salt = Ids.randomHex(16);
        long sessionVersion = (user.get("sessionVersion") instanceof Number n ? n.longValue() : 0L) + 1;
        mongo.collection("users").updateOne(Filters.eq("_id", user.get("_id")),
                Updates.combine(Updates.set("salt", salt), Updates.set("passwordHash", SessionTokens.scryptHash(next, salt)),
                        Updates.set("sessionVersion", sessionVersion), Updates.set("updatedAt", new Date())));
        Map<String, Object> audit = new LinkedHashMap<>();
        audit.put("userId", user.get("id"));
        audit.put("channel", "email");
        audit("password_reset", audit);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        return out;
    }

    // ================= 登录后修改密码 =================

    public Map<String, Object> sendPasswordChangeCode(String userId, String ip) {
        Document user = mongo.collection("users").find(Filters.and(Filters.eq("id", str(userId)), Filters.eq("status", "active"))).first();
        if (user == null) throw new ApiException(401, "账号不可用，请重新登录");
        if (!truthy(user.get("emailKey")) || !truthy(user.get("emailVerifiedAt"))) {
            throw new ApiException(400, "请先绑定并验证邮箱后再修改密码");
        }
        return issueVerification("password_change", "email", str(user.get("email")), str(user.get("emailKey")), str(userId), ip);
    }

    public Map<String, Object> changePassword(String userId, Object currentPassword, Object newPassword, Object emailCode) {
        Document user = mongo.collection("users").find(Filters.and(Filters.eq("id", str(userId)), Filters.eq("status", "active"))).first();
        if (user == null) throw new ApiException(401, "账号不可用，请重新登录");
        String current = str(currentPassword);
        String stored = truthy(user.get("passwordHash")) ? str(user.get("passwordHash")) : str(user.get("hash"));
        if (!SessionTokens.passwordMatches(current, str(user.get("salt")), stored)) {
            throw new ApiException(400, "当前密码不正确");
        }
        String next = str(newPassword);
        if (next.length() < MIN_PASSWORD) throw new ApiException(400, "新密码至少需要 " + MIN_PASSWORD + " 个字符");
        if (next.length() > MAX_PASSWORD) throw new ApiException(400, "新密码过长");
        if (next.equals(current)) throw new ApiException(400, "新密码不能和当前密码相同");
        if (!truthy(user.get("emailKey")) || !truthy(user.get("emailVerifiedAt"))) {
            throw new ApiException(400, "请先绑定并验证邮箱后再修改密码");
        }
        consumeVerification("password_change", str(user.get("id")), str(user.get("emailKey")), str(emailCode));
        String salt = Ids.randomHex(16);
        long sessionVersion = (user.get("sessionVersion") instanceof Number n ? n.longValue() : 0L) + 1;
        Document updated = mongo.collection("users").findOneAndUpdate(
                Filters.and(Filters.eq("id", userId), Filters.eq("status", "active")),
                Updates.combine(Updates.set("salt", salt), Updates.set("passwordHash", SessionTokens.scryptHash(next, salt)),
                        Updates.set("sessionVersion", sessionVersion), Updates.set("updatedAt", new Date())),
                new FindOneAndUpdateOptions().returnDocument(ReturnDocument.AFTER));
        Map<String, Object> audit = new LinkedHashMap<>();
        audit.put("userId", userId);
        audit("password_changed", audit);
        return updated == null ? users.publicUser(user) : users.publicUser(updated);
    }

    // ================= 个人资料与头像 =================

    public Map<String, Object> updateProfile(String userId, Map<String, Object> input) {
        Map<String, Object> payload = input == null ? new LinkedHashMap<>() : input;
        Document existing = mongo.collection("users").find(Filters.and(Filters.eq("id", str(userId)), Filters.eq("status", "active"))).first();
        if (existing == null) throw new ApiException(401, "账号不可用，请重新登录");
        String displayName = cleanText(payload.get("displayName"), DISPLAY_NAME_LIMIT);
        if (displayName.isEmpty()) throw new ApiException(400, "用户名不能为空");
        Map<String, Object> profile = profileFromInput(payload);
        Document existingProfile = existing.get("profile") instanceof Document p ? p : new Document();
        String previousAvatarFileId = avatarFileIdFromUrl(existingProfile.get("avatar"));
        String uploadedAvatarFileId = "";
        String avatar = str(profile.get("avatar"));
        if (avatar.startsWith("data:image/")) {
            String url = saveAvatarFile(userId, avatar);
            profile.put("avatar", url);
            uploadedAvatarFileId = avatarFileIdFromUrl(url);
        }
        Document updated = mongo.collection("users").findOneAndUpdate(
                Filters.and(Filters.eq("id", userId), Filters.eq("status", "active")),
                Updates.combine(Updates.set("displayName", displayName), Updates.set("profile", BsonValues.toDocument(profile)),
                        Updates.set("updatedAt", new Date())),
                new FindOneAndUpdateOptions().returnDocument(ReturnDocument.AFTER));
        if (updated == null) {
            if (!uploadedAvatarFileId.isEmpty()) deleteAvatarFile(uploadedAvatarFileId);
            throw new ApiException(401, "账号不可用，请重新登录");
        }
        String currentAvatarFileId = avatarFileIdFromUrl(profile.get("avatar"));
        if (!previousAvatarFileId.isEmpty() && !previousAvatarFileId.equals(currentAvatarFileId)) {
            deleteAvatarFile(previousAvatarFileId);
        }
        Map<String, Object> audit = new LinkedHashMap<>();
        audit.put("userId", userId);
        audit("profile_updated", audit);
        return users.publicUser(updated);
    }

    public Avatar getAccountAvatar(String userId, String fileId) {
        if (fileId == null || !ObjectId.isValid(fileId)) return null;
        try {
            GridFSBucket bucket = GridFSBuckets.create(mongo.db(), "account_avatars");
            ObjectId objectId = new ObjectId(fileId);
            GridFSFile file = bucket.find(Filters.and(Filters.eq("_id", objectId), Filters.eq("metadata.userId", str(userId)))).first();
            if (file == null) return null;
            Document metadata = file.getMetadata();
            if (metadata == null) metadata = new Document();
            String contentType = truthy(metadata.get("contentType")) ? str(metadata.get("contentType")) : "application/octet-stream";
            try (GridFSDownloadStream in = bucket.openDownloadStream(objectId)) {
                return new Avatar(in.readAllBytes(), contentType);
            }
        } catch (Exception ignored) {
            return null;
        }
    }

    private String saveAvatarFile(String userId, String dataUrl) {
        Matcher matcher = AVATAR_DATA.matcher(str(dataUrl));
        if (!matcher.matches()) throw new ApiException(400, "头像图片格式无效");
        String contentType = "image/" + matcher.group(1).toLowerCase(Locale.ROOT);
        byte[] bytes;
        try {
            bytes = Base64.getDecoder().decode(matcher.group(2).replaceAll("\\s+", ""));
        } catch (Exception error) {
            throw new ApiException(400, "头像图片格式无效");
        }
        if (bytes.length == 0) throw new ApiException(400, "头像图片内容为空");
        GridFSBucket bucket = GridFSBuckets.create(mongo.db(), "account_avatars");
        Document metadata = new Document("userId", str(userId)).append("contentType", contentType);
        ObjectId id = bucket.uploadFromStream("avatar-" + userId + "-" + System.currentTimeMillis(),
                new ByteArrayInputStream(bytes), new GridFSUploadOptions().metadata(metadata));
        return "/api/account/avatar/" + id.toHexString();
    }

    private void deleteAvatarFile(String fileId) {
        if (fileId == null || !ObjectId.isValid(fileId)) return;
        try {
            GridFSBuckets.create(mongo.db(), "account_avatars").delete(new ObjectId(fileId));
        } catch (Exception ignored) {
        }
    }

    private static String avatarFileIdFromUrl(Object value) {
        Matcher matcher = AVATAR_URL.matcher(str(value).trim());
        return matcher.matches() ? matcher.group(1) : "";
    }

    private Map<String, Object> profileFromInput(Map<String, Object> input) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("school", cleanText(input.get("school"), 80));
        out.put("subject", cleanText(input.get("subject"), 60));
        out.put("contact", cleanText(input.get("contact"), 80));
        out.put("bio", cleanText(input.get("bio"), 400));
        out.put("birthday", normalizeBirthday(input.get("birthday")));
        out.put("avatar", normalizeAvatar(input.get("avatar")));
        out.put("avatarCrop", normalizeAvatarCrop(input.get("avatarCrop")));
        return out;
    }

    private static String normalizeBirthday(Object value) {
        String text = str(value).trim();
        if (text.isEmpty()) return "";
        Matcher matcher = BIRTHDAY.matcher(text);
        if (!matcher.matches()) throw new ApiException(400, "生日格式不正确");
        int year = Integer.parseInt(matcher.group(1));
        int month = Integer.parseInt(matcher.group(2));
        int day = Integer.parseInt(matcher.group(3));
        LocalDate date;
        try {
            date = LocalDate.of(year, month, day);
        } catch (Exception error) {
            throw new ApiException(400, "生日日期无效");
        }
        if (date.isAfter(LocalDate.now())) throw new ApiException(400, "生日不能晚于今天");
        return text;
    }

    private static String normalizeAvatar(Object value) {
        String text = str(value).trim();
        if (text.isEmpty()) return "";
        if (text.matches("(?i)^/api/account/avatar/[a-f0-9]{24}$")) return text;
        Matcher matcher = AVATAR_DATA.matcher(text);
        if (!matcher.matches()) throw new ApiException(400, "头像仅支持 PNG、JPG、WebP 或 GIF 图片");
        String extension = matcher.group(1).toLowerCase(Locale.ROOT);
        String mime = "jpg".equals(extension) ? "jpeg" : extension;
        String base64 = matcher.group(2).replaceAll("\\s+", "");
        byte[] bytes;
        try {
            bytes = Base64.getDecoder().decode(base64);
        } catch (Exception error) {
            throw new ApiException(400, "头像仅支持 PNG、JPG、WebP 或 GIF 图片");
        }
        if (bytes.length == 0) throw new ApiException(400, "头像图片内容为空");
        long limit = "gif".equals(mime) ? MAX_GIF_AVATAR_BYTES : MAX_AVATAR_BYTES;
        if (bytes.length > limit) {
            throw new ApiException(400, "gif".equals(mime) ? "GIF 头像不能超过 20MB" : "头像图片不能超过 4MB");
        }
        return "data:image/" + mime + ";base64," + base64;
    }

    private static Object normalizeAvatarCrop(Object value) {
        if (!(value instanceof Map<?, ?> map)) return null;
        Double left = doubleValue(map.get("left"));
        Double top = doubleValue(map.get("top"));
        Double width = doubleValue(map.get("width"));
        Double height = doubleValue(map.get("height"));
        if (left == null || top == null || width == null || height == null) return null;
        if (left < 0 || top < 0 || width <= 0 || height <= 0) return null;
        if (left + width > 1.0001 || top + height > 1.0001) return null;
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("left", Math.round(Math.max(0, left) * 1e6) / 1e6);
        out.put("top", Math.round(Math.max(0, top) * 1e6) / 1e6);
        out.put("width", Math.round(width * 1e6) / 1e6);
        out.put("height", Math.round(height * 1e6) / 1e6);
        return out;
    }

    private static Double doubleValue(Object value) {
        if (value == null) return null;
        try {
            double number = value instanceof Number n ? n.doubleValue() : Double.parseDouble(String.valueOf(value).trim());
            return Double.isFinite(number) ? number : null;
        } catch (Exception ignored) {
            return null;
        }
    }

    // ================= 辅助 =================

    private static String normalizeEmail(Object value) {
        String email = str(value).trim().toLowerCase(Locale.ROOT);
        if (email.isEmpty() || email.length() > 254 || !EMAIL.matcher(email).matches()) {
            throw new ApiException(400, "邮箱格式不正确");
        }
        return email;
    }

    private static String cleanText(Object value, int max) {
        String text = value == null ? "" : String.valueOf(value).trim();
        return text.length() > max ? text.substring(0, max) : text;
    }

    private static String str(Object value) {
        return value == null ? "" : String.valueOf(value);
    }

    private static boolean truthy(Object value) {
        return Values.truthy(value);
    }
}
