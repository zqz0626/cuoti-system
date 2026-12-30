package com.cuoti.web.config;

import com.cuoti.web.web.ApiException;
import com.mongodb.client.MongoClient;
import com.mongodb.client.MongoClients;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.MongoDatabase;
import jakarta.annotation.PreDestroy;
import org.bson.Document;
import org.springframework.stereotype.Component;

/**
 * MongoDB 连接持有者：与 Node 后端读取同一份 mongo.json / MONGODB_URI / MONGODB_DB 配置与集合。
 * 不定义自动配置的 MongoClient，避免与 Spring Boot 默认 localhost 行为混淆。
 */
@Component
public class MongoService {

    private final MongoClient client;
    private final MongoDatabase database;
    private final String configuredDb;

    public MongoService(CuotiSettings settings) {
        if (settings.mongoUri() != null && !settings.mongoUri().isBlank()) {
            this.client = MongoClients.create(settings.mongoUri());
            this.database = client.getDatabase(settings.mongoDb());
            this.configuredDb = settings.mongoDb();
        } else {
            this.client = null;
            this.database = null;
            this.configuredDb = settings.mongoDb();
        }
    }

    public boolean configured() {
        return database != null;
    }

    public String configuredDb() {
        return configuredDb;
    }

    public boolean ready() {
        if (database == null) return false;
        try {
            database.runCommand(new Document("ping", 1));
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    public boolean requireReady(String message) {
        if (!ready()) throw new ApiException(503, message);
        return true;
    }

    public MongoDatabase db() {
        if (database == null) throw new ApiException(503, "MongoDB 未连接");
        return database;
    }

    public MongoCollection<Document> collection(String name) {
        return db().getCollection(name);
    }

    @PreDestroy
    public void close() {
        if (client != null) {
            try {
                client.close();
            } catch (Exception ignored) {
            }
        }
    }
}
