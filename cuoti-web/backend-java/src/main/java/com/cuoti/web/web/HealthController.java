package com.cuoti.web.web;

import com.cuoti.web.config.MongoService;
import com.cuoti.web.service.JobQueueService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.lang.management.ManagementFactory;
import java.util.LinkedHashMap;
import java.util.Map;

@RestController
public class HealthController {

    private final MongoService mongo;
    private final JobQueueService jobQueue;

    public HealthController(MongoService mongo, JobQueueService jobQueue) {
        this.mongo = mongo;
        this.jobQueue = jobQueue;
    }

    @GetMapping({"/api/health", "/healthz"})
    public ApiResponse<Map<String, Object>> health() {
        boolean mongoReady = mongo.ready();
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("status", mongoReady ? "ok" : "degraded");
        data.put("mongoReady", mongoReady);
        data.put("jobQueueReady", jobQueue.ready());
        data.put("uptimeSeconds", ManagementFactory.getRuntimeMXBean().getUptime() / 1000);
        return ApiResponse.ok(data);
    }
}
