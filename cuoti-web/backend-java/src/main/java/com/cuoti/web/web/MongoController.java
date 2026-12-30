package com.cuoti.web.web;

import com.cuoti.web.config.CuotiSettings;
import com.cuoti.web.config.MongoService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.Map;

@RestController
public class MongoController {

    private final MongoService mongo;
    private final CuotiSettings settings;

    public MongoController(MongoService mongo, CuotiSettings settings) {
        this.mongo = mongo;
        this.settings = settings;
    }

    @GetMapping("/api/mongo/status")
    public ApiResponse<Map<String, Object>> status() {
        boolean ready = mongo.ready();
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("enabled", mongo.configured());
        data.put("ready", ready);
        data.put("error", "");
        data.put("lastSync", "");
        long cards = 0;
        if (ready) {
            try {
                cards = mongo.collection("cards").estimatedDocumentCount();
            } catch (Exception ignored) {
            }
        }
        data.put("cards", cards);
        data.put("database", settings.mongoDb());
        return ApiResponse.ok(data);
    }
}
