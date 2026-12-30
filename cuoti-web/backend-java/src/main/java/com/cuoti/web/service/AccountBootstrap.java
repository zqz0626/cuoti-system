package com.cuoti.web.service;

import com.cuoti.web.config.CuotiSettings;
import com.cuoti.web.config.MongoService;
import com.cuoti.web.security.SessionTokens;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.FindOneAndUpdateOptions;
import com.mongodb.client.model.ReturnDocument;
import com.mongodb.client.model.Updates;
import org.bson.Document;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.CommandLineRunner;
import org.springframework.stereotype.Component;

import java.security.SecureRandom;
import java.util.Date;
import java.util.HexFormat;
import java.util.Locale;
import java.util.UUID;

/**
 * 账号启动初始化（Java 版最小实现）：Mongo 没有可用超级管理员且配置了 CUOTI_PASSWORD 时，
 * 按 Node 的 users 文档结构创建管理员，保证首次部署可登录。已有账号不会修改。
 */
@Component
public class AccountBootstrap implements CommandLineRunner {

    private static final Logger log = LoggerFactory.getLogger(AccountBootstrap.class);

    private final MongoService mongo;
    private final CuotiSettings settings;

    public AccountBootstrap(MongoService mongo, CuotiSettings settings) {
        this.mongo = mongo;
        this.settings = settings;
    }

    @Override
    public void run(String... args) {
        if (!mongo.configured() || !mongo.ready()) {
            log.warn("账号系统：MongoDB 未连接，账号登录暂不可用");
            return;
        }
        try {
            MongoCollection<Document> users = mongo.collection("users");
            Document activeAdmin = users.find(Filters.and(
                    Filters.eq("role", "super_admin"), Filters.eq("status", "active"))).first();
            if (activeAdmin != null) return;
            if (settings.password() == null || settings.password().isBlank()) return;
            String name = settings.username() == null || settings.username().isBlank() ? "admin" : settings.username().trim();
            String key = name.toLowerCase(Locale.ROOT);
            Document existing = users.find(Filters.eq("usernameKey", key)).first();
            byte[] saltBytes = new byte[16];
            new SecureRandom().nextBytes(saltBytes);
            String salt = HexFormat.of().formatHex(saltBytes);
            String hash = SessionTokens.scryptHash(settings.password(), salt);
            Date now = new Date();
            if (existing != null) {
                users.updateOne(Filters.eq("_id", existing.get("_id")), Updates.combine(
                        Updates.set("role", "super_admin"),
                        Updates.set("status", "active"),
                        Updates.set("salt", salt),
                        Updates.set("passwordHash", hash),
                        Updates.set("updatedAt", now),
                        Updates.inc("sessionVersion", 1L)
                ));
            } else {
                Document doc = new Document()
                        .append("id", UUID.randomUUID().toString())
                        .append("accountId", allocateAccountId())
                        .append("username", name)
                        .append("usernameKey", key)
                        .append("displayName", "超级管理员")
                        .append("role", "super_admin")
                        .append("status", "active")
                        .append("profile", new Document("school", "").append("subject", "").append("contact", "").append("bio", ""))
                        .append("createdAt", now)
                        .append("updatedAt", now)
                        .append("sessionVersion", 0L)
                        .append("salt", salt)
                        .append("passwordHash", hash);
                users.insertOne(doc);
            }
            log.info("账号系统：已初始化超级管理员账号 {}", name);
        } catch (Exception error) {
            log.error("账号初始化失败：{}", error.getMessage());
        }
    }

    private long allocateAccountId() {
        MongoCollection<Document> counters = mongo.collection("account_counters");
        for (int attempt = 0; attempt < 5; attempt++) {
            try {
                Document doc = counters.findOneAndUpdate(
                        Filters.eq("_id", "accountId"),
                        Updates.inc("seq", 1L),
                        new FindOneAndUpdateOptions().upsert(true).returnDocument(ReturnDocument.AFTER));
                if (doc != null && doc.get("seq") instanceof Number number && number.longValue() >= 1) {
                    return number.longValue();
                }
            } catch (Exception error) {
                if (attempt == 4) throw error;
            }
        }
        throw new IllegalStateException("分配账号 ID 失败");
    }
}
